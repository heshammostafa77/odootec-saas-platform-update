using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Serialization;

namespace Demos.Pilot;

// One active session and one durable demo per consultant in this single-replica pilot.
internal static class ConsultantPortal
{
    private const string Cookie = "demos_consultant";
    private sealed record Login(string? Email, string? Password);
    private sealed record Account(string Email, byte[] PasswordHash, PilotOrder Order, string Slot, string Host, int Port);
    private sealed record ExtensionRequest(int Days);
    private sealed record OrderView(Guid Id, string Status,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DateTime? ExpiresAt = null,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingDefault)] bool CanExtend = false,
        [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? MaxExtensionDays = null);
    private sealed record SessionOrder(OrderView Order, string Slot, int? Port);
    private static byte[] Hash(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));

    internal static void Map(WebApplication app, Func<string, Guid, CancellationToken, Task<DemoState?>> find,
        Func<string, PilotOrder, CancellationToken, Task<bool>> enqueue, AdministratorPortal? administrator = null,
        ConsultantRegistration? registration = null, DemoQueue? queue = null)
    {
        var publicHost = Environment.GetEnvironmentVariable("CONSULTANT_PUBLIC_HOST");
        if (publicHost is not (null or "demos-lab.erpunity.com" or "portal.demos.dev.erpunity.com"))
            throw new InvalidOperationException("Unsupported consultant public host.");
        var capacity = ConsultantCapacity.Enabled;
        if (capacity && (registration is null || queue is null || publicHost != AdministratorPortal.PublicHost))
            throw new InvalidOperationException("Registered capacity requires the ERPUnity registration profile.");
        var clusterNamespace = ConsultantCapacity.Namespace();
        var origin = publicHost == null ? "http://127.0.0.1:18580" : $"https://{publicHost}";
        CookieOptions SessionCookie() => new()
        {
            Domain = publicHost, Secure = publicHost != null, HttpOnly = true,
            SameSite = SameSiteMode.Strict, Path = "/"
        };

        var template = Environment.GetEnvironmentVariable("DemosEngine__Template") ?? "";
        Account Create(string slot, Guid id, string host, int port)
        {
            var password = Environment.GetEnvironmentVariable("DemosConsultant__Password" + slot.ToUpperInvariant());
            var order = new PilotOrder(id, template, "odoo-test");
            if (password is not { Length: >= 16 } || string.IsNullOrWhiteSpace(password) || !order.Valid())
                throw new InvalidOperationException("Missing consultant credentials or template.");
            return new($"consultant-{slot}@example.test", Hash(password), order, slot, host, port);
        }

        Account[] accounts = [
            Create("a", OdooEngine.ConsultantAId, $"odoo-a.{clusterNamespace}.svc.cluster.local", 18569),
            Create("b", OdooEngine.ConsultantBId, $"odoo-b.{clusterNamespace}.svc.cluster.local", 18570)
        ];
        if (CryptographicOperations.FixedTimeEquals(accounts[0].PasswordHash, accounts[1].PasswordHash))
            throw new InvalidOperationException("Consultants require separate passwords.");

        var sessions = new Dictionary<Account, (byte[] Hash, DateTimeOffset Expires)>();
        var lifetime = TimeSpan.FromHours(1);
        Account? Authenticate(HttpRequest request, bool logout = false)
        {
            var hash = Hash(request.Cookies[Cookie] ?? "");
            lock (sessions)
            {
                foreach (var account in accounts)
                {
                    if (!sessions.TryGetValue(account, out var session) || session.Expires <= DateTimeOffset.UtcNow ||
                        !CryptographicOperations.FixedTimeEquals(session.Hash, hash)) continue;
                    if (logout) sessions.Remove(account);
                    return account;
                }
                return null;
            }
        }

        async Task<OrderView?> Owned(Account account, Guid id, CancellationToken ct)
        {
            if (id != account.Order.Id || await find(account.Email, id, ct) is not { } state || state.Id != id)
                return null;
            return View(state, account.Host);
        }

        static OrderView View(DemoState state, string expectedHost) => new(state.Id, state.Status switch
        {
            "queued" or "provisioning" => state.Status,
            "failed" when state.Host is null => "failed",
            "ready" or "suspending" or "suspended" or "resuming" or "removing" or "deleted" or "failed"
                when state.Host == expectedHost => state.Status,
            _ => "unavailable"
        });

        async Task<SessionOrder[]> RegisteredOrders(string email, CancellationToken ct)
        {
            if (!capacity) return [];
            return (await queue!.ListRegisteredAsync(email, ct)).Select(demo =>
            {
                var slot = ConsultantCapacity.RegisteredSlot(demo.State.Id)!;
                return new SessionOrder(View(demo.State, slot.Host(clusterNamespace)) with
                {
                    ExpiresAt = demo.ExpiresAt, CanExtend = demo.CanExtend,
                    MaxExtensionDays = demo.CanExtend ? demo.MaxExtensionDays : null
                }, slot.Name, null);
            }).ToArray();
        }

        app.Use(async (context, next) =>
        {
            var request = context.Request;
            if (request.Path == "/healthz") { await next(); return; }
            context.Response.Headers.CacheControl = "no-store";
            var validHost = publicHost == null
                ? request.Host.Value is "demos-api:8080" or "127.0.0.1:18581"
                : request.Host.Value == "demos-api-https:8080";
            if (!validHost ||
                HttpMethods.IsPost(request.Method) && request.Headers.Origin != origin)
            {
                context.Response.StatusCode = 403;
                return;
            }
            await next();
        });

        if (administrator is not null || registration is not null)
            app.UseRateLimiter();
        if (administrator is not null)
        {
            app.UseAuthentication();
            app.UseAuthorization();
            administrator.Map(app, async ct =>
            {
                var demos = new List<AdministratorDemo>();
                foreach (var account in accounts)
                {
                    if (await Owned(account, account.Order.Id, ct) is { } demo)
                        demos.Add(new(demo.Id, account.Email, demo.Status,
                            Address: publicHost is null ? null : $"{account.Slot}.{publicHost}"));
                }
                if (capacity)
                {
                    foreach (var demo in await queue!.ListRegisteredAsync(null, ct))
                    {
                        var slot = ConsultantCapacity.RegisteredSlot(demo.State.Id)!;
                        var view = View(demo.State, slot.Host(clusterNamespace));
                        var action = demo.ExpiresAt is DateTime deadline && deadline <= DateTime.UtcNow ? null : view.Status switch
                        {
                            "ready" => "suspend",
                            "suspended" => "resume",
                            "failed" => demo.LifecycleAction,
                            _ => null
                        };
                        demos.Add(new(view.Id, demo.Owner, view.Status, action, demo.RestartUntil, demo.ExpiresAt, InExpiryPool: true, Address: $"{slot.Name}.{publicHost}"));
                    }
                }
                return demos.ToArray();
            }, registration?.Accounts, capacity ? queue : null, registration?.Domain);
        }
        if (app.Configuration.GetValue("DemosRegistration:PublicSignup", true))
            registration?.Map(app, capacity ? queue : null);

        Task<string?> Registered(HttpRequest request, CancellationToken ct) =>
            registration is not null && request.Cookies[Cookie] is { Length: 64 } token
                ? registration.Accounts.GetSessionAsync(Hash(token), ct) : Task.FromResult<string?>(null);

        var signIn = app.MapPost("/api/login", async Task<IResult> (Login login, HttpResponse response, CancellationToken ct) =>
        {
            var account = accounts.SingleOrDefault(a => a.Email == login.Email);
            string token;
            if (account is not null)
            {
                if (!CryptographicOperations.FixedTimeEquals(account.PasswordHash, Hash(login.Password ?? "")))
                    return Results.Unauthorized();
                token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
                lock (sessions) sessions[account] = (Hash(token), DateTimeOffset.UtcNow + lifetime);
            }
            else
            {
                if (registration is null) return Results.Unauthorized();
                var result = await registration.SignInAsync(login.Email, login.Password, ct);
                if (result.Session is not { } session)
                    return result.Status is { } status
                        ? Results.Json(new { status }, statusCode: StatusCodes.Status403Forbidden) : Results.Unauthorized();
                token = session;
            }
            var options = SessionCookie();
            options.MaxAge = lifetime;
            response.Cookies.Append(Cookie, token, options);
            return Results.NoContent();
        });
        if (registration is not null) signIn.RequireRateLimiting(ConsultantRegistration.SignInLimit);

        app.MapPost("/api/logout", async Task<IResult> (HttpContext context, CancellationToken ct) =>
        {
            if (Authenticate(context.Request, logout: true) == null &&
                (registration is null || context.Request.Cookies[Cookie] is not { Length: 64 } token ||
                    !await registration.Accounts.EndSessionAsync(Hash(token), ct))) return Results.Unauthorized();
            context.Response.Cookies.Delete(Cookie, SessionCookie());
            return Results.NoContent();
        });

        app.MapPost("/api/request", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            if (Authenticate(request) is { } account)
                return await enqueue(account.Email, account.Order, ct) ? Results.NoContent() : Results.Conflict();
            if (await Registered(request, ct) is not { } email) return Results.Unauthorized();
            if (!capacity) return Results.Conflict(new { error = "New demo provisioning is unavailable." });
            Guid? requestId = null;
            if (request.Headers.TryGetValue("Idempotency-Key", out var key))
            {
                if (key.Count != 1 || !Guid.TryParseExact(key.ToString(), "D", out var parsed) || parsed == Guid.Empty)
                    return Results.BadRequest();
                requestId = parsed;
            }
            return await queue!.EnqueueRegisteredAsync(email, template, ct, requestId)
                ? Results.NoContent() : Results.Conflict(new {
                    error = await queue.CanRequestPoolAsync(email, ct) ? "All demo slots are in use or the pool is paused." :
                        "Your demo limit has been reached."
                });
        });

        async Task<(string? Email, SessionOrder[] Orders, bool CanRequest, bool Registered)> Session(
            HttpRequest request, CancellationToken ct)
        {
            if (Authenticate(request) is { } account)
            {
                var order = await Owned(account, account.Order.Id, ct);
                return (account.Email, order is null ? [] : [new(order, account.Slot, account.Port)], true, false);
            }
            if (await Registered(request, ct) is not { } email) return (null, [], false, false);
            return (email, await RegisteredOrders(email, ct), capacity && await queue!.CanRequestPoolAsync(email, ct), true);
        }

        app.MapGet("/api/session", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            var session = await Session(request, ct);
            if (session.Email is null) return Results.Unauthorized();
            var orders = session.Orders.Select(entry => entry.Order).ToArray();
            return Results.Ok(new { email = session.Email, status = orders.FirstOrDefault()?.Status ?? "new",
                orders, canRequest = session.CanRequest, multipleOrders = session.Registered });
        });

        app.MapGet("/api/orders", async Task<IResult> (HttpRequest request, CancellationToken ct) =>
        {
            var session = await Session(request, ct);
            return session.Email is null ? Results.Unauthorized() : Results.Ok(session.Orders.Select(entry => entry.Order));
        });

        const string detail = "/api/orders/{id:guid}";
        app.MapGet(detail, async Task<IResult> (Guid id, HttpRequest request, CancellationToken ct) =>
        {
            var session = await Session(request, ct);
            if (session.Email is null) return Results.Unauthorized();
            var match = session.Orders.FirstOrDefault(entry => entry.Order.Id == id);
            return match is null ? Results.NotFound() : Results.Ok(match.Order);
        });
        if (capacity)
        {
            app.MapPost(detail + "/extend", async Task<IResult> (
                Guid id, ExtensionRequest request, HttpRequest http, CancellationToken ct) =>
            {
                if (await Registered(http, ct) is not { } owner) return Results.Unauthorized();
                if (!(await RegisteredOrders(owner, ct)).Any(entry => entry.Order.Id == id)) return Results.NotFound();
                if (request.Days is < 1 or > 30) return Results.BadRequest();
                return await queue!.ExtendRegisteredExpiryAsync(owner, id, request.Days, ct) is { } expiresAt
                    ? Results.Ok(new { expiresAt })
                    : Results.Conflict(new { error = "This demo has no extension available." });
            });
        }
        app.MapGet(detail + "/launch", async Task<IResult> (Guid id, HttpRequest request, CancellationToken ct) =>
        {
            var session = await Session(request, ct);
            if (session.Email is null) return Results.Unauthorized();
            var match = session.Orders.FirstOrDefault(entry => entry.Order.Id == id);
            if (match is null) return Results.NotFound();
            if (match.Order.Status != "ready") return Results.Conflict();
            return Results.Redirect(publicHost == null
                ? $"http://127.0.0.1:{match.Port}/web/login"
                : $"https://{match.Slot}.{publicHost}/web/login");
        });
        app.MapGet("/api/access/{slot}", async Task<IResult> (string slot, HttpRequest request, CancellationToken ct) =>
        {
            var session = await Session(request, ct);
            if (session.Email is null) return Results.Unauthorized();
            return session.Orders.Any(entry => entry.Slot == slot && entry.Order.Status == "ready")
                ? Results.NoContent() : Results.NotFound();
        });
    }
}
