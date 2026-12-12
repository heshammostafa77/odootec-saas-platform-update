using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;

namespace Demos.Pilot;

internal sealed partial class OdooEngine
{
    private const string Cleanup = "demos.odootec.com/cleanup";
    private const string Disposable = "demos.odootec.com/disposable";

    private bool PreviewRemovalEnabled => consultant && registeredCapacity && disposableExpiry &&
        consultantNamespace == ConsultantCapacity.PreviewNamespace;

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
            if (!await RemoveResourceAsync(workloads + name + "-postgres", token)) return Results.Accepted();
            if (await ExistsAsync(resources + "pods/" + name + "-postgres-0", token)) return Results.Accepted();
            if (!await RemoveResourceAsync(resources + "persistentvolumeclaims/filestore-" + name + "-0", token))
                return Results.Accepted();
            if (!await RemoveResourceAsync(resources + "persistentvolumeclaims/data-" + name + "-postgres-0", token))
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

    private async Task<bool> RemoveResourceAsync(string resource, CancellationToken ct)
    {
        using var get = await SendAsync(resource, HttpMethod.Get, null, ct);
        if (get.StatusCode == HttpStatusCode.NotFound) return true;
        get.EnsureSuccessStatusCode();
        var obj = await get.Content.ReadFromJsonAsync<DisposableResource>(ct);
        var part = obj?.Metadata;
        if (part?.Labels?.GetValueOrDefault(Disposable) != "true" || string.IsNullOrWhiteSpace(part.Uid))
            throw new InvalidDataException("The resource is not marked as disposable.");
        if (part.DeletionTimestamp is not null) return false;
        using var response = await SendAsync(resource, HttpMethod.Delete, JsonContent.Create(new
        {
            apiVersion = "v1", kind = "DeleteOptions", propagationPolicy = "Foreground",
            preconditions = new { uid = part.Uid }
        }), ct);
        if (response.StatusCode == HttpStatusCode.NotFound) return true;
        response.EnsureSuccessStatusCode();
        return false;
    }

    private sealed record Confirmation(
        [property: System.Text.Json.Serialization.JsonPropertyName("confirmation")] string ConfirmationHost);
    private sealed record DisposableResource(DisposableMetadata Metadata);
    private sealed record DisposableMetadata(string Uid, string? DeletionTimestamp, Dictionary<string, string>? Labels);
}
