using Npgsql;

namespace Demos.Pilot;

internal sealed record ExpiryRequest(int ExpiresAfterSeconds, int GraceSeconds);
internal sealed record ExpiryState(Guid Id, string Phase, int Attempts, int ExpiresAfterSeconds,
    int GraceSeconds, DateTime ExpiresAt, DateTime? SuspendedAt, DateTime? DeleteAfter, DateTime? DeletedAt);
internal sealed record ExpiryNotice(Guid Id, string Email, DateTime ExpiresAt, int Attempt);
internal sealed record AdminExtension(Guid RequestId, int Days);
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
            grace_seconds integer NOT NULL CHECK (grace_seconds BETWEEN 0 AND 2592000),
            expires_at timestamptz NOT NULL,
            suspended_at timestamptz,
            delete_after timestamptz,
            deleted_at timestamptz,
            due_at timestamptz NOT NULL,
            CHECK ((phase = 'deleted') = (deleted_at IS NOT NULL)),
            CHECK (phase IN ('waiting','suspending','failed') OR
                (suspended_at IS NOT NULL AND delete_after IS NOT NULL))
        );
        ALTER TABLE pilot_expiry ADD COLUMN IF NOT EXISTS manual_removal boolean NOT NULL DEFAULT false;
        ALTER TABLE pilot_expiry ADD COLUMN IF NOT EXISTS extensions_used integer NOT NULL DEFAULT 0;
        ALTER TABLE pilot_expiry DROP CONSTRAINT IF EXISTS pilot_expiry_expires_after_seconds_check;
        ALTER TABLE pilot_expiry ADD CONSTRAINT pilot_expiry_expires_after_seconds_check
            CHECK (expires_after_seconds BETWEEN 1 AND 5184000);
        ALTER TABLE pilot_expiry DROP CONSTRAINT IF EXISTS pilot_expiry_grace_seconds_check;
        ALTER TABLE pilot_expiry ADD CONSTRAINT pilot_expiry_grace_seconds_check
            CHECK (grace_seconds BETWEEN 0 AND 2592000);
        CREATE TABLE IF NOT EXISTS pilot_expiry_notices (
            demo_id uuid NOT NULL REFERENCES pilot_expiry(demo_id),
            expires_at timestamptz NOT NULL,
            attempts integer NOT NULL DEFAULT 0,
            retry_at timestamptz NOT NULL DEFAULT now(),
            sent_at timestamptz,
            PRIMARY KEY (demo_id, expires_at)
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

    public async Task<DateTime?> ExtendRegisteredExpiryAsync(string owner, Guid id, int days, CancellationToken ct)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null || days is < 1 or > 30)
            return null;
        await using var cmd = db.CreateCommand("""
            UPDATE pilot_expiry e SET expires_at = e.expires_at + make_interval(days => $3),
                due_at = e.expires_at + make_interval(days => $3), extensions_used = e.extensions_used + 1
            FROM pilot_demos d
            WHERE d.id = e.demo_id AND d.id = $1 AND d.owner_email = $2 AND d.status = 'ready'
                AND e.phase = 'waiting' AND e.expires_at > clock_timestamp()
                AND e.extensions_used < coalesce(d.pool_extensions_allowed,1)
                AND $3 <= coalesce(d.pool_extension_days,5)
                AND EXISTS (SELECT FROM pilot_consultants c WHERE c.email=d.owner_email AND c.status='active')
                AND coalesce((SELECT l.status FROM pilot_lifecycle l WHERE l.demo_id = d.id
                    ORDER BY l.sequence_id DESC LIMIT 1), 'ready') = 'ready'
            RETURNING e.expires_at
            """);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(owner);
        cmd.Parameters.AddWithValue(days);
        return await cmd.ExecuteScalarAsync(ct) is DateTime due ? due : null;
    }

    public async Task<ExpiryNotice?> ClaimExpiryNoticeAsync(int leadSeconds, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            WITH candidate AS (
                SELECT d.id, d.owner_email, e.expires_at
                FROM pilot_expiry e JOIN pilot_demos d ON d.id = e.demo_id
                JOIN pilot_consultants c ON c.email = d.owner_email AND c.status = 'active'
                LEFT JOIN pilot_expiry_notices n ON n.demo_id = d.id AND n.expires_at = e.expires_at
                WHERE e.phase = 'waiting' AND d.status = 'ready' AND e.expires_at > statement_timestamp()
                    AND coalesce(d.pool_warning_seconds,$1) > 0
                    AND e.expires_at <= statement_timestamp() + make_interval(secs => coalesce(d.pool_warning_seconds,$1))
                    AND (n.demo_id IS NULL OR
                        (n.attempts < 4 AND n.sent_at IS NULL AND n.retry_at <= statement_timestamp()))
                ORDER BY e.expires_at LIMIT 1 FOR UPDATE OF e SKIP LOCKED
            ), claimed AS (
                INSERT INTO pilot_expiry_notices (demo_id, expires_at, attempts, retry_at)
                SELECT id, expires_at, 1, statement_timestamp() + interval '15 seconds' FROM candidate
                ON CONFLICT (demo_id, expires_at) DO UPDATE
                SET attempts = pilot_expiry_notices.attempts + 1,
                    retry_at = statement_timestamp() + interval '15 seconds'
                WHERE pilot_expiry_notices.sent_at IS NULL AND pilot_expiry_notices.attempts < 4
                    AND pilot_expiry_notices.retry_at <= statement_timestamp()
                RETURNING demo_id, expires_at, attempts
            )
            SELECT c.demo_id, d.owner_email, c.expires_at, c.attempts
            FROM claimed c JOIN candidate d ON d.id = c.demo_id
            """);
        cmd.Parameters.AddWithValue(leadSeconds);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(row.GetGuid(0), row.GetString(1), row.GetDateTime(2), row.GetInt32(3)) : null;
    }

    public async Task<bool> IsExpiryNoticeCurrentAsync(ExpiryNotice notice, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT 1 FROM pilot_expiry e JOIN pilot_demos d ON d.id = e.demo_id
            JOIN pilot_consultants c ON c.email = d.owner_email AND c.status = 'active'
            WHERE e.demo_id = $1 AND e.expires_at = $2 AND e.phase = 'waiting'
                AND e.expires_at > statement_timestamp() AND d.owner_email = $3
            """);
        cmd.Parameters.AddWithValue(notice.Id);
        cmd.Parameters.AddWithValue(notice.ExpiresAt);
        cmd.Parameters.AddWithValue(notice.Email);
        return await cmd.ExecuteScalarAsync(ct) is not null;
    }

    public async Task MarkExpiryNoticeSentAsync(ExpiryNotice notice, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            UPDATE pilot_expiry_notices SET sent_at = statement_timestamp()
            WHERE demo_id = $1 AND expires_at = $2 AND attempts = $3 AND sent_at IS NULL
            """);
        cmd.Parameters.AddWithValue(notice.Id);
        cmd.Parameters.AddWithValue(notice.ExpiresAt);
        cmd.Parameters.AddWithValue(notice.Attempt);
        await cmd.ExecuteNonQueryAsync(ct);
    }

    public async Task<LifecycleOperation?> RestartExpiredDemoAsync(Guid id, AdminExtension request, CancellationToken ct, string actor)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null ||
            request.RequestId == Guid.Empty || request.Days is < 1 or > 30) return null;

        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var gate = new NpgsqlCommand("SELECT 1 FROM pilot_demos WHERE id = $1 AND status = 'ready' FOR UPDATE",
            connection, transaction);
        gate.Parameters.AddWithValue(id);
        if (await gate.ExecuteScalarAsync(ct) is null) return null;

        await using var cmd = new NpgsqlCommand("""
            WITH restart AS (
                INSERT INTO pilot_lifecycle (demo_id, request_id, action, extension_days, requested_by)
                SELECT $1, $2, 'resume', $3, $4 FROM pilot_expiry e
                WHERE e.demo_id = $1 AND e.phase = 'suspended' AND e.delete_after > clock_timestamp()
                    AND NOT EXISTS (SELECT FROM pilot_lifecycle l WHERE demo_id = $1 AND status IN ('queued', 'verifying'))
                ON CONFLICT (request_id) DO NOTHING
                RETURNING demo_id
            )
            UPDATE pilot_expiry e
            SET phase = 'waiting', attempts = 0, suspended_at = NULL, delete_after = NULL,
                expires_at = statement_timestamp() + make_interval(days => $3),
                due_at = statement_timestamp() + make_interval(days => $3)
            FROM restart WHERE e.demo_id = restart.demo_id
            """, connection, transaction);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(request.RequestId);
        cmd.Parameters.AddWithValue(request.Days);
        cmd.Parameters.AddWithValue(actor);
        await cmd.ExecuteNonQueryAsync(ct);

        await using var replay = new NpgsqlCommand("""
            SELECT action, status, attempts FROM pilot_lifecycle
            WHERE demo_id = $1 AND request_id = $2 AND extension_days = $3
            """, connection, transaction);
        replay.Parameters.AddWithValue(id);
        replay.Parameters.AddWithValue(request.RequestId);
        replay.Parameters.AddWithValue(request.Days);
        await using var row = await replay.ExecuteReaderAsync(ct);
        var operation = await row.ReadAsync(ct)
            ? new LifecycleOperation(id, request.RequestId, row.GetString(0), row.GetString(1), row.GetInt32(2))
            : null;
        await row.CloseAsync();
        await transaction.CommitAsync(ct);
        return operation;
    }

    public async Task<ExpiryClaim?> ClaimExpiryAsync(CancellationToken ct)
    {
        var scope = registeredExpiry is not null
            ? "d.capacity_slot IS NOT NULL AND NOT EXISTS (SELECT FROM pilot_lifecycle WHERE demo_id = d.id AND status IN ('queued','verifying'))"
            : "d.template ~ '^demo:expiry-pilot@[a-f0-9]{40}$' AND NOT EXISTS (SELECT FROM pilot_lifecycle WHERE demo_id = d.id)";
        await using var cmd = db.CreateCommand($"""
            WITH candidate AS (
                SELECT e.demo_id, d.host FROM pilot_expiry e JOIN pilot_demos d ON d.id = e.demo_id
                WHERE e.phase NOT IN ('deleted','failed') AND e.due_at <= now()
                  AND e.expires_at <= now() AND (e.delete_after IS NULL OR e.delete_after <= now())
                  AND d.status = 'ready'
                  AND {scope}
                ORDER BY e.due_at, e.demo_id LIMIT 1 FOR UPDATE OF e, d SKIP LOCKED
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

        const string update = """
            UPDATE pilot_expiry SET phase = $4,
                suspended_at = CASE WHEN $4 = 'suspended' THEN statement_timestamp() ELSE suspended_at END,
                delete_after = CASE WHEN $4 = 'suspended'
                    THEN statement_timestamp() + make_interval(secs => CASE WHEN manual_removal THEN 0 ELSE grace_seconds END)
                    ELSE delete_after END,
                deleted_at = CASE WHEN $4 = 'deleted' THEN statement_timestamp() ELSE deleted_at END,
                due_at = statement_timestamp() + make_interval(secs =>
                    CASE WHEN $4 = 'suspended' AND NOT manual_removal THEN grace_seconds ELSE $5::integer END)
            WHERE demo_id = $1 AND attempts = $2 AND phase = $3 AND due_at > clock_timestamp()
            """;
        await using var cmd = db.CreateCommand(registeredExpiry is not null && phase == "deleted" ? $"""
            WITH removed AS ({update} RETURNING demo_id, deleted_at)
            UPDATE pilot_demos SET retired_at = removed.deleted_at
            FROM removed WHERE id = removed.demo_id AND capacity_slot IS NOT NULL
            """ : update);
        cmd.Parameters.AddWithValue(claim.Id);
        cmd.Parameters.AddWithValue(claim.Attempts);
        cmd.Parameters.AddWithValue(claim.Phase);
        cmd.Parameters.AddWithValue(phase);
        cmd.Parameters.AddWithValue(delaySeconds);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
