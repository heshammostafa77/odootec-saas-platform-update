using System.Net;
using System.Net.Http.Headers;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Demos.Pilot;

// Each preconfigured StatefulSet is both the capacity limit and the durable order record.
internal sealed partial class OdooEngine(HttpClient kubernetes, Func<string> readToken, string template, string bearer, bool browser = false, bool nextPortal = false, bool consultant = false,
    string consultantNamespace = "demos-consultant", bool registeredCapacity = false, bool disposableExpiry = false,
    bool publicExpiryPool = false)
{
    private const string ServiceAccount = "/var/run/secrets/kubernetes.io/serviceaccount/";
    internal static readonly Guid ConsultantAId = new("81fa07d0-1cd0-49ec-a008-b93d4b5d1b90");
    internal static readonly Guid ConsultantBId = new("96c55032-c305-4807-a6b2-ca739a2904eb");
    internal const string ConsultantAHost = "odoo-a.demos-consultant.svc.cluster.local";
    internal const string ConsultantBHost = "odoo-b.demos-consultant.svc.cluster.local";
    private readonly string defaultResource = nextPortal
        ? "/apis/apps/v1/namespaces/demos-next/statefulsets/odoo-test"
        : browser
        ? "/apis/apps/v1/namespaces/demos-browser/statefulsets/odoo-test"
        : "/apis/apps/v1/namespaces/demos-odoo/statefulsets/odoo-test";
    private const string Managed = "/api/internal/managed-saas";
    private const string Owner = "demos.odootec.com/order-id";
    private const string Digest = "demos.odootec.com/payload-sha256";
    internal const string BrowserHost = "odoo-test.demos-browser.svc.cluster.local";
    internal const string NextHost = "odoo-test.demos-next.svc.cluster.local";
    private readonly string defaultHost = nextPortal ? NextHost : browser ? BrowserHost : "odoo-test.demos-odoo.svc.cluster.local";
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
        return new(client, () => File.ReadAllText(ServiceAccount + "token").Trim(), template, token,
            Environment.GetEnvironmentVariable("DEMOS_PILOT_BROWSER") == "1",
            Environment.GetEnvironmentVariable("DEMOS_PILOT_NEXT") == "1",
            Environment.GetEnvironmentVariable("DEMOS_PILOT_CONSULTANT") == "1",
            ConsultantCapacity.Namespace(), ConsultantCapacity.Enabled, ConsultantCapacity.ExpiryPolicy() is not null,
            ConsultantCapacity.PublicExpiryPool);
    }

    public void MapEndpoints(WebApplication app)
    {
        app.MapPost(Managed, CreateAsync);
        app.MapPost(Managed + "/managed-{id}/lifecycle", LifecycleAsync);
        app.MapGet(Managed + "/managed-{id}", GetAsync);
        if (PreviewRemovalEnabled)
        {
            app.MapPost(Managed + "/managed-{id}/remove", RemoveDisposableAsync);
            if (adminCredentialToken is not null)
                app.MapGet(Managed + "/managed-{id:guid}/admin-credentials", ReadAdminCredentialsAsync);
        }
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

        if (consultant && !((order.Id == ConsultantAId && order.CustomerEmail == "consultant-a@example.test") ||
                            (order.Id == ConsultantBId && order.CustomerEmail == "consultant-b@example.test") ||
                            (registeredCapacity && ConsultantCapacity.RegisteredSlot(order.Id) is not null &&
                             order.CustomerEmail is not ("consultant-a@example.test" or "consultant-b@example.test"))))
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

    internal async Task<IResult> LifecycleAsync(HttpRequest request, string id, CancellationToken ct)
    {
        if (!Authorized(request)) return Results.Unauthorized();
        if (!Guid.TryParseExact(id, "D", out var uuid) || uuid == Guid.Empty || !request.HasJsonContentType())
            return Results.UnprocessableEntity();
        Lifecycle? command;
        try
        {
            command = await JsonSerializer.DeserializeAsync<Lifecycle>(request.Body, Input, ct);
        }
        catch (JsonException) { return Results.UnprocessableEntity(); }

        if (command?.Action is not ("suspend" or "resume")) return Results.UnprocessableEntity();
        return await ResolveAsync(uuid, null, ct, command.Action == "suspend" ? 0 : 1);
    }

    private async Task<IResult> ResolveAsync(Guid id, string? digest, CancellationToken ct, int? target = null)
    {
        // Keep the binding request-local even when both owners provision concurrently.
        var resource = defaultResource;
        var host = defaultHost;
        if (consultant)
        {
            var slot = id == ConsultantAId ? "a" : id == ConsultantBId ? "b" :
                registeredCapacity ? ConsultantCapacity.RegisteredSlot(id)?.Name : null;
            if (slot is null) return Results.NotFound();
            resource = $"/apis/apps/v1/namespaces/{consultantNamespace}/statefulsets/odoo-{slot}";
            host = $"odoo-{slot}.{consultantNamespace}.svc.cluster.local";
        }
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(7));
        try
        {
            // A stale resourceVersion may mean another worker accepted this same request.
            for (var attempt = 0; attempt < 3; attempt++)
            {
                using var get = await SendAsync(resource, HttpMethod.Get, null, deadline.Token);
                var state = await ReadAsync(get, deadline.Token);
                var annotations = state.Metadata.Annotations;
                var owner = annotations?.GetValueOrDefault(Owner);
                var fingerprint = annotations?.GetValueOrDefault(Digest);
                var cleanup = annotations?.GetValueOrDefault(Cleanup);
                if (PreviewRemovalEnabled && digest is not null && ConsultantCapacity.RegisteredSlot(id) is { } registered)
                {
                    if (cleanup == Preparing)
                        return owner == id.ToString() && digest == fingerprint
                            ? await PrepareSlotAsync(resource, registered, id, host, state, deadline.Token)
                            : Results.Conflict();
                    if ((owner is null && fingerprint is null && cleanup is null) ||
                        (cleanup == "completed" && Guid.TryParse(owner, out var previous) &&
                         ConsultantCapacity.IsNewerOrder(id, previous)))
                        return await ClaimSlotAsync(resource, id, digest, state, deadline.Token);
                }
                if (cleanup == "completed") return Results.NotFound();
                if (cleanup is not null && (target is not null || digest is not null)) return Results.Conflict();
                var version = state.Metadata.ResourceVersion;
                var replicas = target ?? 1;
                object patch;
                if (digest != null && owner is null && fingerprint is null && state.Spec.Replicas == 0)
                {
                    patch = new
                    {
                        metadata = new
                        {
                            resourceVersion = version,
                            annotations = new Dictionary<string, string> { [Owner] = id.ToString(), [Digest] = digest }
                        },
                        spec = new { replicas }
                    };
                }
                else
                {
                    if (digest is null && owner != id.ToString()) return Results.NotFound();
                    if (owner != id.ToString() || string.IsNullOrEmpty(fingerprint) || (digest != null && digest != fingerprint))
                        return Results.Conflict();
                    // A create replay only describes the existing claim, even while suspended.
                    if (target is null || target == state.Spec.Replicas) return Describe(id, host, state);
                    if (state.Spec.Replicas is not (0 or 1)) return Results.Conflict();
                    patch = new { metadata = new { resourceVersion = version }, spec = new { replicas } };
                }
                using var response = await SendAsync(resource, HttpMethod.Patch, JsonContent.Create(patch,
                    new MediaTypeHeaderValue("application/merge-patch+json")), deadline.Token);
                if (response.StatusCode == HttpStatusCode.Conflict) continue;
                var updated = await ReadAsync(response, deadline.Token);
                if (updated.Metadata.Annotations?.GetValueOrDefault(Owner) != id.ToString() ||
                    updated.Metadata.Annotations.GetValueOrDefault(Digest) != (digest ?? fingerprint) || updated.Spec.Replicas != replicas)
                    return Results.StatusCode(503);
                return Describe(id, host, updated);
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

    private async Task<HttpResponseMessage> SendAsync(string resource, HttpMethod method, HttpContent? content, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(method, resource) { Content = content };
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

    private static IResult Describe(Guid id, string host, StatefulSet state)
    {
        var observed = state.Status?.ObservedGeneration == state.Metadata.Generation;
        var status = state.Spec.Replicas switch
        {
            0 => observed && state.Status is { Replicas: 0, ReadyReplicas: 0 } ? "suspended" : "suspending",
            1 => observed && state.Status is { ReadyReplicas: 1 } ? "ready" : "provisioning",
            _ => "failed"
        };
        return Results.Ok(new EngineDemo($"managed-{id}", status, host));
    }

    private sealed record Lifecycle(string Action);
    private sealed record Order(Guid Id, string Template, string Company, string CustomerEmail,
        string OdooSubdomain, int Term, int Seats);
    private sealed record StatefulSet(Metadata Metadata, Spec Spec, Status? Status);
    private sealed record Metadata(string ResourceVersion, long Generation, Dictionary<string, string>? Annotations,
        Dictionary<string, string>? Labels);
    private sealed record Spec(int? Replicas);
    private sealed record Status(long ObservedGeneration, int? Replicas, int ReadyReplicas);
}
