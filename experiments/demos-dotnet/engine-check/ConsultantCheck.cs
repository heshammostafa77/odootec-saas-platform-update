using System.Net;
using System.Text.Json;
using Demos.Pilot;

internal static class ConsultantCheck
{
    internal static async Task RunAsync(string template)
    {
        var passwordA = Guid.NewGuid().ToString("N");
        var passwordB = Guid.NewGuid().ToString("N");
        Environment.SetEnvironmentVariable("DemosConsultant__PasswordA", passwordA);
        Environment.SetEnvironmentVariable("DemosConsultant__PasswordB", passwordB);
        Environment.SetEnvironmentVariable("DemosEngine__Template", template);
        var builder = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]);
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0));
        await using var app = builder.Build();
        var states = new Dictionary<string, DemoState>();
        ConsultantPortal.Map(app,
            (owner, id, _) => Task.FromResult(states.TryGetValue(owner, out var state) && state.Id == id ? state : null),
            (owner, order, _) =>
            {
                states.TryAdd(owner, new(order.Id, "queued", 0, null));
                return Task.FromResult(states[owner].Id == order.Id && order.Template == template && order.Label == "odoo-test");
            });
        await app.StartAsync();
        using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, UseCookies = false })
            { BaseAddress = new Uri(app.Urls.Single()) };
        http.DefaultRequestHeaders.Host = "demos-api:8080";

        async Task<string> Send(string? cookie, string path, int status, object? body = null, string origin = "http://127.0.0.1:18580")
        {
            var post = path is "login" or "logout" or "request";
            using var request = new HttpRequestMessage(post ? HttpMethod.Post : HttpMethod.Get, "/api/" + path);
            if (post) request.Headers.Add("Origin", origin);
            if (cookie != null) request.Headers.Add("Cookie", cookie);
            if (body != null) request.Content = JsonContent.Create(body);
            using var response = await http.SendAsync(request);
            if ((int)response.StatusCode != status || response.Headers.CacheControl?.NoStore != true)
                throw new Exception($"Unexpected response to {path}, received {response.StatusCode} and expected {status} with no-store.");
            if (path == "login" && status == 204)
            {
                var header = response.Headers.GetValues("Set-Cookie").Single();
                if (!header.StartsWith("demos_consultant=") || !header.Contains("httponly", StringComparison.OrdinalIgnoreCase)
                    || !header.Contains("samesite=strict", StringComparison.OrdinalIgnoreCase)) throw new Exception("Incorrect cookie.");
                return header.Split(';')[0];
            }
            return response.Headers.Location?.AbsoluteUri ?? await response.Content.ReadAsStringAsync();
        }

        const string emailA = "consultant-a@example.test", emailB = "consultant-b@example.test";
        var loginA = new { email = emailA, password = passwordA };
        var loginB = new { email = emailB, password = passwordB };
        await Send(null, "login", 401, loginA with { password = passwordB });
        await Send(null, "login", 403, loginA, "http://127.0.0.1:18480");
        await Send(null, "request", 401);
        await Send(null, "access/a", 401);
        var a = await Send(null, "login", 204, loginA);
        var b = await Send(null, "login", 204, loginB);
        var idA = OdooEngine.ConsultantAId;
        var idB = OdooEngine.ConsultantBId;
        await Send(a, "request", 204, new { email = emailB, id = idB });
        await Send(a, "request", 204);
        if (states[emailA].Id != idA || await Send(b, "orders", 200) != "[]") throw new Exception("Owner mismatch.");
        await Send(a, $"orders/{idA}/launch", 409);
        await Send(a, "access/a", 404);
        await Send(b, "request", 204);
        states[emailA] = new(idA, "ready", 1, OdooEngine.ConsultantBHost);
        await Send(a, $"orders/{idA}/launch", 409);
        await Send(a, "access/a", 404);
        states[emailA] = new(idA, "ready", 1, OdooEngine.ConsultantAHost);
        states[emailB] = new(idB, "ready", 1, OdooEngine.ConsultantBHost);
        foreach (var (token, email, id, other, slot, foreign, port) in new[] {
            (a, emailA, idA, idB, "a", "b", 18569), (b, emailB, idB, idA, "b", "a", 18570) })
        {
            var detail = JsonSerializer.Serialize(new { id, status = "ready" });
            var session = JsonSerializer.Deserialize<JsonElement>(await Send(token, "session", 200));
            if (session.GetProperty("email").GetString() != email ||
                session.GetProperty("orders").GetRawText() != $"[{detail}]" ||
                await Send(token, "orders", 200) != $"[{detail}]" ||
                await Send(token, $"orders/{id}", 200) != detail ||
                await Send(token, $"orders/{id}/launch", 302) != $"http://127.0.0.1:{port}/web/login")
                throw new Exception("Incorrect owner view or launch URL.");
            await Send(token, "access/" + slot, 204);
            await Send(token, "access/" + foreign, 404);
            await Send(token, $"orders/{other}", 404);
            await Send(token, $"orders/{other}/launch", 404);
        }
        var freshA = await Send(null, "login", 204, loginA);
        await Send(a, "access/a", 401);
        await Send(freshA, "access/a", 204);
        await Send(freshA, "logout", 204);
        await Send(freshA, "access/a", 401);
        await Send(b, "access/b", 204);
        Console.WriteLine("PASS  Independent consultant sessions, owner-scoped orders, launch and gateway access");
    }
}
