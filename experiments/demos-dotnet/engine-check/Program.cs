using System.Net;
using System.Text.Json;
using Demos.Pilot;
using Microsoft.AspNetCore.Http.HttpResults;
using Microsoft.AspNetCore.Routing;

if (args is ["--administrator-postgres"])
{
    await AdministratorStoreCheck.RunAsync();
    return;
}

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
if (((IEndpointRouteBuilder)app).DataSources.Sum(source => source.Endpoints.Count) != 3)
    throw new InvalidOperationException("Expected create, lifecycle and lookup routes.");

bool HasRemoval(string ns, bool expiry, bool publicPool = false)
{
    using var preview = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]).Build();
    new OdooEngine(http, () => cluster.Token, order.Template, bearer, consultant: true,
        consultantNamespace: ns, registeredCapacity: true, disposableExpiry: expiry,
        publicExpiryPool: publicPool).MapEndpoints(preview);
    return ((IEndpointRouteBuilder)preview).DataSources.SelectMany(source => source.Endpoints)
        .OfType<RouteEndpoint>().Any(endpoint => endpoint.RoutePattern.RawText?.EndsWith("/remove") == true);
}
if (HasRemoval("demos-consultant", true) ||
    HasRemoval(ConsultantCapacity.PreviewNamespace, false) ||
    !HasRemoval(ConsultantCapacity.PreviewNamespace, true) ||
    !HasRemoval(ConsultantCapacity.PublicNamespace, true, publicPool: true))
    throw new InvalidOperationException("Removal must be scoped to an explicitly enabled disposable preview.");
Console.WriteLine("PASS  Real removal is exposed only in the disposable expiry preview.");

var olderSlotCOrder = Guid.Parse("c19b2a93-4567-7000-8000-000000000001");
var newerSlotCOrder = Guid.Parse("c19b2a93-4568-7000-8000-000000000001");
var slotDOrder = Guid.Parse("d19b2a93-4568-7000-8000-000000000001");
var legacySlotCOrder = ConsultantCapacity.Registered[0].OrderId;
if (!ConsultantCapacity.IsNewerOrder(olderSlotCOrder, legacySlotCOrder) ||
    !ConsultantCapacity.IsNewerOrder(newerSlotCOrder, olderSlotCOrder) ||
    ConsultantCapacity.IsNewerOrder(olderSlotCOrder, newerSlotCOrder) ||
    ConsultantCapacity.IsNewerOrder(legacySlotCOrder, newerSlotCOrder) ||
    ConsultantCapacity.IsNewerOrder(newerSlotCOrder, newerSlotCOrder) ||
    ConsultantCapacity.IsNewerOrder(slotDOrder, olderSlotCOrder))
    throw new InvalidOperationException("A recyclable slot must accept only a newer allocation for the same slot.");
Console.WriteLine("PASS  Slot generation rejects stale, duplicate, and cross-slot allocations.");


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

Task<IResult> Lifecycle(Guid id, string action, bool authorized = true, string? body = null)
{
    var request = Request(authorized);
    request.ContentType = "application/json";
    request.Body = new MemoryStream(body is null ? JsonSerializer.SerializeToUtf8Bytes(new { action })
        : System.Text.Encoding.UTF8.GetBytes(body));
    return engine.LifecycleAsync(request, id.ToString(), CancellationToken.None);
}

async Task Expect(string name, Task<IResult> call, int status, string? phase = null)
{
    var response = await call;
    var actual = (response as IStatusCodeHttpResult)?.StatusCode;
    if (actual != status)
        throw new InvalidOperationException($"{name} expected HTTP {status}, received {actual}.");
    if (phase != null)
    {
        var expected = new EngineDemo($"managed-{order.Id}", phase, cluster.ConsultantSlot != null
            ? $"odoo-{cluster.ConsultantSlot}.demos-consultant.svc.cluster.local" : cluster.NextPortal
            ? "odoo-test.demos-next.svc.cluster.local" : cluster.Browser
            ? "odoo-test.demos-browser.svc.cluster.local" : "odoo-test.demos-odoo.svc.cluster.local");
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
await Expect("Lifecycle requires a bearer", Lifecycle(order.Id, "suspend", false), 401);
await Expect("Lifecycle requires a valid order", Lifecycle(Guid.Empty, "resume"), 422);
await Expect("Removal is unsupported", Lifecycle(order.Id, "remove"), 422);
await Expect("Duplicate actions are rejected", Lifecycle(order.Id, "", body: """{"action":"resume","action":"suspend"}"""), 422);
await Expect("Extra fields are rejected", Lifecycle(order.Id, "", body: """{"action":"resume","replicas":2}"""), 422);
if (cluster.Calls != 0)
    throw new InvalidOperationException("An invalid request reached Kubernetes.");

await Expect("Unclaimed order is unknown", Lookup(order.Id), 404);
await Expect("Cannot resume an unclaimed slot", Lifecycle(order.Id, "resume"), 404);
await Expect("Cannot suspend an unclaimed slot", Lifecycle(order.Id, "suspend"), 404);
cluster.ExpectPatches(0);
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

await Expect("Cannot suspend someone else's slot", Lifecycle(other.Id, "suspend"), 404);
cluster.ExpectPatches(1);
cluster.NextPatch = Outcome.LostReply;
await Expect("Lost suspend reply is retryable", Lifecycle(order.Id, "suspend"), 503);
engine = NewEngine();
cluster.ReadyReplicas = 0;
await Expect("Stale zero count after restart is ignored", Lifecycle(order.Id, "suspend"), 200, "suspending");
cluster.ObservedGeneration = cluster.Generation;
cluster.ActualReplicas = 1;
await Expect("Unready pod still prevents suspension", Lookup(order.Id), 200, "suspending");
cluster.ActualReplicas = null;
await Expect("Missing pod count prevents suspension", Lookup(order.Id), 200, "suspending");
cluster.ActualReplicas = 0;
cluster.ReadyReplicas = 1;
await Expect("Ready pod still prevents suspension", Lookup(order.Id), 200, "suspending");
cluster.ReadyReplicas = 0;
await Expect("Current generation scaled to zero", Lookup(order.Id), 200, "suspended");
await Expect("Duplicate suspend is a no-op", Lifecycle(order.Id, "suspend"), 200, "suspended");
await Expect("Create replay cannot wake a suspended slot", Create(order), 200, "suspended");
await Expect("Cannot resume someone else's slot", Lifecycle(other.Id, "resume"), 404);
cluster.ExpectPatches(2);
cluster.NextPatch = Outcome.LostReply;
await Expect("Lost resume reply is retryable", Lifecycle(order.Id, "resume"), 503);
engine = NewEngine();
cluster.ReadyReplicas = cluster.Replicas;
cluster.ActualReplicas = 1;
await Expect("Resume replay ignores stale readiness", Lifecycle(order.Id, "resume"), 200, "provisioning");
cluster.ObservedGeneration = cluster.Generation;
cluster.ReadyReplicas = 0;
await Expect("Resume waits for readiness", Lookup(order.Id), 200, "provisioning");
cluster.ReadyReplicas = 1;
await Expect("Resumed demo becomes ready", Lookup(order.Id), 200, "ready");
await Expect("Duplicate resume is a no-op", Lifecycle(order.Id, "resume"), 200, "ready");
cluster.ExpectPatches(3);
cluster.NextPatch = Outcome.SameOrderWon;
await Expect("Concurrent suspend rechecks desired count", Lifecycle(order.Id, "suspend"), 200, "suspending");
cluster.NextPatch = Outcome.Success;
await Expect("Resume acknowledges the scaling request", Lifecycle(order.Id, "resume"), 200, "provisioning");
cluster.NextPatch = Outcome.OwnerChanged;
await Expect("Stale suspend cannot scale a new owner", Lifecycle(order.Id, "suspend"), 404);
if (cluster.Replicas != 1) throw new InvalidOperationException("New owner was suspended.");
cluster.ExpectPatches(6);

cluster.Reset(Outcome.SameOrderWon);
await Expect("After a 409 the losing worker sees the same claim", Create(order), 200, "provisioning");
cluster.ExpectPatches(1);

cluster.Reset(Outcome.OtherOrderWon);
await Expect("After a 409 the losing worker respects a different owner", Create(order), 409);
cluster.ExpectPatches(1);

cluster.Reset(Outcome.Success);
await Expect("A new claim starts provisioning", Create(order), 200, "provisioning");
cluster.ExpectPatches(1);

// Browser mode must address only the second StatefulSet, including after a replay.
cluster.Reset(Outcome.Success);
cluster.Browser = true;
engine = new OdooEngine(http, () => cluster.Token, order.Template, bearer, browser: true);
await Expect("Browser slot is isolated", Create(order), 200, "provisioning");
cluster.ReadyReplicas = 1;
cluster.ActualReplicas = 1;
cluster.ObservedGeneration = cluster.Generation;
await Expect("Browser replay returns the browser host", Create(order), 200, "ready");
cluster.ExpectPatches(1);
await BrowserCheck.RunAsync(order.Template);

cluster.Reset(Outcome.Success);
cluster.Browser = false;
cluster.NextPortal = true;
engine = new OdooEngine(http, () => cluster.Token, order.Template, bearer, nextPortal: true);
await Expect("Next slot is isolated", Create(order), 200, "provisioning");
cluster.ReadyReplicas = 1;
cluster.ActualReplicas = 1;
cluster.ObservedGeneration = cluster.Generation;
await Expect("Next replay returns the Next host", Create(order), 200, "ready");
cluster.ExpectPatches(1);
await NextCheck.RunAsync(order.Template);
await ConsultantCheck.RunAsync(order.Template);

cluster.NextPortal = false;
engine = new OdooEngine(http, () => cluster.Token, order.Template, bearer, consultant: true);
var originalCalls = cluster.Calls;
await Expect("Unknown consultant cannot create", Create(order), 422);
await Expect("Unknown consultant cannot read", Lookup(order.Id), 404);
await Expect("Unknown consultant cannot scale", Lifecycle(order.Id, "suspend"), 404);
await Expect("B cannot provision A", Create(order with {
    Id = OdooEngine.ConsultantAId, CustomerEmail = "consultant-b@example.test" }), 422);
if (cluster.Calls != originalCalls) throw new InvalidOperationException("Unknown owner reached Kubernetes.");
foreach (var (slot, id) in new[] { ("a", OdooEngine.ConsultantAId), ("b", OdooEngine.ConsultantBId) })
{
    cluster.Reset(Outcome.Success);
    cluster.ConsultantSlot = slot;
    order = order with { Id = id, CustomerEmail = $"consultant-{slot}@example.test" };
    await Expect($"Consultant {slot} claims only the assigned slot", Create(order), 200, "provisioning");
    cluster.ReadyReplicas = 1;
    cluster.ObservedGeneration = cluster.Generation;
    await Expect($"Consultant {slot} receives own host", Lookup(id), 200, "ready");
    await Expect($"Consultant {slot} replay preserves readiness", Create(order), 200, "ready");
    cluster.ExpectPatches(1);
}

enum Outcome { Success, LostReply, SameOrderWon, OtherOrderWon, OwnerChanged }

sealed class FakeKubernetes : HttpMessageHandler
{
    public bool Browser { get; set; }
    public bool NextPortal { get; set; }
    public string? ConsultantSlot { get; set; }
    private string Resource => ConsultantSlot != null
        ? $"https://kubernetes.default.svc/apis/apps/v1/namespaces/demos-consultant/statefulsets/odoo-{ConsultantSlot}"
        : NextPortal
        ? "https://kubernetes.default.svc/apis/apps/v1/namespaces/demos-next/statefulsets/odoo-test"
        : Browser
        ? "https://kubernetes.default.svc/apis/apps/v1/namespaces/demos-browser/statefulsets/odoo-test"
        : "https://kubernetes.default.svc/apis/apps/v1/namespaces/demos-odoo/statefulsets/odoo-test";
    private const string Owner = "demos.odootec.com/order-id";
    private const string Digest = "demos.odootec.com/payload-sha256";
    private Dictionary<string, string>? annotations;
    private int patches;

    public string Token { get; } = Guid.NewGuid().ToString();
    public int Calls { get; private set; }
    public int Replicas { get; set; }
    public int Generation { get; private set; } = 1;
    public int? ActualReplicas { get; set; } = 0;
    public int ReadyReplicas { get; set; }
    public int ObservedGeneration { get; set; } = 1;
    public bool Unavailable { get; set; }
    public Outcome NextPatch { get; set; }

    public void Reset(Outcome outcome)
    {
        ActualReplicas = 0;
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
            if (request.Content?.Headers.ContentType?.MediaType != "application/merge-patch+json")
                throw new InvalidOperationException("Expected a JSON merge patch.");
            var patch = await request.Content.ReadFromJsonAsync<JsonElement>(ct);
            var metadata = patch.GetProperty("metadata");
            var spec = patch.GetProperty("spec");
            var desired = spec.GetProperty("replicas").GetInt32();
            if (metadata.GetProperty("resourceVersion").GetString() != $"version-{Generation}" ||
                patch.EnumerateObject().Count() != 2 || spec.EnumerateObject().Count() != 1)
                throw new InvalidOperationException("Expected only metadata and replicas guarded by resourceVersion.");
            if (annotations is null)
            {
                if (Replicas != 0 || desired != 1)
                    throw new InvalidOperationException("Unexpected claim.");
                annotations = metadata.GetProperty("annotations").Deserialize<Dictionary<string, string>>();
                if (annotations == null || !Guid.TryParseExact(annotations[Owner], "D", out _) ||
                    annotations[Digest].Length != 64 || !annotations[Digest].All(char.IsAsciiHexDigit))
                    throw new InvalidOperationException("The claim must store a UUID and SHA-256 fingerprint.");
            }
            else
            {
                if (metadata.EnumerateObject().Count() != 1 || desired != 1 - Replicas)
                    throw new InvalidOperationException("Lifecycle may only change replica count.");
                if (NextPatch == Outcome.OwnerChanged)
                {
                    annotations[Owner] = Guid.NewGuid().ToString();
                    Generation++;
                    return new(HttpStatusCode.Conflict);
                }
            }

            // Model the winning write before the client observes a timeout or conflict.
            Replicas = desired;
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
                status = new { replicas = ActualReplicas, ReadyReplicas, ObservedGeneration }
            })
        };
    }
}
