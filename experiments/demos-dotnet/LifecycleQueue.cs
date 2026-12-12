using Npgsql;

namespace Demos.Pilot;

internal sealed record LifecycleRequest(Guid RequestId, string Action);
internal sealed record LifecycleOperation(Guid Id, Guid RequestId, string Action, string Status, int Attempts);
internal sealed record LifecycleClaim(LifecycleOperation Operation, string Host);

internal sealed partial class DemoQueue
{
    // Creation remains in pilot_demos. Sequence, not the client UUID or wall clock,
    // orders transitions admitted under the per-demo row lock.
    private const string LifecycleSchema = """
        CREATE TABLE IF NOT EXISTS pilot_lifecycle (
            sequence_id bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
            request_id uuid PRIMARY KEY,
            demo_id uuid NOT NULL REFERENCES pilot_demos(id),
            action text NOT NULL CHECK (action IN ('suspend','resume')),
            status text NOT NULL DEFAULT 'queued',
            attempts integer NOT NULL DEFAULT 0,
            due_at timestamptz NOT NULL DEFAULT now(),
            CHECK (status IN ('queued','verifying','failed')
                OR (action = 'suspend' AND status = 'suspended')
                OR (action = 'resume' AND status = 'ready'))
        );
        ALTER TABLE pilot_lifecycle ADD COLUMN IF NOT EXISTS extension_days integer;
        CREATE INDEX IF NOT EXISTS pilot_lifecycle_latest ON pilot_lifecycle (demo_id, sequence_id DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS pilot_lifecycle_active ON pilot_lifecycle (demo_id)
            WHERE status IN ('queued','verifying');
        CREATE INDEX IF NOT EXISTS pilot_lifecycle_due ON pilot_lifecycle (due_at, sequence_id)
            WHERE status IN ('queued','verifying');
        """;

    public async Task<(bool Found, LifecycleOperation? Operation)> EnqueueLifecycleAsync(
        Guid id, LifecycleRequest request, CancellationToken ct, string? actor = null)
    {
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var gate = new NpgsqlCommand(
            "SELECT status FROM pilot_demos WHERE id = $1 FOR UPDATE", connection, transaction);
        gate.Parameters.AddWithValue(id);
        if (await gate.ExecuteScalarAsync(ct) is not string creation) return (false, null);
        if (creation != "ready") return (true, null);

        if (registeredExpiry is not null)
        {
            await using var expiryGate = new NpgsqlCommand("""
                SELECT 1 FROM pilot_expiry WHERE demo_id = $1
                    AND (phase <> 'waiting' OR expires_at <= clock_timestamp())
                """, connection, transaction);
            expiryGate.Parameters.AddWithValue(id);
            if (await expiryGate.ExecuteScalarAsync(ct) is not null) return (true, null);
        }

        // A fresh statement after the row lock sees any preceding admission.
        // After an uncertain failure only retry the same desired state with a new key.
        var actorColumn = consultant ? ", requested_by" : "";
        var actorParameter = consultant ? ", $4" : "";
        await using var insert = new NpgsqlCommand($"""
            WITH latest AS (
                SELECT status, action FROM pilot_lifecycle
                WHERE demo_id = $1 ORDER BY sequence_id DESC LIMIT 1
            )
            INSERT INTO pilot_lifecycle (demo_id, request_id, action{actorColumn})
            SELECT $1, $2, $3{actorParameter}
            WHERE coalesce((SELECT status FROM latest), 'ready') =
                CASE $3 WHEN 'suspend' THEN 'ready' ELSE 'suspended' END
               OR EXISTS (SELECT FROM latest WHERE status = 'failed' AND action = $3)
            ON CONFLICT (request_id) DO NOTHING
            """, connection, transaction);
        insert.Parameters.AddWithValue(id);
        insert.Parameters.AddWithValue(request.RequestId);
        insert.Parameters.AddWithValue(request.Action);
        if (consultant) insert.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Text, (object?)actor ?? DBNull.Value);
        await insert.ExecuteNonQueryAsync(ct);
        await transaction.CommitAsync(ct);
        await connection.CloseAsync();

        // Look up the original operation even if later transitions have completed.
        var operation = await FindLifecycleAsync(id, request.RequestId, ct);
        return (true, operation?.Action == request.Action ? operation : null);
    }

    public async Task<LifecycleOperation?> FindLifecycleAsync(Guid id, Guid requestId, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT action, status, attempts FROM pilot_lifecycle WHERE demo_id = $1 AND request_id = $2
            """);
        cmd.Parameters.AddWithValue(id);
        cmd.Parameters.AddWithValue(requestId);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(id, requestId, row.GetString(0), row.GetString(1), row.GetInt32(2))
            : null;
    }

    public async Task<LifecycleClaim?> ClaimLifecycleAsync(CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            UPDATE pilot_lifecycle l SET attempts = l.attempts + 1, due_at = now() + interval '15 seconds'
            FROM pilot_demos d
            WHERE d.id = l.demo_id AND l.request_id = (
                SELECT request_id FROM pilot_lifecycle
                WHERE status IN ('queued','verifying') AND due_at <= now()
                ORDER BY due_at, sequence_id LIMIT 1 FOR UPDATE SKIP LOCKED
            )
            RETURNING l.demo_id, l.request_id, l.action, l.status, l.attempts, d.host
            """);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        if (!await row.ReadAsync(ct)) return null;
        return new(new(row.GetGuid(0), row.GetGuid(1), row.GetString(2), row.GetString(3), row.GetInt32(4)),
            row.GetString(5));
    }

    public async Task FinishLifecycleAsync(LifecycleOperation operation, string status, int delay, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            UPDATE pilot_lifecycle SET status = $1, due_at = now() + make_interval(secs => $2)
            WHERE request_id = $3 AND status = $4 AND attempts = $5 AND due_at > clock_timestamp()
            """);
        cmd.Parameters.AddWithValue(status);
        cmd.Parameters.AddWithValue(delay);
        cmd.Parameters.AddWithValue(operation.RequestId);
        cmd.Parameters.AddWithValue(operation.Status);
        cmd.Parameters.AddWithValue(operation.Attempts);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
