using System.Net;
using System.Text.Json;
using Demos.Pilot;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;

var order = new DemoOrder(Guid.NewGuid(), $"demo:pilot@{new string('a', 40)}",
    "Synthetic Demo", "pilot@example.test", "odoo-test");
var other = order with { Id = Guid.NewGuid() };
var bearer = Guid.NewGuid().ToString();
var cluster = new FakeKubernetes();
using var http = new HttpClient(cluster) { BaseAddress = new Uri("https://kubernetes.default.svc") };
OdooEngine NewEngine() => new(http, () => cluster.Token, order.Template, bearer);
var engine = NewEngine();

// Force endpoint binding without starting a listener.
using var app = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]).Build();
engine.MapEndpoints(app);
if (((IEndpointRouteBuilder)app).DataSources.Sum(source => source.Endpoints.Count) != 2)
    throw new InvalidOperationException("Expected create and lookup routes.");

HttpRequest Request(bool authorized)
{
    var request = new DefaultHttpContext().Request;
    if (authorized) request.Headers.Authorization = $"Bearer {bearer}";
    return request;
}

Task<IResult> Create(DemoOrder input, bool authorized = true, string? key = null, byte[]? body = null)
{
    var request = Request(authorized);
    request.Headers["Idempotency-Key"] = key ?? input.Id.ToString();
    request.ContentType = "application/json";
    request.Body = new MemoryStream(body ?? JsonSerializer.SerializeToUtf8Bytes(input, JsonSerializerOptions.Web));
    return engine.CreateAsync(request, CancellationToken.None);
}

Task<IResult> Lookup(Guid id, bool authorized = true) =>
    engine.GetAsync(Request(authorized), id.ToString(), CancellationToken.None);

async Task Expect(string name, Task<IResult> call, int status, string? phase = null)
{
    var response = await call;
    var actual = (response as IStatusCodeHttpResult)?.StatusCode;
    if (actual != status)
        throw new InvalidOperationException($"{name} expected HTTP {status}, received {actual}.");
    if (phase != null)
    {
        var expected = new EngineDemo($"managed-{order.Id}", phase, "odoo-test.demos-odoo.svc.cluster.local");
        if (response is not Ok<EngineDemo> ok || ok.Value != expected)
            throw new InvalidOperationException($"{name} expected the original demo in state {phase}.");
    }
    Console.WriteLine($"PASS  {name}");
}

await Expect("Create requires a bearer", Create(order, authorized: false), 401);
await Expect("Lookup requires a bearer", Lookup(order.Id, authorized: false), 401);
await Expect("Idempotency key must match the order", Create(order, key: other.Id.ToString()), 422);
await Expect("Empty UUID is invalid", Create(order with { Id = Guid.Empty }), 422);
await Expect("Template is pinned", Create(order with { Template = "unknown" }), 422);
await Expect("Only the test label is accepted", Create(order with { OdooSubdomain = "other" }), 422);
await Expect("Malformed JSON is rejected", Create(order, body: "{"u8.ToArray()), 422);
if (cluster.Calls != 0)
    throw new InvalidOperationException("An invalid request reached Kubernetes.");

await Expect("Unclaimed order is unknown", Lookup(order.Id), 404);
cluster.Unavailable = true;
await Expect("Kubernetes errors are retryable", Create(order), 503);
cluster.Unavailable = false;
cluster.Replicas = 1;
await Expect("An unmanaged running instance is never adopted", Create(order), 409);
cluster.Replicas = 0;
cluster.NextPatch = Outcome.LostReply;
await Expect("Lost reply after a successful claim is retryable", Create(order), 503);
engine = NewEngine();
await Expect("Replay after process restart recovers the claim", Create(order), 200, "provisioning");
await Expect("A changed payload cannot reuse the UUID", Create(order with { Company = "Changed" }), 409);
await Expect("An unrelated order cannot take the slot", Create(other), 409);
await Expect("An unrelated lookup is unknown", Lookup(other.Id), 404);
cluster.ReadyReplicas = 1;
await Expect("A stale ready replica is ignored", Lookup(order.Id), 200, "provisioning");
cluster.ObservedGeneration = cluster.Generation;
await Expect("Current generation is ready", Lookup(order.Id), 200, "ready");
await Expect("Replay preserves readiness", Create(order), 200, "ready");
cluster.ExpectPatches(1);

cluster.Reset(Outcome.SameOrderWon);
await Expect("After a 409 the losing worker sees the same claim", Create(order), 200, "provisioning");
cluster.ExpectPatches(1);

cluster.Reset(Outcome.OtherOrderWon);
await Expect("After a 409 the losing worker respects a different owner", Create(order), 409);
cluster.ExpectPatches(1);

cluster.Reset(Outcome.Success);
await Expect("A new claim starts provisioning", Create(order), 200, "provisioning");
cluster.ExpectPatches(1);

enum Outcome { Success, LostReply, SameOrderWon, OtherOrderWon }

sealed class FakeKubernetes : HttpMessageHandler
{
    private const string Resource = "https://kubernetes.default.svc/apis/apps/v1/namespaces/demos-odoo/statefulsets/odoo-test";
    private const string Owner = "demos.odootec.com/order-id";
    private const string Digest = "demos.odootec.com/payload-sha256";
    private Dictionary<string, string>? annotations;
    private int patches;

    public string Token { get; } = Guid.NewGuid().ToString();
    public int Calls { get; private set; }
    public int Replicas { get; set; }
    public int Generation { get; private set; } = 1;
    public int ReadyReplicas { get; set; }
    public int ObservedGeneration { get; set; } = 1;
    public bool Unavailable { get; set; }
    public Outcome NextPatch { get; set; }

    public void Reset(Outcome outcome)
    {
        annotations = null;
        patches = Replicas = ReadyReplicas = 0;
        Generation = ObservedGeneration = 1;
        NextPatch = outcome;
    }

    public void ExpectPatches(int expected)
    {
        if (patches != expected)
            throw new InvalidOperationException($"Expected {expected} PATCH requests, received {patches}.");
    }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        Calls++;
        if (request.RequestUri?.AbsoluteUri != Resource || request.Headers.Authorization?.ToString() != $"Bearer {Token}")
            throw new InvalidOperationException("Incorrect Kubernetes resource or service account authorization.");
        if (Unavailable) return new(HttpStatusCode.Forbidden);

        if (request.Method == HttpMethod.Patch)
        {
            patches++;
            if (annotations != null || Replicas != 0)
                throw new InvalidOperationException("The engine attempted to overwrite an occupied slot.");
            if (request.Content?.Headers.ContentType?.MediaType != "application/merge-patch+json")
                throw new InvalidOperationException("Expected a JSON merge patch.");
            var patch = await request.Content.ReadFromJsonAsync<JsonElement>(ct);
            var metadata = patch.GetProperty("metadata");
            if (metadata.GetProperty("resourceVersion").GetString() != "version-1" ||
                patch.GetProperty("spec").GetProperty("replicas").GetInt32() != 1)
                throw new InvalidOperationException("Expected a single replica guarded by the observed resourceVersion.");
            annotations = metadata.GetProperty("annotations").Deserialize<Dictionary<string, string>>();
            if (annotations == null || !Guid.TryParseExact(annotations[Owner], "D", out _) ||
                annotations[Digest].Length != 64 || !annotations[Digest].All(char.IsAsciiHexDigit))
                throw new InvalidOperationException("The claim must store a UUID and SHA-256 fingerprint.");

            // Model the winning write before the client observes a timeout or conflict.
            Replicas = 1;
            Generation++;
            if (NextPatch == Outcome.LostReply) throw new HttpRequestException("Simulated lost reply.");
            if (NextPatch == Outcome.OtherOrderWon) annotations[Owner] = Guid.NewGuid().ToString();
            if (NextPatch is Outcome.SameOrderWon or Outcome.OtherOrderWon)
                return new(HttpStatusCode.Conflict);
        }
        else if (request.Method != HttpMethod.Get)
        {
            throw new InvalidOperationException("Unexpected Kubernetes operation.");
        }

        return new(HttpStatusCode.OK)
        {
            Content = JsonContent.Create(new
            {
                metadata = new { annotations, resourceVersion = $"version-{Generation}", Generation },
                spec = new { Replicas },
                status = new { ReadyReplicas, ObservedGeneration }
            })
        };
    }
}
