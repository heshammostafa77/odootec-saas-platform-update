using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Demos.Pilot;

// A single preconfigured StatefulSet is both the capacity limit and the durable order record.
internal sealed class OdooEngine(HttpClient kubernetes, Func<string> readToken, string template, string bearer)
{
    private const string ServiceAccount = "/var/run/secrets/kubernetes.io/serviceaccount/";
    private const string Resource = "/apis/apps/v1/namespaces/demos-odoo/statefulsets/odoo-test";
    private const string Managed = "/api/internal/managed-saas";
    private const string Owner = "demos.odootec.com/order-id";
    private const string Digest = "demos.odootec.com/payload-sha256";
    private const string Host = "odoo-test.demos-odoo.svc.cluster.local";
    private readonly byte[] expected = Hash("Bearer " + bearer);
    private static readonly JsonSerializerOptions Input = new(JsonSerializerDefaults.Web)
    {
        UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
        AllowDuplicateProperties = false,
        PropertyNameCaseInsensitive = false,
        NumberHandling = JsonNumberHandling.Strict
    };

    public static HttpClient CreateKubernetesClient()
    {
        var trust = new X509ChainPolicy
        {
            TrustMode = X509ChainTrustMode.CustomRootTrust,
            RevocationMode = X509RevocationMode.NoCheck,
            DisableCertificateDownloads = true
        };
        trust.CustomTrustStore.ImportFromPemFile(ServiceAccount + "ca.crt");
        return new HttpClient(new SocketsHttpHandler
        {
            UseProxy = false, AllowAutoRedirect = false,
            SslOptions = { CertificateChainPolicy = trust }
        })
        {
            BaseAddress = new Uri("https://kubernetes.default.svc"),
            MaxResponseContentBufferSize = 512 * 1024
        };
    }

    public static OdooEngine FromEnvironment(HttpClient client)
    {
        var token = Environment.GetEnvironmentVariable("DemosEngine__Token");
        var template = Environment.GetEnvironmentVariable("DemosEngine__Template");
        if (string.IsNullOrWhiteSpace(token) || template is null ||
            !new PilotOrder(Guid.NewGuid(), template, "odoo-test").Valid())
            throw new InvalidOperationException("Missing or invalid pilot engine settings.");

        // Projected service account tokens rotate during the lifetime of the process.
        return new(client, () => File.ReadAllText(ServiceAccount + "token").Trim(), template, token);
    }

    public void MapEndpoints(WebApplication app)
    {
        app.MapPost(Managed, CreateAsync);
        app.MapGet(Managed + "/managed-{id}", GetAsync);
    }

    private static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));
    private bool Authorized(HttpRequest request) =>
        CryptographicOperations.FixedTimeEquals(Hash(request.Headers.Authorization.ToString()), expected);

    internal async Task<IResult> CreateAsync(HttpRequest request, CancellationToken ct)
    {
        if (!Authorized(request)) return Results.Unauthorized();
        if (!request.HasJsonContentType()) return Results.UnprocessableEntity();
        Order? order;
        try
        {
            order = await JsonSerializer.DeserializeAsync<Order>(request.Body, Input, ct);
        }
        catch (JsonException) { return Results.UnprocessableEntity(); }

        if (order is not { Term: 1, Seats: 1, OdooSubdomain: "odoo-test" } || order.Template != template ||
            order.Id == Guid.Empty || request.Headers["Idempotency-Key"].ToString() != order.Id.ToString() ||
            string.IsNullOrWhiteSpace(order.Company) || string.IsNullOrWhiteSpace(order.CustomerEmail))
            return Results.UnprocessableEntity();

        var digest = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(order, Input)));
        return await ResolveAsync(order.Id, digest, ct);
    }

    internal Task<IResult> GetAsync(HttpRequest request, string id, CancellationToken ct)
    {
        if (!Authorized(request)) return Task.FromResult(Results.Unauthorized());
        if (!Guid.TryParseExact(id, "D", out var uuid) || uuid == Guid.Empty)
            return Task.FromResult(Results.UnprocessableEntity());
        return ResolveAsync(uuid, null, ct);
    }

    private async Task<IResult> ResolveAsync(Guid id, string? digest, CancellationToken ct)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(7));
        try
        {
            // A stale resourceVersion may mean another worker accepted this same request.
            for (var attempt = 0; attempt < 3; attempt++)
            {
                using var get = await SendAsync(HttpMethod.Get, null, deadline.Token);
                var state = await ReadAsync(get, deadline.Token);
                var annotations = state.Metadata.Annotations;
                var owner = annotations?.GetValueOrDefault(Owner);
                var fingerprint = annotations?.GetValueOrDefault(Digest);
                if (digest is null && owner != id.ToString()) return Results.NotFound();
                if (owner is not null || fingerprint is not null || state.Spec.Replicas != 0)
                {
                    if (owner != id.ToString() || fingerprint is null || (digest != null && digest != fingerprint))
                        return Results.Conflict();
                    return Describe(id, state);
                }

                var patch = new
                {
                    metadata = new
                    {
                        resourceVersion = state.Metadata.ResourceVersion,
                        annotations = new Dictionary<string, string> { [Owner] = id.ToString(), [Digest] = digest! }
                    },
                    spec = new { replicas = 1 }
                };
                using var response = await SendAsync(HttpMethod.Patch, JsonContent.Create(patch,
                    new MediaTypeHeaderValue("application/merge-patch+json")), deadline.Token);
                if (response.StatusCode == HttpStatusCode.Conflict) continue;
                var claimed = await ReadAsync(response, deadline.Token);
                if (claimed.Metadata.Annotations?.GetValueOrDefault(Owner) != id.ToString() ||
                    claimed.Metadata.Annotations.GetValueOrDefault(Digest) != digest || claimed.Spec.Replicas != 1)
                    return Results.StatusCode(503);
                return Describe(id, claimed);
            }
        }
        catch (Exception e) when (e is HttpRequestException or IOException or UnauthorizedAccessException
            or OperationCanceledException or JsonException or FormatException)
        {
            // The worker can replay an ambiguous PATCH safely using the same key.
            return Results.StatusCode(503);
        }
        return Results.StatusCode(503);
    }

    private async Task<HttpResponseMessage> SendAsync(HttpMethod method, HttpContent? content, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, Resource) { Content = content };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", readToken());
        return await kubernetes.SendAsync(request, ct);
    }

    private static async Task<StatefulSet> ReadAsync(HttpResponseMessage response, CancellationToken ct)
    {
        response.EnsureSuccessStatusCode();
        var state = await response.Content.ReadFromJsonAsync<StatefulSet>(ct);
        if (state?.Metadata is null || string.IsNullOrEmpty(state.Metadata.ResourceVersion) ||
            state.Metadata.Generation < 1 || state.Spec?.Replicas is null)
            throw new JsonException();
        return state;
    }

    private static IResult Describe(Guid id, StatefulSet state)
    {
        var status = state.Spec.Replicas != 1 ? "failed" :
            state.Status?.ObservedGeneration == state.Metadata.Generation && state.Status.ReadyReplicas == 1
                ? "ready" : "provisioning";
        return Results.Ok(new EngineDemo($"managed-{id}", status, Host));
    }

    private sealed record Order(Guid Id, string Template, string Company, string CustomerEmail,
        string OdooSubdomain, int Term, int Seats);
    private sealed record StatefulSet(Metadata Metadata, Spec Spec, Status? Status);
    private sealed record Metadata(string ResourceVersion, long Generation, Dictionary<string, string>? Annotations);
    private sealed record Spec(int? Replicas);
    private sealed record Status(long ObservedGeneration, int ReadyReplicas);
}
