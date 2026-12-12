using System.Collections.Concurrent;
using System.Net;
using System.Security.Cryptography;
using System.Text.Json;
using Demos.Pilot;
using Microsoft.AspNetCore.Identity;
using Npgsql;

internal static class ConsultantRegistrationCheck
{
    internal static async Task RunAsync(NpgsqlDataSource database, CancellationToken ct)
    {
        var builder = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]);
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(options => options.Listen(IPAddress.Loopback, 0));
        var host = AdministratorPortal.PublicHost;
        Environment.SetEnvironmentVariable("CONSULTANT_PUBLIC_HOST", host);
        Environment.SetEnvironmentVariable("DemosConsultant__PasswordA", Guid.NewGuid().ToString("N"));
        Environment.SetEnvironmentVariable("DemosConsultant__PasswordB", Guid.NewGuid().ToString("N"));
        Environment.SetEnvironmentVariable("DemosEngine__Template", $"demo:pilot@{new string('b', 40)}");
        var adminEmail = $"admin-{Guid.NewGuid():N}@example.test";
        var password = Guid.NewGuid().ToString("N");
        var adminKey = RandomNumberGenerator.GetBytes(20);
        builder.Configuration["DemosAdministrator:Enabled"] = "true";
        builder.Configuration["DemosAdministrator:Email"] = adminEmail;
        builder.Configuration["DemosAdministrator:PasswordHash"] = new PasswordHasher<string>().HashPassword(adminEmail, password);
        builder.Configuration["DemosAdministrator:AuthenticatorKey"] = Convert.ToBase64String(adminKey);
        var admin = AdministratorPortal.Configure(builder, new AdministratorSessionStore(database));
        ConsultantRegistration.AddRateLimits(builder);
        var store = new ConsultantAccounts(database);
        var mailbox = new ConcurrentDictionary<string, string>();
        var registration = new ConsultantRegistration(store, "example.test", (email, token, _) =>
        {
            if (!mailbox.TryAdd(email, token)) throw new Exception("Unexpected duplicate verification mail.");
            return Task.CompletedTask;
        });

        await using var app = builder.Build();
        ConsultantPortal.Map(app, (_, _, _) => Task.FromResult<DemoState?>(null),
            (_, _, _) => throw new InvalidOperationException("Registration must preserve the fixed Odoo slots."), admin, registration);
        await app.StartAsync(ct);
        using var client = new HttpClient(new SocketsHttpHandler { UseProxy = false, UseCookies = false, AllowAutoRedirect = false })
            { BaseAddress = new Uri(app.Urls.Single()) };
        client.DefaultRequestHeaders.Host = "demos-api-https:8080";

        async Task<string> Send(string path, int expected, object? payload = null, string? cookie = null, string? origin = null)
        {
            using var request = new HttpRequestMessage(payload is null ? HttpMethod.Get : HttpMethod.Post, "/api/" + path);
            if (payload is not null)
            {
                request.Headers.Add("Origin", origin ?? $"https://{host}");
                request.Content = JsonContent.Create(payload);
            }
            if (cookie is not null) request.Headers.Add("Cookie", cookie);
            using var response = await client.SendAsync(request, ct);
            if ((int)response.StatusCode != expected || response.Headers.CacheControl?.NoStore != true)
                throw new Exception($"{path} returned {(int)response.StatusCode}, expected {expected} with no-store.");
            return response.Headers.TryGetValues("Set-Cookie", out var headers)
                ? headers.Single().Split(';')[0] : await response.Content.ReadAsStringAsync(ct);
        }

        var email = $"new-{Guid.NewGuid():N}@example.test";
        var secondEmail = $"declined-{Guid.NewGuid():N}@example.test";
        var application = new { email, fullName = "Lab Consultant", password };
        var decision = new { decision = "approve" };
        var login = new { email, password };
        await Send("registration", 200);
        await Send("registration", 403, application, origin: "https://untrusted.example.test");
        await Send("registration", 422, application with { email = "outside@not-permitted.test" });
        await Send("registration", 422, application with { email = "consultant-a@example.test" });
        await Send("registration", 202, application);
        await Send("registration", 202, application);
        await Send("login", 403, login);
        var requestId = (await store.FindAsync(email, ct))!.Application.Id;
        var reviewPath = $"admin/consultants/{requestId:D}/decision";
        await Send(reviewPath, 401, decision);
        var otp = AdministratorPortal.AuthenticatorCode(adminKey, TimeProvider.System.GetUtcNow().ToUnixTimeSeconds() / 30);
        var adminCookie = await Send("admin/sign-in", 204, new { email = adminEmail, password, code = otp });
        await Send(reviewPath, 409, decision, adminCookie);
        await Send("registration/verify", 401, new { code = mailbox[email], password = "An incorrect test password" });
        await Send("registration/verify", 200, new { code = mailbox[email], password });
        await Send("registration/verify", 410, new { code = mailbox[email], password });
        await Send("login", 403, login);
        var pending = JsonSerializer.Deserialize<JsonElement>(await Send("admin/consultants", 200, cookie: adminCookie));
        if (!pending.GetProperty("consultants").EnumerateArray().Any(row =>
            row.GetProperty("id").GetGuid() == requestId && row.GetProperty("status").GetString() == "pending"))
            throw new Exception("The verified applicant was not visible to the administrator.");

        var concurrent = await Task.WhenAll(Enumerable.Range(0, 2).Select(_ =>
            store.ReviewAsync(requestId, "active", adminEmail, ct)));
        if (concurrent.Count(result => result) != 1) throw new Exception("Concurrent reviews were accepted.");
        await Send(reviewPath, 409, decision, adminCookie);
        var cookie = await Send("login", 204, login);
        await Send("session", 200, cookie: cookie);
        await Send("request", 409, new { }, cookie);
        await Send("admin/consultants", 401, cookie: cookie);
        await Send($"orders/{OdooEngine.ConsultantAId:D}", 404, cookie: cookie);
        await Send("access/a", 404, cookie: cookie);
        await Send("logout", 204, new { }, cookie);
        await Send("session", 401, cookie: cookie);

        await Send("registration", 202, application with { email = secondEmail });
        await Send("registration/verify", 200, new { code = mailbox[secondEmail], password });
        var second = (await store.FindAsync(secondEmail, ct))!.Application.Id;
        await Send($"admin/consultants/{second:D}/decision", 204, new { decision = "decline" }, adminCookie);
        await Send("login", 403, login with { email = secondEmail });

        Console.WriteLine("PASS  Consultant registration, mail confirmation, approval, decline, sign-in and isolation");
    }
}
