using System.Net.Http.Headers;
using System.Security.Cryptography;
using Npgsql;

namespace Demos.Pilot;

internal sealed record AdminOdooCredentials(string Database, string Login, string Password);
internal sealed record AdminDemoDiagnostics(string ProvisioningStatus, int ProvisioningAttempts, string? ProvisioningError,
    DateTime? NextProvisioningAttempt, string? LifecycleAction, string? LifecycleStatus, int? LifecycleAttempts,
    string? ExpiryPhase, int? ExpiryAttempts, DateTime? CleanupAfter, bool ManualRemoval);

internal sealed partial class DemoQueue
{
    private const string AdministratorControlsSchema = """
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS provisioning_error text;
        CREATE TABLE IF NOT EXISTS pilot_admin_odoo_grants (
            digest bytea PRIMARY KEY,
            demo_id uuid NOT NULL REFERENCES pilot_demos(id),
            admin_account text NOT NULL REFERENCES pilot_administrator_sessions(administrator_email),
            admin_session uuid NOT NULL,
            expires_at timestamptz NOT NULL,
            redeemed_at timestamptz
        );
        CREATE INDEX IF NOT EXISTS pilot_admin_grant_expiry ON pilot_admin_odoo_grants (expires_at);
        """;

    private const string ActiveGrant = """
        FROM pilot_admin_odoo_grants g
        JOIN pilot_administrator_sessions a ON a.administrator_email = g.admin_account AND a.active_session = g.admin_session
        JOIN pilot_demos d ON d.id = g.demo_id
        JOIN pilot_expiry e ON e.demo_id = d.id
        WHERE g.digest = $1 AND d.capacity_slot = $2 AND g.expires_at > statement_timestamp()
          AND a.expires_at > statement_timestamp() AND d.retired_at IS NULL
          AND e.phase = 'waiting' AND NOT e.manual_removal AND e.expires_at > statement_timestamp()
          AND d.status = 'ready' AND coalesce((SELECT status FROM pilot_lifecycle
              WHERE demo_id = d.id ORDER BY sequence_id DESC LIMIT 1), 'ready') = 'ready'
        """;

    internal async Task<string?> IssueOdooGrantAsync(Guid id, string account, Guid session, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null) return null;
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        await using var cmd = db.CreateCommand("""
            WITH cleared AS (DELETE FROM pilot_admin_odoo_grants WHERE expires_at <= statement_timestamp()),
                 granted AS (
                INSERT INTO pilot_admin_odoo_grants (digest,demo_id,admin_account,admin_session,expires_at)
                SELECT $1,d.id,a.administrator_email,a.active_session,
                    least(a.expires_at,e.expires_at,statement_timestamp() + interval '10 minutes')
                FROM pilot_demos d JOIN pilot_expiry e ON e.demo_id=d.id
                JOIN pilot_administrator_sessions a ON a.administrator_email=$3 AND a.active_session=$4
                WHERE d.id=$2 AND d.capacity_slot IS NOT NULL AND d.retired_at IS NULL AND d.status='ready'
                    AND a.expires_at > statement_timestamp() AND e.phase='waiting' AND NOT e.manual_removal
                    AND e.expires_at > statement_timestamp()
                    AND coalesce((SELECT status FROM pilot_lifecycle
                        WHERE demo_id=d.id ORDER BY sequence_id DESC LIMIT 1), 'ready') = 'ready'
                RETURNING demo_id
            )
            INSERT INTO pilot_admin_activity(actor,action,subject)
            SELECT $5,'Administrator Odoo login requested',demo_id::text FROM granted
            """);
        cmd.Parameters.AddWithValue(ConsultantRegistration.Digest(token));
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(account);
        cmd.Parameters.AddWithValue(session);
        cmd.Parameters.AddWithValue(actor);
        return await cmd.ExecuteNonQueryAsync(ct) == 1 ? token : null;
    }

    internal async Task<Guid?> ReadOdooGrantAsync(string token, string slot, bool redeem, CancellationToken ct)
    {
        if (registeredExpiry is null || slot is not ("c" or "d") || token.Length != 64 ||
            !token.All(char.IsAsciiHexDigit)) return null;
        await using var cmd = db.CreateCommand(redeem ? $"""
            WITH valid AS (SELECT g.demo_id {ActiveGrant}
                AND g.redeemed_at IS NULL
                FOR UPDATE OF g)
            UPDATE pilot_admin_odoo_grants SET redeemed_at=statement_timestamp()
            FROM valid WHERE digest=$1 AND pilot_admin_odoo_grants.demo_id=valid.demo_id AND redeemed_at IS NULL
            RETURNING valid.demo_id
            """ : $"SELECT g.demo_id {ActiveGrant} AND g.redeemed_at IS NOT NULL");
        cmd.Parameters.AddWithValue(ConsultantRegistration.Digest(token));
        cmd.Parameters.AddWithValue(slot);
        return await cmd.ExecuteScalarAsync(ct) is Guid id ? id : null;
    }

    internal async Task<AdminDemoDiagnostics?> ReadDemoDiagnosticsAsync(Guid id, CancellationToken ct)
    {
        if (ConsultantCapacity.RegisteredSlot(id) is null) return null;
        await using var cmd = db.CreateCommand("""
            SELECT d.status,d.attempts,d.provisioning_error,
                CASE WHEN d.status IN ('queued','provisioning') THEN d.due_at END,
                l.action,l.status,l.attempts,e.phase,e.attempts,e.delete_after,coalesce(e.manual_removal,false)
            FROM pilot_demos d LEFT JOIN pilot_expiry e ON e.demo_id=d.id
            LEFT JOIN LATERAL (SELECT action,status,attempts FROM pilot_lifecycle WHERE demo_id=d.id
                ORDER BY sequence_id DESC LIMIT 1) l ON true
            WHERE d.id=$1 AND d.capacity_slot IS NOT NULL
            """);
        cmd.Parameters.AddWithValue(id);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        if (!await row.ReadAsync(ct)) return null;
        string? Text(int field) => row.IsDBNull(field) ? null : row.GetString(field);
        int? Number(int field) => row.IsDBNull(field) ? null : row.GetInt32(field);
        DateTime? Date(int field) => row.IsDBNull(field) ? null : row.GetDateTime(field);
        return new(row.GetString(0), row.GetInt32(1), Text(2), Date(3), Text(4), Text(5),
            Number(6), Text(7), Number(8), Date(9), row.GetBoolean(10));
    }

    internal async Task<bool> RetryDemoAsync(Guid id, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null) return false;
        await using var cmd = db.CreateCommand("""
            WITH retried AS (
                UPDATE pilot_demos d SET status='queued', due_at=statement_timestamp(), provisioning_error=NULL
                WHERE d.id=$1 AND d.capacity_slot IS NOT NULL AND d.retired_at IS NULL AND d.status='failed'
                  AND NOT EXISTS (SELECT FROM pilot_expiry e WHERE e.demo_id=d.id)
                RETURNING id
            )
            INSERT INTO pilot_admin_activity(actor,action,subject)
            SELECT $2,'Provisioning retry requested',id::text FROM retried
            """);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(actor);
        return await cmd.ExecuteNonQueryAsync(ct) == 1;
    }

    internal async Task<bool> DeleteDemoAsync(Guid id, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null) return false;
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var gate = new NpgsqlCommand("""
            SELECT 1 FROM pilot_demos WHERE id=$1 AND capacity_slot IS NOT NULL
                AND status='ready' FOR UPDATE
            """, connection, transaction);
        gate.Parameters.AddWithValue(id);
        if (await gate.ExecuteScalarAsync(ct) is null) return false;
        await using var cmd = new NpgsqlCommand("""
            WITH scheduled AS (
                UPDATE pilot_expiry e
                SET manual_removal=true, due_at=statement_timestamp(),
                    expires_at=least(expires_at,statement_timestamp()),
                    delete_after=CASE phase WHEN 'suspended' THEN statement_timestamp() ELSE delete_after END
                WHERE e.demo_id=$1 AND e.phase IN ('waiting','suspended') AND NOT e.manual_removal
                    AND NOT EXISTS (SELECT FROM pilot_lifecycle l
                        WHERE l.demo_id=e.demo_id AND l.status IN ('queued','verifying'))
                RETURNING demo_id
            )
            INSERT INTO pilot_admin_activity(actor,action,subject)
            SELECT $2,'Manual deletion requested',demo_id::text FROM scheduled
            """, connection, transaction);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(actor);
        await cmd.ExecuteNonQueryAsync(ct);
        await using var replay = new NpgsqlCommand("SELECT manual_removal FROM pilot_expiry WHERE demo_id=$1", connection, transaction);
        replay.Parameters.AddWithValue(id);
        var admitted = await replay.ExecuteScalarAsync(ct) is true;
        await transaction.CommitAsync(ct);
        return admitted;
    }
}

internal sealed class AdminOdooGateway : IDisposable
{
    internal const string Cookie = "__Secure-demos_admin_odoo";
    private readonly string? token = Environment.GetEnvironmentVariable("DemosEngine__AdminOdooToken");
    private readonly HttpClient client = new(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false })
    {
        BaseAddress = new Uri($"http://odoo-engine.{ConsultantCapacity.Namespace()}.svc.cluster.local:8080/"),
        Timeout = TimeSpan.FromSeconds(5)
    };

    internal bool Enabled => token is { Length: >= 32 };

    internal async Task<AdminOdooCredentials?> ReadCredentialsAsync(Guid id, CancellationToken ct)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, $"api/internal/managed-saas/managed-{id}/admin-credentials");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
        try
        {
            using var result = await client.SendAsync(request, ct);
            return result.IsSuccessStatusCode ? await result.Content.ReadFromJsonAsync<AdminOdooCredentials>(ct) : null;
        }
        catch (Exception error) when (error is HttpRequestException or System.Text.Json.JsonException ||
            error is OperationCanceledException && !ct.IsCancellationRequested)
        {
            return null;
        }
    }

    public void Dispose() => client.Dispose();
}
