using System.Net;
using System.Net.Mail;
using System.Security.Cryptography;
using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Npgsql;

namespace Demos.Pilot;

internal sealed record ConsultantApplication(Guid Id, string Email, string FullName, string Status);
internal sealed record ConsultantCredential(ConsultantApplication Application, string PasswordHash);

internal sealed class ConsultantAccounts(NpgsqlDataSource database)
{
    internal const string Schema = """
        CREATE TABLE IF NOT EXISTS pilot_consultants (
            id uuid PRIMARY KEY,
            email text NOT NULL UNIQUE CHECK (email = lower(email)),
            full_name text NOT NULL,
            password_hash text NOT NULL,
            status text NOT NULL CHECK (status IN ('unverified','pending','active','declined')),
            verify_hash bytea UNIQUE,
            verify_until timestamptz,
            verification_sent_at timestamptz NOT NULL DEFAULT now(),
            session_hash bytea UNIQUE,
            session_until timestamptz,
            reviewed_by text,
            reviewed_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            CHECK ((verify_hash IS NULL) = (verify_until IS NULL)),
            CHECK ((session_hash IS NULL) = (session_until IS NULL))
        );
        """;

    private NpgsqlCommand Command(string sql, params object[] values)
    {
        var command = database.CreateCommand(sql);
        foreach (var value in values) command.Parameters.AddWithValue(value);
        return command;
    }

    private static ConsultantApplication ReadApplication(NpgsqlDataReader reader) =>
        new(reader.GetGuid(0), reader.GetString(1), reader.GetString(2), reader.GetString(3));

    internal async Task<bool> RequestVerificationAsync(string email, string name, string hash, byte[] token, CancellationToken ct)
    {
        await using var command = Command("""
            INSERT INTO pilot_consultants
                (id, email, full_name, password_hash, status, verify_hash, verify_until)
            VALUES ($1, $2, $3, $4, 'unverified', $5, now() + interval '24 hours')
            ON CONFLICT (email) DO UPDATE
                SET full_name = EXCLUDED.full_name, password_hash = EXCLUDED.password_hash,
                    verify_hash = EXCLUDED.verify_hash, verify_until = EXCLUDED.verify_until,
                    verification_sent_at = now()
              WHERE pilot_consultants.status = 'unverified'
                AND pilot_consultants.verification_sent_at < now() - interval '20 minutes'
            """, Guid.NewGuid(), email, name, hash, token);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    internal async Task FailedDeliveryAsync(string email, byte[] token, CancellationToken ct)
    {
        await using var command = Command("""
            UPDATE pilot_consultants SET verify_hash = NULL, verify_until = NULL,
                verification_sent_at = now() - interval '20 minutes'
            WHERE email = $1 AND verify_hash = $2 AND status = 'unverified'
            """, email, token);
        await command.ExecuteNonQueryAsync(ct);
    }

    internal async Task<ConsultantCredential?> FindAsync(string email, CancellationToken ct)
    {
        await using var command = Command("""
            SELECT id, email, full_name, status, password_hash FROM pilot_consultants WHERE email = $1
            """, email);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? new(ReadApplication(reader), reader.GetString(4)) : null;
    }

    internal async Task<ConsultantCredential?> FindVerificationAsync(byte[] token, CancellationToken ct)
    {
        await using var command = Command("""
            SELECT id, email, full_name, status, password_hash FROM pilot_consultants
            WHERE verify_hash = $1 AND verify_until > now() AND status = 'unverified'
            """, token);
        await using var reader = await command.ExecuteReaderAsync(ct);
        return await reader.ReadAsync(ct) ? new(ReadApplication(reader), reader.GetString(4)) : null;
    }

    internal async Task<bool> VerifyAsync(Guid id, byte[] token, CancellationToken ct)
    {
        await using var command = Command("""
            UPDATE pilot_consultants SET status = 'pending', verify_hash = NULL, verify_until = NULL
            WHERE id = $1 AND verify_hash = $2 AND verify_until > now() AND status = 'unverified'
            """, id, token);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    internal async Task<List<ConsultantApplication>> ListAsync(CancellationToken ct)
    {
        await using var command = Command("""
            SELECT id, email, full_name, status FROM pilot_consultants WHERE status <> 'unverified'
            ORDER BY (status = 'pending') DESC, created_at DESC, id LIMIT 100
            """);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var applications = new List<ConsultantApplication>();
        while (await reader.ReadAsync(ct)) applications.Add(ReadApplication(reader));
        return applications;
    }

    internal async Task<bool> ReviewAsync(Guid id, string status, string reviewer, CancellationToken ct)
    {
        if (status is not ("active" or "declined")) throw new ArgumentException("Invalid application decision.");
        await using var command = Command("""
            UPDATE pilot_consultants SET status = $2, reviewed_by = $3, reviewed_at = now()
            WHERE id = $1 AND status = 'pending'
            """, id, status, reviewer);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    internal async Task<bool> StartSessionAsync(Guid id, byte[] session, CancellationToken ct)
    {
        await using var command = Command("""
            UPDATE pilot_consultants SET session_hash = $2, session_until = now() + interval '1 hour', last_sign_in_at = statement_timestamp()
            WHERE id = $1 AND status = 'active'
            """, id, session);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    internal async Task<string?> GetSessionAsync(byte[] session, CancellationToken ct)
    {
        await using var command = Command("""
            SELECT email FROM pilot_consultants
            WHERE session_hash = $1 AND session_until > now() AND status = 'active'
            """, session);
        return await command.ExecuteScalarAsync(ct) as string;
    }

    internal async Task<bool> EndSessionAsync(byte[] session, CancellationToken ct)
    {
        await using var command = Command("""
            UPDATE pilot_consultants SET session_hash = NULL, session_until = NULL WHERE session_hash = $1
            """, session);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }
}

internal sealed class ConsultantRegistration(
    ConsultantAccounts accounts, string domain, Func<string, string, CancellationToken, Task> sendVerification)
{
    internal const string Limit = "demos-consultant-registration";
    internal const string SignInLimit = "demos-consultant-sign-in";
    private readonly PasswordHasher<string> hasher = new();
    private readonly string dummyHash = new PasswordHasher<string>().HashPassword("", Convert.ToHexString(RandomNumberGenerator.GetBytes(32)));
    private sealed record Application(string? Email, string? FullName, string? Password);
    private sealed record Verification(string? Code, string? Password);

    internal ConsultantAccounts Accounts => accounts;
    internal string Domain => domain;

    internal static ConsultantRegistration? Configure(WebApplicationBuilder builder, ConsultantAccounts? accounts)
    {
        var section = builder.Configuration.GetSection("DemosRegistration");
        if (!section.GetValue<bool>("Enabled")) return null;
        var domain = section["EmailDomain"]?.Trim().ToLowerInvariant();
        var smtp = section.GetSection("Smtp");
        if (accounts is null || Environment.GetEnvironmentVariable("CONSULTANT_PUBLIC_HOST") != AdministratorPortal.PublicHost ||
            string.IsNullOrEmpty(domain) || Uri.CheckHostName(domain) != UriHostNameType.Dns || !domain.Contains('.') ||
            smtp["Host"] is not { Length: > 0 } host || !MailAddress.TryCreate(smtp["From"], out var from))
            throw new InvalidOperationException("Consultant registration requires the ERPUnity profile, an allowed email domain and an SMTP sender.");
        var username = smtp["Username"];
        var password = smtp["Password"];
        if ((username is null) != (password is null))
            throw new InvalidOperationException("Configure both SMTP credentials when using SMTP authentication.");
        var port = smtp.GetValue("Port", 587);

        AddRateLimits(builder);

        return new(accounts, domain, async (email, token, ct) =>
        {
            using var client = new SmtpClient(host, port) { EnableSsl = true, UseDefaultCredentials = false };
            if (username is not null) client.Credentials = new NetworkCredential(username, password);
            using var mail = new MailMessage(from, new MailAddress(email))
            {
                Subject = "Verify your ERPUnity Demos email",
                Body = $"Open https://{AdministratorPortal.PublicHost}/register#verify={token} and enter your signup password."
            };
            using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
            deadline.CancelAfter(TimeSpan.FromSeconds(6));
            await client.SendMailAsync(mail, deadline.Token);
        });
    }

    internal static void AddRateLimits(WebApplicationBuilder builder)
    {
        builder.Services.AddRateLimiter(options =>
        {
            options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
            options.AddPolicy(Limit, _ => RateLimitPartition.GetFixedWindowLimiter(0, _ =>
                new FixedWindowRateLimiterOptions { PermitLimit = 20, Window = TimeSpan.FromMinutes(1) }));
            options.AddPolicy(SignInLimit, _ => RateLimitPartition.GetFixedWindowLimiter(0, _ =>
                new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1) }));
        });
    }

    internal static byte[] Digest(string value) => SHA256.HashData(Encoding.UTF8.GetBytes(value));

    private static string? NormalizeEmail(string? value, string? allowedDomain = null)
    {
        if (value is not { Length: > 0 and <= 254 }) return null;
        var email = value.Trim().ToLowerInvariant();
        return MailAddress.TryCreate(email, out var address) && address.Address == email && (allowedDomain is null || address.Host == allowedDomain) &&
            email is not ("consultant-a@example.test" or "consultant-b@example.test") && email.All(c => c <= 127)
            ? email : null;
    }

    private static bool ValidPassword(string? password) => password is { Length: >= 12 and <= 128 };

    internal async Task<(string? Session, string? Status)> SignInAsync(string? email, string? password, CancellationToken ct)
    {
        if (NormalizeEmail(email) is not { } normalized || !ValidPassword(password)) return (null, null);
        var credential = await accounts.FindAsync(normalized, ct);
        if (hasher.VerifyHashedPassword(normalized, credential?.PasswordHash ?? dummyHash, password!) ==
            PasswordVerificationResult.Failed || credential is null) return (null, null);
        if (credential.Application.Status != "active") return (null, credential.Application.Status);
        var session = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        return await accounts.StartSessionAsync(credential.Application.Id, Digest(session), ct)
            ? (session, "active") : (null, null);
    }

    internal void Map(WebApplication app, DemoQueue? queue = null)
    {
        async Task<string> AllowedDomain(CancellationToken ct) => queue?.HasPoolSettings == true
            ? (await queue.ReadPoolSettingsAsync(domain, 0, ct)).AllowedDomain : domain;
        app.MapGet("/api/registration", async (CancellationToken ct) => Results.Ok(new { emailDomain = await AllowedDomain(ct) }));
        app.MapPost("/api/registration", async Task<IResult> (Application input, ILogger<ConsultantRegistration> log, CancellationToken ct) =>
        {
            var signupDomain = await AllowedDomain(ct);
            var email = NormalizeEmail(input.Email, signupDomain);
            var name = input.FullName?.Trim();
            if (email is null || name is not { Length: >= 2 and <= 100 } || name.Any(char.IsControl) ||
                !ValidPassword(input.Password))
                return Results.UnprocessableEntity(new { error = $"Enter your name, a @{signupDomain} email and a password of 12–128 characters." });
            var token = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
            var digest = Digest(token);
            var hash = hasher.HashPassword(email, input.Password!);
            if (await accounts.RequestVerificationAsync(email, name, hash, digest, ct))
            {
                try { await sendVerification(email, token, CancellationToken.None); }
                catch (Exception error) when (error is SmtpException or OperationCanceledException)
                {
                    log.LogWarning("Demos verification delivery failed ({FailureType})", error.GetType().Name);
                    using var cleanup = new CancellationTokenSource(TimeSpan.FromSeconds(4));
                    await accounts.FailedDeliveryAsync(email, digest, cleanup.Token);
                    return Results.StatusCode(StatusCodes.Status503ServiceUnavailable);
                }
            }
            return Results.Accepted(value: new { status = "verify" });
        }).RequireRateLimiting(Limit);

        app.MapPost("/api/registration/verify", async Task<IResult> (Verification input, CancellationToken ct) =>
        {
            if (input.Code is not { Length: 43 } code || !code.All(c => char.IsAsciiLetterOrDigit(c) || c is '-' or '_') ||
                !ValidPassword(input.Password))
                return Results.UnprocessableEntity(new { error = "Open the verification link and enter the password you chose." });
            var digest = Digest(code);
            var credential = await accounts.FindVerificationAsync(digest, ct);
            if (credential is null) return Results.StatusCode(StatusCodes.Status410Gone);
            if (NormalizeEmail(credential.Application.Email) is null ||
                hasher.VerifyHashedPassword(credential.Application.Email, credential.PasswordHash, input.Password!) ==
                    PasswordVerificationResult.Failed) return Results.Unauthorized();
            return await accounts.VerifyAsync(credential.Application.Id, digest, ct)
                ? Results.Ok(new { status = "pending" }) : Results.StatusCode(StatusCodes.Status410Gone);
        }).RequireRateLimiting(Limit);
    }
}
