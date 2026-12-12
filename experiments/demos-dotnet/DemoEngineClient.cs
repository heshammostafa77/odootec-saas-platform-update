using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Demos.Pilot;

internal sealed class DemoEngineClient(HttpClient http, string token)
{
    private const string ManagedSaas = "/api/internal/managed-saas";
    private const int MaxBodyBytes = 16 * 1024;
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    public async Task<EngineDemo> CreateAsync(DemoOrder order, CancellationToken cancellationToken)
    {
        using var request = CreateRequest(HttpMethod.Post, ManagedSaas, order);
        request.Headers.Add("Idempotency-Key", order.Id.ToString());
        using var response = await SendAsync(request, TimeSpan.FromSeconds(10), cancellationToken);
        return await ReadDemoAsync(response, order.Id, cancellationToken);
    }

    public async Task<EngineDemo?> GetAsync(Guid id, CancellationToken cancellationToken)
    {
        using var request = CreateRequest(HttpMethod.Get, DemoPath(id));
        using var response = await SendAsync(request, TimeSpan.FromSeconds(10), cancellationToken);
        return response.StatusCode == HttpStatusCode.NotFound
            ? null
            : await ReadDemoAsync(response, id, cancellationToken);
    }

    public Task SuspendAsync(Guid id, CancellationToken cancellationToken) =>
        PostAsync(DemoPath(id) + "/lifecycle", new { action = "suspend" }, TimeSpan.FromSeconds(10), cancellationToken);

    public Task ResumeAsync(Guid id, CancellationToken cancellationToken) =>
        PostAsync(DemoPath(id) + "/lifecycle", new { action = "resume" }, TimeSpan.FromSeconds(10), cancellationToken);

    public Task RemoveAsync(Guid id, string host, CancellationToken cancellationToken) =>
        PostAsync(DemoPath(id) + "/remove", new { confirmation = host }, TimeSpan.FromMinutes(2), cancellationToken);

    // One fixture request per 15-second claim. The existing engine contract has a longer deadline.
    public Task RemoveFixtureAsync(Guid id, string host, CancellationToken cancellationToken) =>
        PostAsync(DemoPath(id) + "/remove", new { confirmation = host }, TimeSpan.FromSeconds(10), cancellationToken);

    private async Task PostAsync(string path, object body, TimeSpan timeout, CancellationToken cancellationToken)
    {
        using var request = CreateRequest(HttpMethod.Post, path, body);
        using var response = await SendAsync(request, timeout, cancellationToken);
        response.EnsureSuccessStatusCode();
    }

    private async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request, TimeSpan timeout, CancellationToken cancellationToken)
    {
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        deadline.CancelAfter(timeout);
        return await http.SendAsync(request, deadline.Token);
    }

    private HttpRequestMessage CreateRequest(HttpMethod method, string path, object? body = null)
    {
        var payload = body is null ? null : JsonSerializer.SerializeToUtf8Bytes(body, Json);
        if (payload is { Length: > MaxBodyBytes })
            throw new InvalidDataException("The demo engine request exceeds 16 KiB.");

        var request = new HttpRequestMessage(method, path);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        if (payload is not null)
        {
            request.Content = new ByteArrayContent(payload);
            request.Content.Headers.ContentType = new MediaTypeHeaderValue("application/json");
        }

        return request;
    }

    private static async Task<EngineDemo> ReadDemoAsync(
        HttpResponseMessage response, Guid id, CancellationToken cancellationToken)
    {
        response.EnsureSuccessStatusCode();
        var demo = await response.Content.ReadFromJsonAsync<EngineResponse>(Json, cancellationToken);
        var host = demo?.Host;
        if (host is null && Uri.TryCreate(demo?.Url, UriKind.Absolute, out var legacyUrl))
            host = legacyUrl.Host;
        if (host is not null &&
            (host.Length > 253 || !host.Contains('.') || host.EndsWith('.') ||
                Uri.CheckHostName(host) != UriHostNameType.Dns))
            host = null;

        if (demo is null || demo.Id != $"managed-{id}" ||
            demo.Status is not ("queued" or "provisioning" or "ready" or "failed" or "suspending" or "suspended") ||
            (demo.Status == "ready" && host is null))
        {
            throw new InvalidDataException("The demo engine returned an invalid demo.");
        }

        return new EngineDemo(demo.Id, demo.Status, host);
    }

    private static string DemoPath(Guid id) => $"{ManagedSaas}/managed-{id}";

    private sealed record EngineResponse(string Id, string Status, string? Host, string? Url);
}

internal sealed record DemoOrder(Guid Id, string Template, string Company, string CustomerEmail, string OdooSubdomain)
{
    public int Term => 1;
    public int Seats => 1;
}

internal sealed record EngineDemo(string Id, string Status, string? Host);
