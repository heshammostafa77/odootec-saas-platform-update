using System.Net;
using System.Text.Json;
using Demos.Pilot;

internal static class NextCheck
{
    internal static async Task RunAsync(string template)
    {
        var password = Guid.NewGuid().ToString("N");
        Environment.SetEnvironmentVariable("DEMOS_PILOT_NEXT", "1");
        Environment.SetEnvironmentVariable("DemosNext__Password", password);
        Environment.SetEnvironmentVariable("DemosEngine__Template", template);
        Environment.SetEnvironmentVariable("DemosEngine__Token", Guid.NewGuid().ToString());
        Environment.SetEnvironmentVariable("DemosEngine__BaseUrl", "http://odoo-engine.demos-browser.svc.cluster.local:8080/");
        try
        {
            PilotEngine.ReadConfig();
            throw new Exception("Accepted the browser engine in Next mode.");
        }
        catch (InvalidOperationException) { }
        Environment.SetEnvironmentVariable("DemosEngine__BaseUrl", "http://odoo-engine.demos-next.svc.cluster.local:8080/");
        PilotEngine.ReadConfig();

        var builder = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]);
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0));
        await using var app = builder.Build();
        PilotOrder? order = null;
        DemoState? state = null;
        NextPortal.Map(app, (id, _) => Task.FromResult(state?.Id == id ? state : null),
            (input, _) =>
            {
                order ??= input;
                state ??= new(input.Id, "queued", 0, null);
                return Task.FromResult(order == input && input.Valid() && input.Template == template && input.Label == "odoo-test");
            });
        await app.StartAsync();

        using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false, UseCookies = false })
            { BaseAddress = new Uri(app.Urls.Single()) };
        http.DefaultRequestHeaders.Host = "demos-api:8080";
        string? cookie = null;
        async Task Post(string path, int expected, string? secret = null, string origin = "http://127.0.0.1:18480")
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, "/api/" + path);
            request.Headers.Add("Origin", origin);
            if (cookie != null) request.Headers.Add("Cookie", cookie);
            if (secret != null) request.Content = JsonContent.Create(new { email = "pilot@example.test", password = secret });
            using var response = await http.SendAsync(request);
            if ((int)response.StatusCode != expected)
                throw new InvalidOperationException($"POST {path} returned {response.StatusCode}, expected {expected}.");
            if (path == "login" && expected == 204)
            {
                var header = response.Headers.GetValues("Set-Cookie").Single();
                if (!header.StartsWith("demos_next=") || !header.Contains("httponly", StringComparison.OrdinalIgnoreCase)
                    || !header.Contains("samesite=strict", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("Incorrect Next cookie.");
                cookie = header.Split(';')[0];
            }
        }

        async Task Session(string? status)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get, "/api/session");
            if (cookie != null) request.Headers.Add("Cookie", cookie);
            using var response = await http.SendAsync(request);
            if (response.Headers.CacheControl?.NoStore != true ||
                response.StatusCode != (status is null ? HttpStatusCode.Unauthorized : HttpStatusCode.OK))
                throw new InvalidOperationException("Incorrect session authorization or caching.");
            if (status == null) return;
            var data = await response.Content.ReadFromJsonAsync<JsonElement>();
            if (data.EnumerateObject().Count() != 2 || data.GetProperty("email").GetString() != "pilot@example.test" ||
                data.GetProperty("status").GetString() != status)
                throw new InvalidOperationException($"Expected Next session state {status}.");
        }

        await Session(null);
        await Post("request", 401);
        await Post("login", 401, "invalid");
        await Post("login", 204, password);
        await Session("new");
        var stale = cookie;
        await Post("login", 204, password);
        var active = cookie;
        cookie = stale;
        await Session(null);
        await Post("logout", 401);
        cookie = active;
        await Post("request", 403, origin: "http://127.0.0.1:18380");
        http.DefaultRequestHeaders.Host = "127.0.0.1:18380";
        await Post("request", 403);
        http.DefaultRequestHeaders.Host = "127.0.0.1:18481";
        await Session("new");
        await Post("request", 204);
        await Post("request", 204);
        await Session("queued");
        state = state! with { Status = "provisioning" };
        await Session("provisioning");
        state = state with { Status = "ready", Host = OdooEngine.BrowserHost };
        await Session("unavailable");
        state = state with { Host = OdooEngine.NextHost };
        await Session("ready");
        await Post("logout", 204);
        await Session(null);
        await Post("request", 401);
        await Post("login", 204, password);
        await Session("ready");
        Console.WriteLine("PASS  Next engine isolation, session rotation, origin, order replay, ready host and logout");
    }
}
