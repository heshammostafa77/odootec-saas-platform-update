using System.Net;
using Demos.Pilot;

internal static class BrowserCheck
{
    internal static async Task RunAsync(string template)
    {
        var password = Guid.NewGuid().ToString("N");
        Environment.SetEnvironmentVariable("DemosBrowser__Password", password);
        Environment.SetEnvironmentVariable("DemosEngine__Template", template);
        var builder = WebApplication.CreateBuilder(["--hostBuilder:reloadConfigOnChange=false"]);
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(k => k.Listen(IPAddress.Loopback, 0));
        await using var app = builder.Build();
        PilotOrder? order = null;
        DemoState? state = null;
        BrowserPortal.Map(app, (id, _) => Task.FromResult(state?.Id == id ? state : null),
            (input, _) =>
            {
                order ??= input;
                state ??= new(input.Id, "queued", 0, null);
                return Task.FromResult(order == input && input.Valid() && input.Template == template && input.Label == "odoo-test");
            });
        await app.StartAsync();

        using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false })
            { BaseAddress = new Uri(app.Urls.Single()) };
        http.DefaultRequestHeaders.Host = "127.0.0.1:18380";
        async Task Post(string path, int expected, string secret = "", string origin = "http://127.0.0.1:18380")
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, path);
            request.Headers.Add("Origin", origin);
            request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
                { ["email"] = "pilot@example.test", ["password"] = secret });
            using var result = await http.SendAsync(request);
            if ((int)result.StatusCode != expected)
                throw new InvalidOperationException($"POST {path} returned {result.StatusCode}, expected {expected}.");
        }

        async Task Page(string text, bool ready = false)
        {
            var page = await http.GetStringAsync("/");
            if (!page.Contains(text) || page.Contains("http://localhost:18369/odoo") != ready)
                throw new InvalidOperationException($"Unexpected page or launch link, expected {text}.");
        }

        await Page("Sign in");
        await Post("/request", 401);
        await Post("/login", 401, "invalid");
        await Post("/login", 302, password);
        await Page("Request demo");
        await Post("/request", 403, origin: "http://localhost:18369");
        await Page("Request demo");
        await Post("/request", 302);
        await Post("/request", 302);
        await Page("Request queued");
        state = state! with { Status = "provisioning" };
        await Page("Setting up Odoo");
        state = state with { Status = "ready", Host = "odoo-test.demos-odoo.svc.cluster.local" };
        await Page("Demo unavailable");
        state = state with { Host = OdooEngine.BrowserHost };
        await Page("Open Odoo", true);
        await Post("/logout", 302);
        await Page("Sign in");
        await Post("/request", 401);
        await Post("/login", 302, password);
        await Page("Open Odoo", true);
        Console.WriteLine("PASS  Browser authentication, request replay, status, launch isolation and logout");
    }
}
