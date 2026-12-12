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

internal sealed record AdministratorDemo(Guid Id, string Consultant, string Status);

internal sealed class AdministratorPortal(string email, string passwordHash, byte[] authenticatorKey)
{
    internal const string PublicHost = "portal.demos.dev.erpunity.com";
    internal const string Cookie = "__Host-demos_admin";
    private const string Scheme = "DemosAdministrator";
    private const string Role = "Administrator";
    private const string LoginPolicy = "demos-admin-sign-in";
    private readonly PasswordHasher<string> passwordHasher = new();
    private readonly object sessionLock = new();
    private string? activeSession;
    private long lastAcceptedStep = -1;

    private sealed record Login(string? Email, string? Password, string? Code);

    internal static AdministratorPortal? Configure(WebApplicationBuilder builder, bool consultant)
    {
        var section = builder.Configuration.GetSection("DemosAdministrator");
        if (!section.GetValue<bool>("Enabled")) return null;

        if (!consultant || Environment.GetEnvironmentVariable("CONSULTANT_PUBLIC_HOST") != PublicHost)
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
        var portal = new AdministratorPortal(email, hash, decodedKey[..keyLength].ToArray());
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
            options.Events.OnValidatePrincipal = context =>
            {
                var session = context.Principal?.FindFirstValue(ClaimTypes.Sid);
                lock (portal.sessionLock)
                {
                    if (session is null || session != portal.activeSession)
                        context.RejectPrincipal();
                }
                return Task.CompletedTask;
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

    private bool StartSession(string session, string code)
    {
        var now = TimeProvider.System.GetUtcNow().ToUnixTimeSeconds() / 30;
        var entered = Encoding.ASCII.GetBytes(code);
        lock (sessionLock)
        {
            for (var step = now - 1; step <= now + 1; step++)
            {
                if (step <= lastAcceptedStep || !CryptographicOperations.FixedTimeEquals(
                    entered, Encoding.ASCII.GetBytes(AuthenticatorCode(authenticatorKey, step)))) continue;
                lastAcceptedStep = step;
                activeSession = session;
                return true;
            }
            return false;
        }
    }

    internal void Map(WebApplication app, Func<CancellationToken, Task<AdministratorDemo[]>> listDemos)
    {
        var endpoints = app.MapGroup("/api/admin");
        endpoints.MapPost("/sign-in", async Task<IResult> (Login login, HttpContext context) =>
        {
            if (login.Password is not { Length: > 0 and <= 256 } ||
                passwordHasher.VerifyHashedPassword(email, passwordHash, login.Password) == PasswordVerificationResult.Failed ||
                !string.Equals(login.Email, email, StringComparison.OrdinalIgnoreCase) ||
                login.Code is not { Length: 6 } code || !code.All(char.IsAsciiDigit))
                return Results.Unauthorized();

            var session = Guid.NewGuid().ToString("N");
            if (!StartSession(session, code)) return Results.Unauthorized();
            var identity = new ClaimsIdentity(
                [new(ClaimTypes.Email, email), new(ClaimTypes.Role, Role), new(ClaimTypes.Sid, session)], Scheme);
            await context.SignInAsync(Scheme, new ClaimsPrincipal(identity));
            return Results.NoContent();
        }).RequireRateLimiting(LoginPolicy);

        var authorized = endpoints.MapGroup("").RequireAuthorization(Role);
        authorized.MapGet("/overview", async (CancellationToken ct) => new { email, demos = await listDemos(ct) });
        authorized.MapPost("/sign-out", async (HttpContext context) =>
        {
            var session = context.User.FindFirstValue(ClaimTypes.Sid);
            lock (sessionLock)
            {
                if (activeSession == session) activeSession = null;
            }
            await context.SignOutAsync(Scheme);
            return Results.NoContent();
        });
    }
}
