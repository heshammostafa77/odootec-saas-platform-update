using System.Net;
using System.Text.Json;
using System.Security.Cryptography;
using Microsoft.AspNetCore.Identity;
using Demos.Pilot;

internal static class ConsultantCheck
{
    private sealed class FixtureAdministratorSessions : IAdministratorSessionStore
    {
        private readonly object gate = new();
        private readonly Dictionary<string, (long Step, Guid? Session)> accounts = new();

        public Task<bool> TryStartAsync(string email, Guid session, long authenticatorStep, CancellationToken ct)
        {
            lock (gate)
            {
                if (accounts.TryGetValue(email, out var state) && state.Step >= authenticatorStep)
                    return Task.FromResult(false);
                accounts[email] = (authenticatorStep, session);
                return Task.FromResult(true);
            }
        }

        public Task<bool> IsActiveAsync(string email, Guid session, CancellationToken ct)
        {
            lock (gate)
                return Task.FromResult(accounts.TryGetValue(email, out var state) && state.Session == session);
        }

        public Task RevokeAsync(string email, Guid session, CancellationToken ct)
        {
            lock (gate)
            {
                if (accounts.TryGetValue(email, out var state) && state.Session == session)
                    accounts[email] = (state.Step, null);
            }
            return Task.CompletedTask;
        }
    }

    internal static async Task RunAsync(string template)
    {
        var previous = Environment.GetEnvironmentVariable("CONSULTANT_PUBLIC_HOST");
        try
        {
            await CheckProfile(template, null);
            await CheckProfile(template, "demos-lab.erpunity.com");
            await CheckProfile(template, "portal.demos.dev.erpunity.com");
        }
        finally { Environment.SetEnvironmentVariable("CONSULTANT_PUBLIC_HOST", previous); }
    }

    private static async Task CheckProfile(string template, string? lab)
    {
        Environment.SetEnvironmentVariable("CONSULTANT_PUBLIC_HOST", lab);
        var portalOrigin = lab == null ? "http://127.0.0.1:18580" : $"https://{lab}";
        var passwordA = Guid.NewGuid().ToString("N");
        var passwordB = Guid.NewGuid().ToString("N");
        Environment.SetEnvironmentVariable("DemosConsultant__PasswordA", passwordA);
        Environment.SetEnvironmentVariable("DemosConsultant__PasswordB", passwordB);
        Environment.SetEnvironmentVariable("DemosEngine__Template", template);
        var builder = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]);
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0));
        const string adminEmail = "pilot-admin@example.test";
        var adminPassword = Guid.NewGuid().ToString("N");
        var authenticatorKey = RandomNumberGenerator.GetBytes(20);
        if (lab == AdministratorPortal.PublicHost)
        {
            builder.Configuration["DemosAdministrator:Enabled"] = "true";
            builder.Configuration["DemosAdministrator:Email"] = adminEmail;
            builder.Configuration["DemosAdministrator:AuthenticatorKey"] = Convert.ToBase64String(authenticatorKey);
            builder.Configuration["DemosAdministrator:PasswordHash"] = new PasswordHasher<string>()
                .HashPassword(adminEmail, adminPassword);
        }
        var administrator = AdministratorPortal.Configure(builder, new FixtureAdministratorSessions());
        await using var app = builder.Build();
        var states = new Dictionary<string, DemoState>();
        ConsultantPortal.Map(app,
            (owner, id, _) => Task.FromResult(states.TryGetValue(owner, out var state) && state.Id == id ? state : null),
            (owner, order, _) =>
            {
                states.TryAdd(owner, new(order.Id, "queued", 0, null));
                return Task.FromResult(states[owner].Id == order.Id && order.Template == template && order.Label == "odoo-test");
            }, administrator);
        await app.StartAsync();
        using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, UseCookies = false })
            { BaseAddress = new Uri(app.Urls.Single()) };


        async Task<string> Send(string? cookie, string path, int status, object? body = null, string? origin = null)
        {
            var post = path is "login" or "logout" or "request" or "admin/sign-in" or "admin/sign-out";
            using var request = new HttpRequestMessage(post ? HttpMethod.Post : HttpMethod.Get, "/api/" + path);
            if (post) request.Headers.Add("Origin", origin ?? portalOrigin);
            if (cookie != null) request.Headers.Add("Cookie", cookie);
            if (body != null) request.Content = JsonContent.Create(body);
            using var response = await http.SendAsync(request);
            if ((int)response.StatusCode != status || response.Headers.CacheControl?.NoStore != true)
                throw new Exception($"Unexpected response to {path}, received {response.StatusCode} and expected {status} with no-store.");
            if ((path is "login" or "logout") && status == 204)
            {
                var header = response.Headers.GetValues("Set-Cookie").Single();
                if (!header.StartsWith("demos_consultant=") || !header.Contains("httponly", StringComparison.OrdinalIgnoreCase)
                    || !header.Contains("samesite=strict", StringComparison.OrdinalIgnoreCase)) throw new Exception("Incorrect cookie.");
                var attributes = header.ToLowerInvariant().Split(';', StringSplitOptions.TrimEntries);
                if (attributes.Contains("secure") != (lab != null) ||
                    attributes.SingleOrDefault(a => a.StartsWith("domain=")) != (lab == null ? null : $"domain={lab}"))
                    throw new Exception("Unexpected consultant cookie scope.");
                return header.Split(';')[0];
            }
            if (path is "admin/sign-in" or "admin/sign-out" && status == 204)
            {
                var header = response.Headers.GetValues("Set-Cookie").Single();
                var lower = header.ToLowerInvariant();
                if (!header.StartsWith(AdministratorPortal.Cookie + "=") || !lower.Contains("; secure") ||
                    !lower.Contains("; httponly") || !lower.Contains("; samesite=strict") ||
                    !lower.Contains("; path=/") || lower.Contains("; domain="))
                    throw new Exception("Incorrect administrator cookie scope.");
                return header.Split(';')[0];
            }
            return response.Headers.Location?.AbsoluteUri ?? await response.Content.ReadAsStringAsync();
        }

        const string emailA = "consultant-a@example.test", emailB = "consultant-b@example.test";
        var loginA = new { email = emailA, password = passwordA };
        var loginB = new { email = emailB, password = passwordB };
        http.DefaultRequestHeaders.Host = lab == null ? "demos-api-https:8080" : "demos-api:8080";
        await Send(null, "login", 403, loginA);
        http.DefaultRequestHeaders.Host = lab == null ? "demos-api:8080" : "demos-api-https:8080";
        await Send(null, "login", 401, loginA with { password = passwordB });
        await Send(null, "login", 403, loginA, "http://127.0.0.1:18480");
        await Send(null, "login", 403, loginA, lab == null ? "https://demos-lab.erpunity.com" : "http://127.0.0.1:18580");
        if (lab != null)
        {
            var otherHost = lab == "demos-lab.erpunity.com" ? "portal.demos.dev.erpunity.com" : "demos-lab.erpunity.com";
            await Send(null, "login", 403, loginA, $"https://{otherHost}");
        }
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
            var launch = lab == null ? $"http://127.0.0.1:{port}/web/login" : $"https://{slot}.{lab}/web/login";
            var detail = JsonSerializer.Serialize(new { id, status = "ready" });
            var session = JsonSerializer.Deserialize<JsonElement>(await Send(token, "session", 200));
            if (session.GetProperty("email").GetString() != email ||
                session.GetProperty("orders").GetRawText() != $"[{detail}]" ||
                await Send(token, "orders", 200) != $"[{detail}]" ||
                await Send(token, $"orders/{id}", 200) != detail ||
                await Send(token, $"orders/{id}/launch", 302) != launch)
                throw new Exception("Incorrect owner view or launch URL.");
            await Send(token, "access/" + slot, 204);
            await Send(token, "access/" + foreign, 404);
            await Send(token, $"orders/{other}", 404);
            await Send(token, $"orders/{other}/launch", 404);
        }
        if (administrator is null)
        {
            await Send(null, "admin/overview", 404);
        }
        else
        {
            await Send(null, "admin/overview", 401);
            await Send(a, "admin/overview", 401);
            await Send(b, "admin/overview", 401);
            if (AdministratorPortal.AuthenticatorCode("12345678901234567890"u8, 1) != "287082")
                throw new Exception("Incorrect RFC 6238 test vector.");
            var code = AdministratorPortal.AuthenticatorCode(authenticatorKey,
                TimeProvider.System.GetUtcNow().ToUnixTimeSeconds() / 30);
            var adminLogin = new { email = adminEmail, password = adminPassword, code };
            await Send(null, "admin/sign-in", 403, adminLogin, $"https://a.{lab}");
            await Send(null, "admin/sign-in", 401, loginA);
            await Send(null, "admin/sign-in", 401, adminLogin with { password = passwordA });
            await Send(null, "admin/sign-in", 401, new { email = adminEmail, password = adminPassword });
            var admin = await Send(null, "admin/sign-in", 204, adminLogin);
            await Send(null, "admin/sign-in", 401, adminLogin);
            var overview = JsonSerializer.Deserialize<JsonElement>(await Send(admin, "admin/overview", 200));
            if (overview.GetProperty("email").GetString() != adminEmail ||
                !overview.GetProperty("demos").EnumerateArray().Select(demo => demo.GetProperty("id").GetGuid())
                    .ToHashSet().SetEquals([idA, idB]))
                throw new Exception("Administrator overview did not contain both eligible demos.");
            await Send(admin, "access/a", 401);
            await Send(admin, "request", 401);
            await Send(a, "admin/sign-out", 401);
            await Send(admin, "admin/sign-out", 204);
            await Send(admin, "admin/overview", 401);
            for (var count = 0; count < 3; count++)
                await Send(null, "admin/sign-in", 401, loginA);
            await Send(null, "admin/sign-in", 429, adminLogin);
            Console.WriteLine("PASS  Administrator isolation, overview, MFA replay denial, logout revocation and sign-in throttling");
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
