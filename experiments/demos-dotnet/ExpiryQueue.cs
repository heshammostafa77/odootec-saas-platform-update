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
            expires_after_seconds integer NOT NULL CHECK (expires_after_seconds BETWEEN 1 AND 5184000),
            grace_seconds integer NOT NULL CHECK (grace_seconds BETWEEN 1 AND 2592000),
            expires_at timestamptz NOT NULL,
            suspended_at timestamptz,
            delete_after timestamptz,
            deleted_at timestamptz,
            due_at timestamptz NOT NULL,
            CHECK ((phase = 'deleted') = (deleted_at IS NOT NULL)),
            CHECK (phase IN ('waiting','suspending','failed') OR
                (suspended_at IS NOT NULL AND delete_after IS NOT NULL))
        );
        ALTER TABLE pilot_expiry ADD COLUMN IF NOT EXISTS extensions_used integer NOT NULL DEFAULT 0;
        ALTER TABLE pilot_expiry DROP CONSTRAINT IF EXISTS pilot_expiry_expires_after_seconds_check;
        ALTER TABLE pilot_expiry ADD CONSTRAINT pilot_expiry_expires_after_seconds_check
            CHECK (expires_after_seconds BETWEEN 1 AND 5184000);
        ALTER TABLE pilot_expiry DROP CONSTRAINT IF EXISTS pilot_expiry_grace_seconds_check;
        ALTER TABLE pilot_expiry ADD CONSTRAINT pilot_expiry_grace_seconds_check
            CHECK (grace_seconds BETWEEN 1 AND 2592000);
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

    public async Task<DateTime?> ExtendRegisteredExpiryAsync(string owner, Guid id, int days, CancellationToken ct)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null || days is < 1 or > 5)
            return null;
        await using var cmd = db.CreateCommand("""
            UPDATE pilot_expiry e SET expires_at = e.expires_at + make_interval(days => $3),
                due_at = e.expires_at + make_interval(days => $3), extensions_used = e.extensions_used + 1
            FROM pilot_demos d
            WHERE d.id = e.demo_id AND d.id = $1 AND d.owner_email = $2 AND d.status = 'ready'
                AND e.phase = 'waiting' AND e.expires_at > clock_timestamp() AND e.extensions_used = 0
                AND coalesce((SELECT l.status FROM pilot_lifecycle l WHERE l.demo_id = d.id
                    ORDER BY l.sequence_id DESC LIMIT 1), 'ready') = 'ready'
            RETURNING e.expires_at
            """);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(owner);
        cmd.Parameters.AddWithValue(days);
        return await cmd.ExecuteScalarAsync(ct) is DateTime due ? due : null;
    }

    public async Task<ExpiryClaim?> ClaimExpiryAsync(CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            WITH candidate AS (
                SELECT e.demo_id, d.host FROM pilot_expiry e JOIN pilot_demos d ON d.id = e.demo_id
                WHERE e.phase NOT IN ('deleted','failed') AND e.due_at <= now()
                  AND e.expires_at <= now() AND (e.delete_after IS NULL OR e.delete_after <= now())
                  AND d.status = 'ready'
                  AND (CASE WHEN $1 THEN d.id IN ($2, $3) AND NOT EXISTS
                       (SELECT FROM pilot_lifecycle WHERE demo_id = d.id AND status IN ('queued','verifying'))
                       ELSE d.template ~ '^demo:expiry-pilot@[a-f0-9]{40}$'
                       AND NOT EXISTS (SELECT FROM pilot_lifecycle WHERE demo_id = d.id) END)
                ORDER BY e.due_at, e.demo_id LIMIT 1 FOR UPDATE OF e, d SKIP LOCKED
            )
            UPDATE pilot_expiry e SET attempts = attempts + 1, due_at = clock_timestamp() + interval '15 seconds',
                phase = CASE WHEN phase = 'suspended' THEN 'removing' ELSE phase END
            FROM candidate c WHERE e.demo_id = c.demo_id
            RETURNING e.demo_id, e.phase, c.host, e.attempts
            """);
        cmd.Parameters.AddWithValue(registeredExpiry is not null);
        cmd.Parameters.AddWithValue(ConsultantCapacity.Registered[0].OrderId);
        cmd.Parameters.AddWithValue(ConsultantCapacity.Registered[1].OrderId);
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
