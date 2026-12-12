using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;

namespace Demos.Pilot;

internal sealed record PilotOrder(Guid Id, string Template, string Label)
{
    public bool Valid() => Id != Guid.Empty &&
        Template is not null && Regex.IsMatch(Template, @"\Ademo:[a-z][a-z0-9-]{1,30}@[a-f0-9]{40}\z") &&
        Label is not null && Regex.IsMatch(Label, @"\A[a-z0-9][a-z0-9-]{1,28}[a-z0-9]\z");
}

internal sealed record DemoState(Guid Id, string Status, int Attempts, string? Host);
internal sealed record Claim(DemoOrder Order, string Status, int Attempt);
internal sealed record RegisteredDemo(string Owner, DemoState State, string? LifecycleAction, DateTime? ExpiresAt, bool CanExtend, DateTime? RestartUntil);

internal sealed partial class DemoQueue(NpgsqlDataSource db, bool expiryFixture = false, bool consultant = false,
    RegisteredExpiryPolicy? registeredExpiry = null)
{
    private static string ConsultantSchema => $"""
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS owner_email text NOT NULL;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS retired_at timestamptz;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS capacity_slot text GENERATED ALWAYS AS (
            CASE
                WHEN id = '{ConsultantCapacity.Registered[0].OrderId}' THEN 'c'
                WHEN id = '{ConsultantCapacity.Registered[1].OrderId}' THEN 'd'
                WHEN substring(id::text, 15, 1) = '7' AND left(id::text, 1) IN ('c', 'd')
                    THEN left(id::text, 1)
            END
        ) STORED;
        ALTER TABLE pilot_demos DROP CONSTRAINT IF EXISTS pilot_demos_owner_email_check;
        ALTER TABLE pilot_demos ADD CONSTRAINT pilot_demos_owner_email_check
            CHECK ((owner_email = 'consultant-a@example.test' AND id = '{OdooEngine.ConsultantAId}')
                OR (owner_email = 'consultant-b@example.test' AND id = '{OdooEngine.ConsultantBId}')
                OR (owner_email NOT IN ('consultant-a@example.test', 'consultant-b@example.test')
                    AND capacity_slot IS NOT NULL));
        -- The first installed pilot used an unnamed two-owner check.
        ALTER TABLE pilot_demos DROP CONSTRAINT IF EXISTS pilot_demos_check1;
        CREATE UNIQUE INDEX IF NOT EXISTS consultant_active_owner ON pilot_demos(owner_email) WHERE retired_at IS NULL;
        DROP INDEX IF EXISTS consultant_owner;
        CREATE UNIQUE INDEX IF NOT EXISTS consultant_active_slot ON pilot_demos(capacity_slot) WHERE retired_at IS NULL;
        """ + "\n" + AdministratorSessionStore.Schema + "\n" + ConsultantAccounts.Schema;

    public async Task MigrateAsync()
    {
        await using var connection = await db.OpenConnectionAsync();
        await using var transaction = await connection.BeginTransactionAsync();
        await using var cmd = new NpgsqlCommand("""
            SELECT pg_advisory_xact_lock(64148012);
            CREATE TABLE IF NOT EXISTS pilot_demos (
                id uuid PRIMARY KEY,
                template text NOT NULL,
                label text NOT NULL,
                status text NOT NULL DEFAULT 'queued'
                    CHECK (status IN ('queued','provisioning','ready','failed')),
                host text,
                attempts integer NOT NULL DEFAULT 0,
                due_at timestamptz NOT NULL DEFAULT now(),
                CHECK (status <> 'ready' OR host IS NOT NULL)
            );
            CREATE INDEX IF NOT EXISTS pilot_due ON pilot_demos (due_at, id)
                WHERE status IN ('queued','provisioning');
            """ + "\n" + LifecycleSchema + (consultant ? "\n" + ConsultantSchema : "") + (expiryFixture || consultant ? "\n" + ExpirySchema : "") +
            (consultant ? "\n" + AdministratorDataSchema + "\n" + AdministratorControlsSchema : ""), connection, transaction);
        await cmd.ExecuteNonQueryAsync();
        await transaction.CommitAsync();
    }

    public async Task<bool> EnqueueOwnedAsync(string owner, PilotOrder order, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            INSERT INTO pilot_demos (id, template, label, owner_email) VALUES ($1, $2, $3, $4)
            ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
            WHERE pilot_demos.owner_email = EXCLUDED.owner_email
              AND pilot_demos.template = EXCLUDED.template AND pilot_demos.label = EXCLUDED.label
            """);
        cmd.Parameters.AddWithValue(order.Id);
        cmd.Parameters.AddWithValue(order.Template);
        cmd.Parameters.AddWithValue(order.Label);
        cmd.Parameters.AddWithValue(owner);
        return await cmd.ExecuteNonQueryAsync(ct) == 1;
    }

    public async Task<bool> EnqueueRegisteredAsync(string owner, string template, CancellationToken ct)
    {
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        // Keep slot selection and insertion in the same transaction. The next
        // statement reads fresh state after a concurrent requester commits.
        await using (var guard = new NpgsqlCommand("SELECT pg_advisory_xact_lock(64148013)", connection, transaction))
            await guard.ExecuteNonQueryAsync(ct);
        await using var cmd = new NpgsqlCommand("""
            WITH existing AS (SELECT 1 FROM pilot_demos WHERE owner_email = $1 AND retired_at IS NULL),
            allocation AS (
                INSERT INTO pilot_demos (id, template, label, owner_email)
                SELECT slot.id, $2, 'odoo-test', $1
                FROM (VALUES ($3::uuid, 'c', 1), ($4::uuid, 'd', 2)) AS slot(id, name, priority)
                WHERE NOT EXISTS (SELECT 1 FROM pilot_demos d
                    WHERE d.capacity_slot = slot.name AND d.retired_at IS NULL)
                  AND NOT EXISTS (SELECT 1 FROM existing)
                  AND EXISTS (SELECT 1 FROM pilot_consultants WHERE email = $1 AND status = 'active')
                ORDER BY slot.priority LIMIT 1
                RETURNING id
            )
            SELECT EXISTS (SELECT 1 FROM existing UNION ALL SELECT 1 FROM allocation)
            """, connection, transaction);
        cmd.Parameters.AddWithValue(owner);
        cmd.Parameters.AddWithValue(template);
        foreach (var slot in ConsultantCapacity.Registered)
            cmd.Parameters.AddWithValue(registeredExpiry is null ? slot.OrderId : ConsultantCapacity.NextOrder(slot));
        var allocated = (bool)(await cmd.ExecuteScalarAsync(ct))!;
        await transaction.CommitAsync(ct);
        return allocated;
    }

    public async Task<RegisteredDemo[]> ListRegisteredAsync(string? owner, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT d.owner_email, d.id,
                CASE
                    WHEN e.manual_removal AND e.phase NOT IN ('deleted','failed') THEN 'removing'
                    WHEN e.phase IN ('verifying-removal','confirming-removal') THEN 'removing'
                    WHEN e.phase <> 'waiting' THEN e.phase
                    WHEN l.status IN ('queued','verifying')
                        THEN CASE l.action WHEN 'suspend' THEN 'suspending' ELSE 'resuming' END
                    ELSE coalesce(l.status, d.status)
                END,
                d.attempts, d.host, l.action, e.expires_at,
                coalesce(e.phase = 'waiting' AND e.extensions_used = 0
                         AND e.expires_at > statement_timestamp() AND coalesce(l.status,d.status) = 'ready', false),
                CASE WHEN e.phase = 'suspended' AND e.delete_after > statement_timestamp() THEN e.delete_after END
            FROM pilot_demos d
            LEFT JOIN pilot_expiry e ON e.demo_id = d.id
            LEFT JOIN LATERAL (
                SELECT action, status FROM pilot_lifecycle
                WHERE demo_id = d.id ORDER BY sequence_id DESC LIMIT 1
            ) l ON true
            WHERE d.capacity_slot IS NOT NULL AND ($1 IS NULL OR d.owner_email = $1)
            ORDER BY d.retired_at IS NOT NULL, d.retired_at DESC NULLS LAST, d.id
            LIMIT (CASE WHEN $1 IS NULL THEN NULL ELSE 1 END)
            """);
        cmd.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)owner ?? DBNull.Value);
        var result = new List<RegisteredDemo>();
        await using var row = await cmd.ExecuteReaderAsync(ct);
        while (await row.ReadAsync(ct))
            result.Add(new(row.GetString(0), new(row.GetGuid(1), row.GetString(2), row.GetInt32(3),
                row.IsDBNull(4) ? null : row.GetString(4)), row.IsDBNull(5) ? null : row.GetString(5),
                row.IsDBNull(6) ? null : row.GetDateTime(6), row.GetBoolean(7),
                row.IsDBNull(8) ? null : row.GetDateTime(8)));
        return result.ToArray();
    }

    public async Task<DemoState?> FindOwnedAsync(string owner, Guid id, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT status, attempts, host FROM pilot_demos WHERE owner_email = $1 AND id = $2
            """);
        cmd.Parameters.AddWithValue(owner);
        cmd.Parameters.AddWithValue(id);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(id, row.GetString(0), row.GetInt32(1), row.IsDBNull(2) ? null : row.GetString(2))
            : null;
    }

    public async Task<bool> EnqueueAsync(PilotOrder order, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            INSERT INTO pilot_demos (id, template, label) VALUES ($1, $2, $3)
            ON CONFLICT (id) DO UPDATE SET id = EXCLUDED.id
            WHERE pilot_demos.template = EXCLUDED.template AND pilot_demos.label = EXCLUDED.label
            """);
        cmd.Parameters.AddWithValue(order.Id);
        cmd.Parameters.AddWithValue(order.Template);
        cmd.Parameters.AddWithValue(order.Label);
        return await cmd.ExecuteNonQueryAsync(ct) == 1;
    }

    public async Task<DemoState?> FindAsync(Guid id, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand(expiryFixture ? """
            SELECT CASE WHEN e.phase IS NULL OR e.phase = 'waiting' THEN d.status
                        WHEN e.phase IN ('verifying-removal','confirming-removal') THEN 'removing'
                        ELSE e.phase END, d.attempts, CASE WHEN e.phase <> 'deleted' OR e.phase IS NULL THEN d.host END
            FROM pilot_demos d LEFT JOIN pilot_expiry e ON e.demo_id = d.id
            WHERE d.id = $1
            """ : """
            SELECT CASE WHEN l.status IN ('queued','verifying')
                        THEN CASE l.action WHEN 'suspend' THEN 'suspending' ELSE 'resuming' END
                        ELSE coalesce(l.status, d.status) END, d.attempts, d.host
            FROM pilot_demos d
            LEFT JOIN LATERAL (
                SELECT action, status FROM pilot_lifecycle WHERE demo_id = d.id
                ORDER BY sequence_id DESC LIMIT 1
            ) l ON true
            WHERE d.id = $1
            """);
        cmd.Parameters.AddWithValue(id);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(id, row.GetString(0), row.GetInt32(1), row.IsDBNull(2) ? null : row.GetString(2))
            : null;
    }

    // due_at is the lease deadline during a claim. A crash leaves the order reclaimable.
    public async Task<Claim?> ClaimAsync(CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            UPDATE pilot_demos SET attempts = attempts + 1, due_at = now() + interval '15 seconds'
            WHERE id = (
                SELECT id FROM pilot_demos WHERE status IN ('queued','provisioning') AND due_at <= now()
                ORDER BY due_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
            )
            RETURNING id, template, label, status, attempts
            """ + (consultant ? ", owner_email" : ""));
        await using var row = await cmd.ExecuteReaderAsync(ct);
        if (!await row.ReadAsync(ct)) return null;
        var order = new DemoOrder(row.GetGuid(0), row.GetString(1), "Synthetic Demo",
            consultant ? row.GetString(5) : "pilot@example.test", row.GetString(2));
        return new(order, row.GetString(3), row.GetInt32(4));
    }

    // Each claim increments attempts atomically. Late replies cannot overwrite a newer claim.
    public async Task FinishAsync(Claim claim, string status, string? host, int delaySeconds, CancellationToken ct, string? error = null)
    {
        var update = """
            UPDATE pilot_demos SET status = $3, host = $4, due_at = now() + make_interval(secs => $5)
            WHERE id = $1 AND attempts = $2 AND due_at > clock_timestamp() AND status = $6
            """;
        var recordError = consultant && status == "failed";
        if (recordError) update = update.Replace("SET status", "SET provisioning_error = $7, status", StringComparison.Ordinal);
        var schedule = registeredExpiry is not null && status == "ready" &&
            ConsultantCapacity.RegisteredSlot(claim.Order.Id) is not null;
        await using var cmd = db.CreateCommand(schedule ? $"""
            WITH ready AS ({update} RETURNING id)
            INSERT INTO pilot_expiry (demo_id, expires_after_seconds, grace_seconds, expires_at, due_at)
            SELECT id, $7, $8, deadline, deadline FROM ready
            CROSS JOIN (SELECT statement_timestamp() + make_interval(secs => $7::integer) AS deadline) t
            ON CONFLICT (demo_id) DO NOTHING
            """ : update);
        cmd.Parameters.AddWithValue(claim.Order.Id);
        cmd.Parameters.AddWithValue(claim.Attempt);
        cmd.Parameters.AddWithValue(status);
        cmd.Parameters.AddWithValue(NpgsqlDbType.Text, (object?)host ?? DBNull.Value);
        cmd.Parameters.AddWithValue(delaySeconds);
        cmd.Parameters.AddWithValue(claim.Status);
        if (recordError) cmd.Parameters.AddWithValue(error ?? "engine-status-failed");
        if (schedule)
        {
            cmd.Parameters.AddWithValue(registeredExpiry!.LifetimeSeconds);
            cmd.Parameters.AddWithValue(registeredExpiry.GraceSeconds);
        }
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
