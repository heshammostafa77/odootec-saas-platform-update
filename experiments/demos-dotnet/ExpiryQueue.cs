using Npgsql;

namespace Demos.Pilot;

internal sealed record ExpiryRequest(int ExpiresAfterSeconds, int GraceSeconds);
internal sealed record ExpiryState(Guid Id, string Phase, int Attempts, int ExpiresAfterSeconds,
    int GraceSeconds, DateTime ExpiresAt, DateTime? SuspendedAt, DateTime? DeleteAfter, DateTime? DeletedAt);
internal sealed record ExpiryClaim(Guid Id, string Phase, string Host, int Attempts);

internal sealed partial class DemoQueue
{
    private const string ExpirySchema = """
        CREATE TABLE IF NOT EXISTS pilot_expiry (
            demo_id uuid PRIMARY KEY REFERENCES pilot_demos(id),
            phase text NOT NULL DEFAULT 'waiting' CHECK (phase IN (
                'waiting','suspending','suspended','removing','verifying-removal',
                'confirming-removal','deleted','failed')),
            attempts integer NOT NULL DEFAULT 0,
            expires_after_seconds integer NOT NULL CHECK (expires_after_seconds BETWEEN 1 AND 86400),
            grace_seconds integer NOT NULL CHECK (grace_seconds BETWEEN 1 AND 86400),
            expires_at timestamptz NOT NULL,
            suspended_at timestamptz,
            delete_after timestamptz,
            deleted_at timestamptz,
            due_at timestamptz NOT NULL,
            CHECK ((phase = 'deleted') = (deleted_at IS NOT NULL)),
            CHECK (phase IN ('waiting','suspending','failed') OR
                (suspended_at IS NOT NULL AND delete_after IS NOT NULL))
        );
        CREATE INDEX IF NOT EXISTS pilot_expiry_due ON pilot_expiry (due_at, demo_id)
            WHERE phase NOT IN ('deleted','failed');
        """;

    public async Task<(bool Found, ExpiryState? State)> ScheduleExpiryAsync(
        Guid id, ExpiryRequest request, CancellationToken ct)
    {
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var gate = new NpgsqlCommand("""
            SELECT status = 'ready' AND template ~ '^demo:expiry-pilot@[a-f0-9]{40}$'
            FROM pilot_demos WHERE id = $1 FOR UPDATE
            """, connection, transaction);
        gate.Parameters.AddWithValue(id);
        if (await gate.ExecuteScalarAsync(ct) is not bool eligible) return (false, null);
        if (!eligible) return (true, null);

        // Serialize admission per demo and never move the deadlines on replay.
        await using var insert = new NpgsqlCommand("""
            INSERT INTO pilot_expiry (demo_id, expires_after_seconds, grace_seconds, expires_at, due_at)
            SELECT $1, $2, $3, deadline, deadline
            FROM (SELECT statement_timestamp() + make_interval(secs => $2::integer) AS deadline) t
            WHERE NOT EXISTS (SELECT FROM pilot_lifecycle WHERE demo_id = $1)
            ON CONFLICT (demo_id) DO NOTHING
            """, connection, transaction);
        insert.Parameters.AddWithValue(id);
        insert.Parameters.AddWithValue(request.ExpiresAfterSeconds);
        insert.Parameters.AddWithValue(request.GraceSeconds);
        await insert.ExecuteNonQueryAsync(ct);
        await transaction.CommitAsync(ct);
        await connection.CloseAsync();
        var state = await FindExpiryAsync(id, ct);
        return (true, state?.ExpiresAfterSeconds == request.ExpiresAfterSeconds &&
            state.GraceSeconds == request.GraceSeconds ? state : null);
    }

    public async Task<ExpiryState?> FindExpiryAsync(Guid id, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT phase, attempts, expires_after_seconds, grace_seconds, expires_at,
                   suspended_at, delete_after, deleted_at FROM pilot_expiry WHERE demo_id = $1
            """);
        cmd.Parameters.AddWithValue(id);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(id, row.GetString(0), row.GetInt32(1), row.GetInt32(2), row.GetInt32(3), row.GetDateTime(4),
                row.IsDBNull(5) ? null : row.GetDateTime(5), row.IsDBNull(6) ? null : row.GetDateTime(6),
                row.IsDBNull(7) ? null : row.GetDateTime(7))
            : null;
    }

    public async Task<ExpiryClaim?> ClaimExpiryAsync(CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            WITH candidate AS (
                SELECT e.demo_id, d.host FROM pilot_expiry e JOIN pilot_demos d ON d.id = e.demo_id
                WHERE e.phase NOT IN ('deleted','failed') AND e.due_at <= now()
                  AND e.expires_at <= now() AND (e.delete_after IS NULL OR e.delete_after <= now())
                  AND d.status = 'ready' AND d.template ~ '^demo:expiry-pilot@[a-f0-9]{40}$'
                  AND NOT EXISTS (SELECT FROM pilot_lifecycle WHERE demo_id = d.id)
                ORDER BY e.due_at, e.demo_id LIMIT 1 FOR UPDATE OF e SKIP LOCKED
            )
            UPDATE pilot_expiry e SET attempts = attempts + 1, due_at = clock_timestamp() + interval '15 seconds',
                phase = CASE WHEN phase = 'suspended' THEN 'removing' ELSE phase END
            FROM candidate c WHERE e.demo_id = c.demo_id
            RETURNING e.demo_id, e.phase, c.host, e.attempts
            """);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(row.GetGuid(0), row.GetString(1), row.GetString(2), row.GetInt32(3)) : null;
    }

    public async Task FinishExpiryAsync(ExpiryClaim claim, string phase, int delaySeconds, CancellationToken ct)
    {
        if (phase != claim.Phase && phase != "failed" && (claim.Phase, phase) is not (
            ("waiting", "suspending") or ("suspending", "suspended") or ("removing", "verifying-removal")
            or ("verifying-removal", "removing") or ("confirming-removal", "removing")
            or ("verifying-removal", "confirming-removal") or ("confirming-removal", "verifying-removal")
            or ("confirming-removal", "deleted")))
            throw new InvalidOperationException("Invalid expiry transition.");

        await using var cmd = db.CreateCommand("""
            UPDATE pilot_expiry SET phase = $4,
                suspended_at = CASE WHEN $4 = 'suspended' THEN statement_timestamp() ELSE suspended_at END,
                delete_after = CASE WHEN $4 = 'suspended'
                    THEN statement_timestamp() + make_interval(secs => grace_seconds) ELSE delete_after END,
                deleted_at = CASE WHEN $4 = 'deleted' THEN statement_timestamp() ELSE deleted_at END,
                due_at = statement_timestamp() + make_interval(secs =>
                    CASE WHEN $4 = 'suspended' THEN grace_seconds ELSE $5::integer END)
            WHERE demo_id = $1 AND attempts = $2 AND phase = $3 AND due_at > clock_timestamp()
            """);
        cmd.Parameters.AddWithValue(claim.Id);
        cmd.Parameters.AddWithValue(claim.Attempts);
        cmd.Parameters.AddWithValue(claim.Phase);
        cmd.Parameters.AddWithValue(phase);
        cmd.Parameters.AddWithValue(delaySeconds);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
