using System.Buffers.Binary;
using System.Globalization;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;

namespace Demos.Pilot;

internal sealed record AdministratorDemo(Guid Id, string Consultant, string Status, string? LifecycleAction = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition =
        System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] DateTime? RestartUntil = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition =
        System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull)] DateTime? ExpiresAt = null,
    [property: System.Text.Json.Serialization.JsonIgnore(Condition =
        System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingDefault)] bool InExpiryPool = false,
    string? Address = null);

internal sealed class AdministratorPortal(string email, string passwordHash, byte[] authenticatorKey,
    IAdministratorSessionStore sessions)
{
    private sealed record DeleteConfirmation(Guid Confirmation);
    internal const string PublicHost = "portal.demos.dev.erpunity.com";
    internal const string Cookie = "__Host-demos_admin";
    private const string Scheme = "DemosAdministrator";
    private const string Role = "Administrator";
    private const string LoginPolicy = "demos-admin-sign-in";
    private readonly PasswordHasher<string> passwordHasher = new();
    private readonly string accountKey = email.ToLowerInvariant();

    private sealed record Login(string? Email, string? Password, string? Code);
    private sealed record Review(string? Decision);

    internal static AdministratorPortal? Configure(WebApplicationBuilder builder, IAdministratorSessionStore? sessions)
    {
        var section = builder.Configuration.GetSection("DemosAdministrator");
        if (!section.GetValue<bool>("Enabled")) return null;

        if (sessions is null || Environment.GetEnvironmentVariable("CONSULTANT_PUBLIC_HOST") != PublicHost)
            throw new InvalidOperationException("Administrator access requires the dedicated ERPUnity HTTPS profile.");
        var email = section["Email"];
        var hash = section["PasswordHash"];
        if (email is null || email.Length > 254 || !System.Net.Mail.MailAddress.TryCreate(email, out var address) ||
            address.Address != email ||
            email.Equals("consultant-a@example.test", StringComparison.OrdinalIgnoreCase) ||
            email.Equals("consultant-b@example.test", StringComparison.OrdinalIgnoreCase) ||
            hash is null || hash.Length > 256 || !IsIdentityHash(hash))
            throw new InvalidOperationException("Configure a distinct administrator email and an ASP.NET Core Identity password hash.");

        Span<byte> decodedKey = stackalloc byte[64];
        if (section["AuthenticatorKey"] is not { Length: <= 88 } encodedKey ||
            !Convert.TryFromBase64String(encodedKey, decodedKey, out var keyLength) || keyLength < 20)
            throw new InvalidOperationException("Configure a separate administrator authenticator key.");
        var portal = new AdministratorPortal(email, hash, decodedKey[..keyLength].ToArray(), sessions);
        builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
        builder.Services.AddAuthentication().AddCookie(Scheme, options =>
        {
            options.Cookie.Name = Cookie;
            options.Cookie.Path = "/";
            options.Cookie.HttpOnly = true;
            options.Cookie.SecurePolicy = CookieSecurePolicy.Always;
            options.Cookie.SameSite = SameSiteMode.Strict;
            options.ExpireTimeSpan = TimeSpan.FromMinutes(20);
            options.SlidingExpiration = false;
            options.Events.OnRedirectToLogin = context =>
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return Task.CompletedTask;
            };
            options.Events.OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return Task.CompletedTask;
            };
            options.Events.OnValidatePrincipal = async context =>
            {
                if (!Guid.TryParseExact(context.Principal?.FindFirstValue(ClaimTypes.Sid), "N", out var session) ||
                    !await sessions.IsActiveAsync(portal.accountKey, session, context.HttpContext.RequestAborted))
                    context.RejectPrincipal();
            };
        });
        builder.Services.AddAuthorizationBuilder().AddPolicy(Role, policy =>
            policy.AddAuthenticationSchemes(Scheme).RequireAuthenticatedUser().RequireRole(Role));
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy(LoginPolicy, _ => RateLimitPartition.GetFixedWindowLimiter(0, _ =>
                new FixedWindowRateLimiterOptions
                {
                    PermitLimit = 8,
                    Window = TimeSpan.FromMinutes(1)
                }));
        });
        return portal;
    }

    private static bool IsIdentityHash(string hash)
    {
        Span<byte> decoded = stackalloc byte[192];
        return Convert.TryFromBase64String(hash, decoded, out var length) && length >= 61 && decoded[0] == 1;
    }

    // RFC 6238 with the common authenticator defaults of six digits and 30-second steps.
    internal static string AuthenticatorCode(ReadOnlySpan<byte> key, long step)
    {
        Span<byte> counter = stackalloc byte[sizeof(long)];
        BinaryPrimitives.WriteInt64BigEndian(counter, step);
        Span<byte> hash = stackalloc byte[20];
        HMACSHA1.HashData(key, counter, hash);
        var offset = hash[^1] & 0xf;
        var truncated = BinaryPrimitives.ReadInt32BigEndian(hash[offset..]) & int.MaxValue;
        return (truncated % 1_000_000).ToString("D6", CultureInfo.InvariantCulture);
    }

    private long? MatchAuthenticatorStep(string code)
    {
        var now = TimeProvider.System.GetUtcNow().ToUnixTimeSeconds() / 30;
        var entered = Encoding.ASCII.GetBytes(code);
        for (var step = now + 1; step >= now - 1; step--)
        {
            if (CryptographicOperations.FixedTimeEquals(
                entered, Encoding.ASCII.GetBytes(AuthenticatorCode(authenticatorKey, step)))) return step;
        }
        return null;
    }

    internal void Map(WebApplication app, Func<CancellationToken, Task<AdministratorDemo[]>> listDemos,
        ConsultantAccounts? consultants = null, DemoQueue? queue = null)
    {
        var endpoints = app.MapGroup("/api/admin");
        endpoints.MapPost("/sign-in", async Task<IResult> (Login login, HttpContext context) =>
        {
            if (login.Password is not { Length: > 0 and <= 256 } ||
                passwordHasher.VerifyHashedPassword(email, passwordHash, login.Password) == PasswordVerificationResult.Failed ||
                !string.Equals(login.Email, email, StringComparison.OrdinalIgnoreCase) ||
                login.Code is not { Length: 6 } code || !code.All(char.IsAsciiDigit))
                return Results.Unauthorized();

            var session = Guid.NewGuid();
            if (MatchAuthenticatorStep(code) is not { } step ||
                !await sessions.TryStartAsync(accountKey, session, step, context.RequestAborted))
                return Results.Unauthorized();
            var identity = new ClaimsIdentity(
                [new(ClaimTypes.Email, email), new(ClaimTypes.Role, Role), new(ClaimTypes.Sid, session.ToString("N"))], Scheme);
            await context.SignInAsync(Scheme, new ClaimsPrincipal(identity));
            return Results.NoContent();
        }).RequireRateLimiting(LoginPolicy);

        var authorized = endpoints.MapGroup("").RequireAuthorization(Role);
        var gateway = app.Services.GetService<AdminOdooGateway>();
        var odooLoginEnabled = queue is not null && gateway?.Enabled == true;
        authorized.MapGet("/overview", async (CancellationToken ct) =>
        {
            var demos = await ReadDemos(ct);
            var counts = queue is null ? null : await queue.ReadAdministratorCountsAsync(ct);
            var recent = queue is null ? null : (await queue.ReadActivityAsync(null, 6, ct)).Events;
            return new { email, demos, counts, recent, poolCapacity = queue is null ? 0 : ConsultantCapacity.Registered.Length,
                registrationEnabled = consultants is not null };
        });
        authorized.MapGet("/demos", async (CancellationToken ct) =>
            new { email, demos = await ReadDemos(ct), odooLoginEnabled, registrationEnabled = consultants is not null });
        authorized.MapGet("/activity", async Task<IResult> (long? before, CancellationToken ct) =>
        {
            if (queue is null) return Results.NotFound();
            if (before <= 0) return Results.BadRequest();
            var (events, next) = await queue.ReadActivityAsync(before, 25, ct);
            return Results.Ok(new { email, events, before = next, registrationEnabled = consultants is not null });
        });

        async Task<object> ReadDemos(CancellationToken ct)
        {
            var demos = await listDemos(ct);
            if (queue is null) return demos;
            var info = await queue.ReadDemoInfoAsync(demos.Select(demo => demo.Id).ToArray(), ct);
            return demos.Select(demo => new
            {
                demo.Id, demo.Consultant, demo.Status, demo.LifecycleAction, demo.RestartUntil, demo.ExpiresAt,
                demo.InExpiryPool, demo.Address, info = info.GetValueOrDefault(demo.Id)
            }).ToArray();
        }
        if (queue is not null)
        {
            authorized.MapGet("/demos/{id:guid}/diagnostics", async Task<IResult> (Guid id, CancellationToken ct) =>
                await queue.ReadDemoDiagnosticsAsync(id, ct) is { } details ? Results.Ok(details) : Results.NotFound());
            authorized.MapPost("/demos/{id:guid}/retry", async Task<IResult> (Guid id, CancellationToken ct) =>
                await queue.RetryDemoAsync(id, email, ct) ? Results.Accepted() : Results.Conflict());
            authorized.MapPost("/demos/{id:guid}/delete", async Task<IResult> (
                Guid id, DeleteConfirmation confirmation, CancellationToken ct) =>
            {
                if (confirmation.Confirmation != id) return Results.BadRequest();
                return await queue.DeleteDemoAsync(id, email, ct) ? Results.Accepted() : Results.Conflict();
            });
            if (odooLoginEnabled)
            {
                authorized.MapPost("/demos/{id:guid}/login", async Task<IResult> (Guid id, HttpContext context, CancellationToken ct) =>
                {
                    if (ConsultantCapacity.RegisteredSlot(id) is not { } slot) return Results.NotFound();
                    if (!Guid.TryParseExact(context.User.FindFirstValue(ClaimTypes.Sid), "N", out var session))
                        return Results.Unauthorized();
                    var grant = await queue.IssueOdooGrantAsync(id, accountKey, session, email, ct);
                    if (grant is null) return Results.Conflict();
                    context.Response.Cookies.Append(AdminOdooGateway.Cookie, grant, new CookieOptions
                    {
                        Secure = true, HttpOnly = true, Domain = PublicHost, Path = "/",
                        SameSite = SameSiteMode.Strict, MaxAge = TimeSpan.FromMinutes(10)
                    });
                    return Results.Ok(new { location = $"https://{slot.Name}.{PublicHost}/_erp-admin/launch" });
                });

                // These routes are callable by the internal gateway only. The Next relay never forwards them.
                app.MapPost("/api/admin-odoo/{slot}/bootstrap", async Task<IResult> (
                    string slot, HttpRequest request, CancellationToken ct) =>
                {
                    if (request.Cookies[AdminOdooGateway.Cookie] is not { } grant) return Results.Unauthorized();
                    var id = await queue.ReadOdooGrantAsync(grant, slot, redeem: true, ct);
                    if (id is null) return Results.NotFound();
                    var credential = await gateway!.ReadCredentialsAsync(id.Value, ct);
                    return credential is null ? Results.StatusCode(503) : Results.Ok(credential);
                });
                app.MapGet("/api/admin-odoo/{slot}/access", async Task<IResult> (string slot, HttpRequest request, CancellationToken ct) =>
                {
                    if (request.Cookies[AdminOdooGateway.Cookie] is not { } grant) return Results.Unauthorized();
                    return await queue.ReadOdooGrantAsync(grant, slot, redeem: false, ct) is not null
                        ? Results.NoContent() : Results.NotFound();
                });
            }
            authorized.MapPost("/demos/{id:guid}/extend", async Task<IResult> (
                Guid id, AdminExtension request, CancellationToken ct) =>
            {
                if (ConsultantCapacity.RegisteredSlot(id) is null) return Results.NotFound();
                if (request.RequestId == Guid.Empty || request.Days is < 1 or > 30) return Results.BadRequest();
                return await queue.RestartExpiredDemoAsync(id, request, ct, email) is { } operation
                    ? Results.Accepted(value: operation) : Results.Conflict();
            });
            authorized.MapPost("/demos/{id:guid}/extend-running", async Task<IResult> (
                Guid id, AdminExtension request, CancellationToken ct) =>
            {
                if (ConsultantCapacity.RegisteredSlot(id) is null) return Results.NotFound();
                if (request.RequestId == Guid.Empty || request.Days is < 1 or > 30) return Results.BadRequest();
                return await queue.ExtendRunningAsync(id, request, email, ct) ? Results.NoContent() : Results.Conflict();
            });
            authorized.MapPost("/demos/{id:guid}/lifecycle", async Task<IResult> (
                Guid id, LifecycleRequest request, CancellationToken ct) =>
            {
                if (ConsultantCapacity.RegisteredSlot(id) is null) return Results.NotFound();
                if (request.RequestId == Guid.Empty || request.Action is not ("suspend" or "resume"))
                    return Results.BadRequest();
                var (found, operation) = await queue.EnqueueLifecycleAsync(id, request, ct, email);
                if (!found) return Results.NotFound();
                return operation is null ? Results.Conflict() : Results.Accepted(value: operation);
            });
        }
        if (consultants is not null)
        {
            authorized.MapGet("/consultants", async (CancellationToken ct) =>
                new { email, consultants = await consultants.ListAsync(ct) });
            authorized.MapPost("/consultants/{id:guid}/decision", async Task<IResult> (
                Guid id, Review review, HttpContext context, CancellationToken ct) =>
            {
                if (review.Decision is not ("approve" or "decline")) return Results.UnprocessableEntity();
                var status = review.Decision == "approve" ? "active" : "declined";
                var reviewer = context.User.FindFirstValue(ClaimTypes.Email)!;
                return await consultants.ReviewAsync(id, status, reviewer, ct) ? Results.NoContent() : Results.Conflict();
            });
        }
        authorized.MapPost("/sign-out", async (HttpContext context) =>
        {
            if (Guid.TryParseExact(context.User.FindFirstValue(ClaimTypes.Sid), "N", out var session))
                await sessions.RevokeAsync(accountKey, session, context.RequestAborted);
            await context.SignOutAsync(Scheme);
            return Results.NoContent();
        });
    }
}
