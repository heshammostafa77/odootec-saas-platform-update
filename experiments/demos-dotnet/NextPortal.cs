using System.Security.Cryptography;
using System.Text;

namespace Demos.Pilot;

// One pilot consultant, one active session and one durable order per installation.
internal static class NextPortal
{
    private const string Email = "pilot@example.test";
    private const string Cookie = "demos_next";
    private static readonly Guid OrderId = new("22424f01-f437-4272-942a-92ad4e061dff");
    private sealed record Login(string? Email, string? Password);
    private static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));

    internal static void Map(WebApplication app, Func<Guid, CancellationToken, Task<DemoState?>> find,
        Func<PilotOrder, CancellationToken, Task<bool>> enqueue)
    {
        var password = Environment.GetEnvironmentVariable("DemosNext__Password");
        var order = new PilotOrder(OrderId, Environment.GetEnvironmentVariable("DemosEngine__Template") ?? "", "odoo-test");
        if (password is not { Length: >= 16 } || string.IsNullOrWhiteSpace(password) || !order.Valid())
            throw new InvalidOperationException("Missing Next pilot credentials or template.");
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
            if (request.Host.Value is not ("demos-api:8080" or "127.0.0.1:18481") ||
                HttpMethods.IsPost(request.Method) && request.Headers.Origin != "http://127.0.0.1:18480")
            {
                context.Response.StatusCode = 403;
                return;
            }
            await next();
        });

        app.MapPost("/api/login", (Login login, HttpResponse response) =>
        {
            if (login.Email != Email || !CryptographicOperations.FixedTimeEquals(expected, Hash(login.Password ?? "")))
                return Results.Unauthorized();
            var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            lock (gate)
            {
                session = Hash(token);
                expires = DateTimeOffset.UtcNow.AddHours(1);
            }
            response.Cookies.Append(Cookie, token, new CookieOptions
            {
                HttpOnly = true, SameSite = SameSiteMode.Strict, Path = "/", MaxAge = TimeSpan.FromHours(1)
            });
            return Results.NoContent();
        });

        app.MapPost("/api/logout", IResult (HttpContext context) =>
        {
            lock (gate)
            {
                if (!SignedIn(context.Request)) return Results.Unauthorized();
                session = null;
            }
            context.Response.Cookies.Delete(Cookie, new CookieOptions { Path = "/" });
            return Results.NoContent();
        });

        app.MapPost("/api/request", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            if (!SignedIn(request)) return Results.Unauthorized();
            return await enqueue(order, ct) ? Results.NoContent() : Results.Conflict();
        });

        app.MapGet("/api/session", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            if (!SignedIn(request)) return Results.Unauthorized();
            var status = await find(order.Id, ct) switch
            {
                null => "new",
                { Status: "queued" } => "queued",
                { Status: "provisioning" } => "provisioning",
                { Status: "ready", Host: OdooEngine.NextHost } => "ready",
                _ => "unavailable"
            };
            return Results.Ok(new { email = Email, status });
        });
    }
}
