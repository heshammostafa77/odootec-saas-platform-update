using System.Security.Cryptography;
using System.Text;

namespace Demos.Pilot;

// One consultant and one immutable order per isolated installation. Signing in
// replaces the previous session. Restarting the API preserves the order only.
internal static class BrowserPortal
{
    private const string Authority = "127.0.0.1:18380";
    private const string Cookie = "demos_browser";
    private static readonly Guid OrderId = new("76b2ed89-900f-454f-a37d-605bb7782e20");

    private static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));

    internal static void Map(WebApplication app, Func<Guid, CancellationToken, Task<DemoState?>> find,
        Func<PilotOrder, CancellationToken, Task<bool>> enqueue)
    {
        var password = Environment.GetEnvironmentVariable("DemosBrowser__Password");
        var order = new PilotOrder(OrderId, Environment.GetEnvironmentVariable("DemosEngine__Template") ?? "", "odoo-test");
        if (password is not { Length: >= 16 } || string.IsNullOrWhiteSpace(password) || !order.Valid())
            throw new InvalidOperationException("Missing pilot credentials or template.");
        var expected = Hash(password);
        var gate = new object();
        byte[]? session = null;
        DateTimeOffset expires = default;

        bool SignedIn(HttpRequest request)
        {
            lock (gate)
                return session != null && DateTimeOffset.UtcNow < expires &&
                    CryptographicOperations.FixedTimeEquals(session, Hash(request.Cookies[Cookie] ?? ""));
        }

        app.Use(async (context, next) =>
        {
            var request = context.Request;
            if (request.Path == "/healthz") { await next(); return; }
            context.Response.Headers.CacheControl = "no-store";
            context.Response.Headers.ContentSecurityPolicy =
                "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";
            context.Response.Headers["Referrer-Policy"] = "same-origin";
            if (request.Host.Value != Authority ||
                HttpMethods.IsPost(request.Method) && request.Headers.Origin != "http://" + Authority)
            {
                context.Response.StatusCode = 403;
                return;
            }
            await next();
        });

        app.MapPost("/login", async Task<IResult> (HttpContext context) =>
        {
            if (!context.Request.HasFormContentType) return Results.BadRequest();
            var form = await context.Request.ReadFormAsync(context.RequestAborted);
            if (form["email"] != "pilot@example.test" ||
                !CryptographicOperations.FixedTimeEquals(expected, Hash(form["password"].ToString())))
                return Page(Login, error: "Check your email and password.");
            var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            lock (gate)
            {
                session = Hash(token);
                expires = DateTimeOffset.UtcNow.AddHours(1);
            }
            context.Response.Cookies.Append(Cookie, token, new CookieOptions
            {
                HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/", MaxAge = TimeSpan.FromHours(1)
            });
            return Results.Redirect("/");
        });

        app.MapPost("/logout", (HttpContext context) =>
        {
            lock (gate)
                if (SignedIn(context.Request)) session = null;
            context.Response.Cookies.Delete(Cookie);
            return Results.Redirect("/");
        });

        app.MapPost("/request", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            if (!SignedIn(request)) return Results.Unauthorized();
            return await enqueue(order, ct) ? Results.Redirect("/") : Results.Conflict();
        });

        app.MapGet("/", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            if (!SignedIn(request)) return Page(Login);
            var demo = await find(order.Id, ct);
            var content = demo switch
            {
                null => """
                    <h1>Request a demo</h1>
                    <form action="/request" method="post">
                    <label>Template<select name="template"><option>Odoo 19 Community</option></select></label>
                    <p>One private workspace with a dedicated database and file storage.</p>
                    <button>Request demo</button></form>
                    """,
                { Status: "queued" } => "<h1>Request queued</h1><p>Waiting for the demo worker.</p>",
                { Status: "provisioning" } => "<h1>Setting up Odoo</h1><p>We’ll open the launch page here when your workspace is ready.</p>",
                { Status: "ready", Host: OdooEngine.BrowserHost } => """
                    <h1>Your demo is ready</h1><p>Use your separate Odoo credentials to sign in.</p>
                    <a href="http://localhost:18369/odoo" target="_blank" rel="noopener noreferrer">Open Odoo ↗</a>
                    """,
                _ => "<h1>Demo unavailable</h1><p>Ask the pilot operator to check the request.</p>"
            };
            var title = demo is null ? "New demo" : "Odoo 19 Community";
            return Page($"""
                <form class="session" action="/logout" method="post">pilot@example.test<button>Sign out</button></form>
                <small>{title}</small>{content}
                """, demo?.Status is "queued" or "provisioning");
        });
    }

    private const string Login = """
        <small>Consultant access</small><h1>Sign in to Demos</h1>
        <form action="/login" method="post">
        <label>Email<input name="email" type="email" autocomplete="username" required></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
        <button>Sign in</button></form>
        """;

    private static IResult Page(string body, bool refresh = false, string? error = null) => Results.Content($$"""
        <!doctype html><html lang="en"><head><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        {{(refresh ? "<meta http-equiv=refresh content=3>" : "")}}
        <title>OdooTec Demos</title>
        <style>
        *{box-sizing:border-box}body{background:#f3f6f7;color:#162d3a;font:16px/1.55 system-ui;margin:0}
        header,.session{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
        header{background:#142d39;color:white;padding:20px 6%;font-size:20px}
        span{color:#a5e6db;font-size:14px}main{max-width:490px;margin:10vh auto;padding:0 16px}
        article{background:white;border:1px solid #dae3e7;border-radius:20px;padding:clamp(22px,5vw,40px);box-shadow:0 15px 44px #1136450d}
        h1{font-size:30px;line-height:1.2;margin:8px 0 24px;letter-spacing:-1px}
        small{color:#006c65;text-transform:uppercase;letter-spacing:2px;font-weight:700}
        label{display:block;font-size:14px;font-weight:600;margin-bottom:20px}
        input,select,button,a{display:block;width:100%;font:inherit;font-size:16px;border:1px solid #b4c8cf;border-radius:9px;padding:12px;margin-top:6px}
        input,select{background:white;color:inherit}button,a{cursor:pointer;background:#006e67;color:white;font-weight:600;border:0;text-decoration:none;text-align:center}
        button:hover,a:hover{background:#00554f}.session,p{color:#4c6371;margin:0 0 24px}
        .session{font-size:14px;border-bottom:1px solid #dae3e7;padding-bottom:14px}
        .session button{width:auto;background:none;color:#006e67;font-size:14px;padding:0;margin:0;text-decoration:underline}
        [role=alert]{color:#922e24}
        </style></head><body><header><b>OdooTec Demos</b><span>Isolated pilot</span></header>
        <main><article>{{(error == null ? "" : $"<p role=alert>{error}</p>")}}{{body}}</article></main></body></html>
        """, "text/html; charset=utf-8", statusCode: error == null ? 200 : 401);
}
