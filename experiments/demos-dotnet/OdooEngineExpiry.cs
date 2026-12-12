using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Security.Cryptography;

namespace Demos.Pilot;

internal sealed partial class OdooEngine
{
    private const string Cleanup = "demos.odootec.com/cleanup";
    private const string Preparing = "preparing";
    private const string Allocation = "demos.odootec.com/allocation";
    private static readonly string[] SlotPasswords = ["postgres-admin", "database-password", "master-password", "login-password"];
    private const string Disposable = "demos.odootec.com/disposable";

    private bool PreviewRemovalEnabled => consultant && registeredCapacity && disposableExpiry &&
        (consultantNamespace == ConsultantCapacity.PreviewNamespace ||
         (publicExpiryPool && consultantNamespace == ConsultantCapacity.PublicNamespace));

    private readonly string? adminCredentialToken = Environment.GetEnvironmentVariable("DemosEngine__AdminOdooToken")
        is { Length: >= 32 } token ? token : null;

    private async Task<IResult> ReadAdminCredentialsAsync(HttpRequest request, Guid id, CancellationToken ct)
    {
        if (adminCredentialToken is null ||
            !CryptographicOperations.FixedTimeEquals(Hash("Bearer " + adminCredentialToken),
                Hash(request.Headers.Authorization.ToString()))) return Results.Unauthorized();
        if (ConsultantCapacity.RegisteredSlot(id) is not { } slot) return Results.NotFound();
        var name = $"odoo-{slot.Name}";
        try
        {
            using var get = await SendAsync($"/apis/apps/v1/namespaces/{consultantNamespace}/statefulsets/{name}",
                HttpMethod.Get, null, ct);
            if (get.StatusCode == HttpStatusCode.NotFound) return Results.NotFound();
            var state = await ReadAsync(get, ct);
            if (!IsDisposable(state) || state.Metadata.Annotations?.GetValueOrDefault(Owner) != id.ToString() ||
                state.Metadata.Annotations.GetValueOrDefault(Cleanup) is not null || state.Spec.Replicas != 1 ||
                state.Metadata.Generation != state.Status?.ObservedGeneration || state.Status.ReadyReplicas != 1)
                return Results.NotFound();

            using var response = await SendAsync($"/api/v1/namespaces/{consultantNamespace}/secrets/{name}-runtime",
                HttpMethod.Get, null, ct);
            if (response.StatusCode == HttpStatusCode.NotFound) return Results.NotFound();
            response.EnsureSuccessStatusCode();
            var secret = await response.Content.ReadFromJsonAsync<SlotSecret>(ct);
            if (secret?.Metadata.Annotations?.GetValueOrDefault(Allocation) != id.ToString() ||
                !secret.Data.TryGetValue("login-password", out var encodedPassword)) return Results.NotFound();
            var password = System.Text.Encoding.UTF8.GetString(Convert.FromBase64String(encodedPassword));
            if (password.Length < 16) return Results.NotFound();
            request.HttpContext.Response.Headers.CacheControl = "no-store";
            return Results.Ok(new AdminOdooCredentials($"odoo_consultant_{slot.Name}", $"consultant-{slot.Name}", password));
        }
        catch (Exception error) when (error is HttpRequestException or IOException or JsonException or FormatException)
        {
            return Results.StatusCode(503);
        }
    }

    private async Task<IResult> RemoveDisposableAsync(HttpRequest request, Guid id, CancellationToken ct)
    {
        if (!Authorized(request)) return Results.Unauthorized();
        if (ConsultantCapacity.RegisteredSlot(id) is not { } slot || !request.HasJsonContentType())
            return Results.UnprocessableEntity();

        Confirmation? command;
        try { command = await JsonSerializer.DeserializeAsync<Confirmation>(request.Body, Input, ct); }
        catch (JsonException) { return Results.UnprocessableEntity(); }
        if (command?.ConfirmationHost != slot.Host(consultantNamespace)) return Results.Conflict();

        var name = $"odoo-{slot.Name}";
        var workloads = $"/apis/apps/v1/namespaces/{consultantNamespace}/statefulsets/";
        var resources = $"/api/v1/namespaces/{consultantNamespace}/";
        var anchor = workloads + name;
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(8));
        var token = deadline.Token;
        try
        {
            using var get = await SendAsync(anchor, HttpMethod.Get, null, token);
            if (get.StatusCode == HttpStatusCode.NotFound) return Results.Conflict();
            var state = await ReadAsync(get, token);
            if (state.Metadata.Labels?.GetValueOrDefault(Disposable) != "true" ||
                state.Metadata.Annotations?.GetValueOrDefault(Owner) != id.ToString() ||
                string.IsNullOrEmpty(state.Metadata.Annotations.GetValueOrDefault(Digest)) ||
                state.Spec.Replicas != 0 || state.Metadata.Generation != state.Status?.ObservedGeneration ||
                state.Status is not { Replicas: 0, ReadyReplicas: 0 })
                return Results.Conflict();

            var cleanup = state.Metadata.Annotations.GetValueOrDefault(Cleanup);
            if (cleanup == "completed") return Results.Accepted();
            if (cleanup is null)
                return await MarkCleanupAsync(anchor, state.Metadata.ResourceVersion, "started", token);
            if (cleanup != "started") return Results.Conflict();

            // Keep the fenced Odoo StatefulSet as the durable owner record. A
            // retry can recheck each resource without ever recreating a slot.
            if (await ExistsAsync(resources + "pods/" + name + "-0", token)) return Results.Accepted();
            var database = workloads + name + "-postgres";
            using var getDatabase = await SendAsync(database, HttpMethod.Get, null, token);
            var databaseState = await ReadAsync(getDatabase, token);
            if (!IsDisposable(databaseState)) return Results.Conflict();
            if (databaseState.Spec.Replicas == 1)
            {
                if (!await IsSlotPhaseAsync(anchor, id, "started", token)) return Results.Accepted();
                await PatchAsync(database, new
                {
                    metadata = new { resourceVersion = databaseState.Metadata.ResourceVersion },
                    spec = new { replicas = 0 }
                }, token);
                return Results.Accepted();
            }
            if (!IsStopped(databaseState)) return Results.Accepted();
            if (await ExistsAsync(resources + "pods/" + name + "-postgres-0", token)) return Results.Accepted();
            if (!await RemoveClaimAsync(resources + "persistentvolumeclaims/filestore-" + name + "-0", anchor, id, token))
                return Results.Accepted();
            if (!await RemoveClaimAsync(resources + "persistentvolumeclaims/data-" + name + "-postgres-0", anchor, id, token))
                return Results.Accepted();

            return await MarkCleanupAsync(anchor, state.Metadata.ResourceVersion, "completed", token);
        }
        catch (InvalidDataException) { return Results.Conflict(); }
        catch (Exception error) when (error is HttpRequestException or IOException or JsonException
            or OperationCanceledException or UnauthorizedAccessException)
        {
            return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
        }
    }

    private async Task<IResult> MarkCleanupAsync(string resource, string version, string phase, CancellationToken ct)
    {
        var update = new { metadata = new { resourceVersion = version, annotations = new Dictionary<string, string>
            { [Cleanup] = phase } } };
        using var response = await SendAsync(resource, HttpMethod.Patch, JsonContent.Create(update,
            new MediaTypeHeaderValue("application/merge-patch+json")), ct);
        if (response.StatusCode == HttpStatusCode.Conflict) return Results.StatusCode(503);
        var state = await ReadAsync(response, ct);
        return state.Metadata.Annotations?.GetValueOrDefault(Cleanup) == phase
            ? Results.Accepted() : Results.StatusCode(503);
    }

    private async Task<bool> ExistsAsync(string resource, CancellationToken ct)
    {
        using var response = await SendAsync(resource, HttpMethod.Get, null, ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return false;
        response.EnsureSuccessStatusCode();
        return true;
    }

    private async Task<bool> RemoveClaimAsync(string resource, string anchor, Guid id, CancellationToken ct)
    {
        using var get = await SendAsync(resource, HttpMethod.Get, null, ct);
        if (get.StatusCode == HttpStatusCode.NotFound) return true;
        get.EnsureSuccessStatusCode();
        var obj = await get.Content.ReadFromJsonAsync<DisposableResource>(ct);
        var part = obj?.Metadata;
        if (part?.Labels?.GetValueOrDefault(Disposable) != "true" || string.IsNullOrWhiteSpace(part.Uid))
            throw new InvalidDataException("The resource is not marked as disposable.");
        if (part.DeletionTimestamp is not null || !await IsSlotPhaseAsync(anchor, id, "started", ct))
            return false;
        using var response = await SendAsync(resource, HttpMethod.Delete, JsonContent.Create(new
        {
            apiVersion = "v1", kind = "DeleteOptions", propagationPolicy = "Foreground",
            preconditions = new { uid = part.Uid }
        }), ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return true;
        response.EnsureSuccessStatusCode();
        return false;
    }

    private static bool IsDisposable(StatefulSet state) =>
        state.Metadata.Labels?.GetValueOrDefault(Disposable) == "true";

    private static bool IsStopped(StatefulSet state) =>
        state.Spec.Replicas == 0 && state.Metadata.Generation == state.Status?.ObservedGeneration &&
        state.Status is { Replicas: 0, ReadyReplicas: 0 };

    private async Task<bool> IsSlotPhaseAsync(string anchor, Guid id, string phase, CancellationToken ct)
    {
        using var response = await SendAsync(anchor, HttpMethod.Get, null, ct);
        var state = await ReadAsync(response, ct);
        return IsDisposable(state) && state.Spec.Replicas == 0 &&
            state.Metadata.Annotations?.GetValueOrDefault(Owner) == id.ToString() &&
            state.Metadata.Annotations.GetValueOrDefault(Cleanup) == phase;
    }

    private async Task<bool> PatchAsync(string resource, object patch, CancellationToken ct)
    {
        using var response = await SendAsync(resource, HttpMethod.Patch,
            JsonContent.Create(patch, new MediaTypeHeaderValue("application/merge-patch+json")), ct);
        if (response.StatusCode == HttpStatusCode.Conflict) return false;
        response.EnsureSuccessStatusCode();
        return true;
    }

    private async Task<IResult> ClaimSlotAsync(string anchor, Guid id, string digest, StatefulSet state, CancellationToken ct)
    {
        if (!IsDisposable(state) || !IsStopped(state)) return Results.StatusCode(503);
        await PatchAsync(anchor, new
        {
            metadata = new
            {
                resourceVersion = state.Metadata.ResourceVersion,
                annotations = new Dictionary<string, string> { [Owner] = id.ToString(), [Digest] = digest, [Cleanup] = Preparing }
            }
        }, ct);
        // Replays resume preparation before this order is allowed to launch.
        return Results.StatusCode(503);
    }

    private async Task<IResult> PrepareSlotAsync(string anchor, ConsultantSlot slot, Guid id, string host,
        StatefulSet state, CancellationToken ct)
    {
        if (!IsDisposable(state) || !IsStopped(state)) return Results.StatusCode(503);
        var name = $"odoo-{slot.Name}";
        var database = anchor + "-postgres";
        var resources = $"/api/v1/namespaces/{consultantNamespace}/";
        var secretPath = resources + "secrets/" + name + "-runtime";
        using var getDatabase = await SendAsync(database, HttpMethod.Get, null, ct);
        var db = await ReadAsync(getDatabase, ct);
        if (!IsDisposable(db)) return Results.Conflict();

        if (db.Spec.Replicas == 0)
        {
            if (!IsStopped(db) || await ExistsAsync(resources + "pods/" + name + "-postgres-0", ct) ||
                await ExistsAsync(resources + "pods/" + name + "-0", ct) ||
                await ExistsAsync(resources + "persistentvolumeclaims/filestore-" + name + "-0", ct) ||
                await ExistsAsync(resources + "persistentvolumeclaims/data-" + name + "-postgres-0", ct))
                return Results.StatusCode(503);

            using var getSecret = await SendAsync(secretPath, HttpMethod.Get, null, ct);
            getSecret.EnsureSuccessStatusCode();
            var secret = await getSecret.Content.ReadFromJsonAsync<SlotSecret>(ct);
            if (secret?.Metadata.ResourceVersion is not { Length: > 0 } secretVersion ||
                SlotPasswords.Any(key => !secret.Data.ContainsKey(key))) return Results.Conflict();
            var allocation = id.ToString();
            if (!await IsSlotPhaseAsync(anchor, id, Preparing, ct)) return Results.StatusCode(503);
            if (secret.Metadata.Annotations?.GetValueOrDefault(Allocation) != allocation)
            {
                if (!await PatchAsync(secretPath, new
                {
                    metadata = new { resourceVersion = secretVersion, annotations = new Dictionary<string, string>
                        { [Allocation] = allocation } },
                    data = SlotPasswords.ToDictionary(key => key, _ => EncodeSecret(
                        Convert.ToHexString(RandomNumberGenerator.GetBytes(24))))
                        .Append(KeyValuePair.Create("allocation-id", EncodeSecret(allocation)))
                        .ToDictionary()
                }, ct)) return Results.StatusCode(503);
            }
            if (await IsSlotPhaseAsync(anchor, id, Preparing, ct))
                await PatchAsync(database, new
                {
                    metadata = new { resourceVersion = db.Metadata.ResourceVersion, annotations = new Dictionary<string, string>
                        { [Allocation] = allocation } },
                    spec = AllocationPodSpec(id)
                }, ct);
            return Results.StatusCode(503);
        }

        if (db.Spec.Replicas != 1 || db.Metadata.Annotations?.GetValueOrDefault(Allocation) != id.ToString() ||
            db.Metadata.Generation != db.Status?.ObservedGeneration || db.Status.ReadyReplicas != 1)
            return Results.StatusCode(503);
        using var updated = await SendAsync(anchor, HttpMethod.Patch, JsonContent.Create(new
        {
            metadata = new { resourceVersion = state.Metadata.ResourceVersion, annotations = new Dictionary<string, string?>
                { [Cleanup] = null } },
            spec = AllocationPodSpec(id)
        }, new MediaTypeHeaderValue("application/merge-patch+json")), ct);
        if (updated.StatusCode == HttpStatusCode.Conflict) return Results.StatusCode(503);
        return Describe(id, host, await ReadAsync(updated, ct));
    }

    private static string EncodeSecret(string value) =>
        Convert.ToBase64String(System.Text.Encoding.UTF8.GetBytes(value));

    private static object AllocationPodSpec(Guid id) => new
    {
        replicas = 1,
        template = new { metadata = new { annotations = new Dictionary<string, string> { [Allocation] = id.ToString() } } }
    };

    private sealed record SlotSecret(SlotSecretMetadata Metadata, Dictionary<string, string> Data);
    private sealed record SlotSecretMetadata(string ResourceVersion, Dictionary<string, string>? Annotations);

    private sealed record Confirmation(
        [property: System.Text.Json.Serialization.JsonPropertyName("confirmation")] string ConfirmationHost);
    private sealed record DisposableResource(DisposableMetadata Metadata);
    private sealed record DisposableMetadata(string Uid, string? DeletionTimestamp, Dictionary<string, string>? Labels);
}
