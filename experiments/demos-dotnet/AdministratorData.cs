using Npgsql;

namespace Demos.Pilot;

internal sealed record AdministratorEvent(long Id, DateTime At, string? Actor, string Action, string Subject, string? Details);
internal sealed record AdministratorDemoInfo(string Label, string Template, DateTime? CreatedAt, DateTime? ReadyAt);
internal sealed record AdministratorCounts(int Active, int Pending, string Engine);

internal sealed partial class DemoQueue
{
    private const string AdministratorDataSchema = """
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS created_at timestamptz;
        ALTER TABLE pilot_demos ALTER COLUMN created_at SET DEFAULT statement_timestamp();
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS ready_at timestamptz;
        ALTER TABLE pilot_lifecycle ADD COLUMN IF NOT EXISTS requested_by text;

        CREATE TABLE IF NOT EXISTS pilot_admin_activity (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            at timestamptz NOT NULL DEFAULT statement_timestamp(),
            actor text,
            action text NOT NULL,
            subject text NOT NULL,
            details text,
            source_key text UNIQUE
        );
        CREATE INDEX IF NOT EXISTS pilot_admin_activity_time ON pilot_admin_activity (at DESC, id DESC);
        CREATE TABLE IF NOT EXISTS pilot_admin_extensions (
            request_id uuid PRIMARY KEY,
            demo_id uuid NOT NULL REFERENCES pilot_demos(id),
            added_days int NOT NULL CHECK (added_days BETWEEN 1 AND 30),
            actor text NOT NULL
        );
        CREATE TABLE IF NOT EXISTS pilot_engine_health (
            singleton boolean PRIMARY KEY CHECK (singleton),
            reachable boolean NOT NULL,
            checked_at timestamptz NOT NULL
        );

        CREATE OR REPLACE FUNCTION pilot_admin_activity_change() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            event_action text;
            event_actor text;
            event_subject text;
            event_details text;
            event_source text;
        BEGIN
            IF TG_TABLE_NAME = 'pilot_demos' THEN
                event_subject := NEW.id::text;
                IF TG_OP = 'INSERT' THEN
                    event_action := 'Demo requested';
                    event_actor := NEW.owner_email;
                    event_details := NEW.label;
                ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('ready','failed') THEN
                    event_action := CASE NEW.status WHEN 'ready' THEN 'Demo ready' ELSE 'Provisioning failed' END;
                    event_details := NEW.label;
                END IF;
            ELSIF TG_TABLE_NAME = 'pilot_expiry_notices' THEN
                IF NEW.sent_at IS NOT NULL AND (TG_OP = 'INSERT' OR OLD.sent_at IS NULL) THEN
                    event_action := 'Expiry warning sent';
                    event_subject := NEW.demo_id::text;
                    event_source := 'notice:' || NEW.demo_id || ':' || extract(epoch FROM NEW.expires_at);
                END IF;
            ELSIF TG_TABLE_NAME = 'pilot_expiry' THEN
                event_subject := NEW.demo_id::text;
                IF NEW.phase IS DISTINCT FROM OLD.phase AND NEW.phase = 'suspended' THEN
                    event_action := 'Demo stopped at expiry';
                    event_source := 'stop:' || NEW.demo_id || ':' || extract(epoch FROM NEW.suspended_at);
                ELSIF NEW.phase IS DISTINCT FROM OLD.phase AND NEW.phase = 'deleted' THEN
                    event_action := 'Demo removed';
                    event_source := 'removed:' || NEW.demo_id;
                ELSIF NEW.phase IS DISTINCT FROM OLD.phase AND NEW.phase = 'failed' THEN
                    event_action := 'Expiry failed';
                ELSIF NEW.extensions_used > OLD.extensions_used THEN
                    event_action := 'Consultant extended demo';
                    SELECT owner_email INTO event_actor FROM pilot_demos WHERE id = NEW.demo_id;
                END IF;
            ELSIF TG_TABLE_NAME = 'pilot_lifecycle' THEN
                event_subject := NEW.demo_id::text;
                IF TG_OP = 'INSERT' THEN
                    event_actor := NEW.requested_by;
                    event_action := CASE WHEN NEW.extension_days IS NOT NULL THEN 'Extend and restart requested'
                        WHEN NEW.action = 'suspend' THEN 'Suspend requested' ELSE 'Resume requested' END;
                    IF NEW.extension_days IS NOT NULL THEN event_details := NEW.extension_days || ' days'; END IF;
                ELSIF NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('ready','suspended','failed') THEN
                    event_action := CASE NEW.status WHEN 'ready' THEN 'Demo restarted'
                        WHEN 'suspended' THEN 'Demo suspended' ELSE 'Lifecycle operation failed' END;
                END IF;
            ELSIF TG_TABLE_NAME = 'pilot_consultants' THEN
                IF NEW.reviewed_at IS NOT NULL AND OLD.reviewed_at IS NULL THEN
                    event_action := CASE NEW.status WHEN 'active' THEN 'Consultant approved' ELSE 'Consultant declined' END;
                    event_actor := NEW.reviewed_by;
                    event_subject := NEW.email;
                    event_source := 'review:' || NEW.id;
                END IF;
            END IF;
            IF event_action IS NOT NULL THEN
                INSERT INTO pilot_admin_activity (actor,action,subject,details,source_key)
                VALUES (event_actor,event_action,event_subject,event_details,event_source)
                ON CONFLICT (source_key) DO NOTHING;
            END IF;
            RETURN NEW;
        END;
        $$;

        CREATE OR REPLACE FUNCTION pilot_set_ready_at() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.status = 'ready' AND OLD.status IS DISTINCT FROM 'ready' THEN
                NEW.ready_at := statement_timestamp();
            END IF;
            RETURN NEW;
        END;
        $$;
        DROP TRIGGER IF EXISTS pilot_set_ready_at ON pilot_demos;
        CREATE TRIGGER pilot_set_ready_at BEFORE UPDATE OF status ON pilot_demos
            FOR EACH ROW EXECUTE FUNCTION pilot_set_ready_at();

        DROP TRIGGER IF EXISTS pilot_admin_activity ON pilot_demos;
        CREATE TRIGGER pilot_admin_activity AFTER INSERT OR UPDATE OF status ON pilot_demos
            FOR EACH ROW EXECUTE FUNCTION pilot_admin_activity_change();
        DROP TRIGGER IF EXISTS pilot_admin_activity ON pilot_expiry_notices;
        CREATE TRIGGER pilot_admin_activity AFTER INSERT OR UPDATE OF sent_at ON pilot_expiry_notices
            FOR EACH ROW EXECUTE FUNCTION pilot_admin_activity_change();
        DROP TRIGGER IF EXISTS pilot_admin_activity ON pilot_expiry;
        CREATE TRIGGER pilot_admin_activity AFTER UPDATE OF phase, extensions_used ON pilot_expiry
            FOR EACH ROW EXECUTE FUNCTION pilot_admin_activity_change();
        DROP TRIGGER IF EXISTS pilot_admin_activity ON pilot_lifecycle;
        CREATE TRIGGER pilot_admin_activity AFTER INSERT OR UPDATE OF status ON pilot_lifecycle
            FOR EACH ROW EXECUTE FUNCTION pilot_admin_activity_change();
        DROP TRIGGER IF EXISTS pilot_admin_activity ON pilot_consultants;
        CREATE TRIGGER pilot_admin_activity AFTER UPDATE OF reviewed_at ON pilot_consultants
            FOR EACH ROW EXECUTE FUNCTION pilot_admin_activity_change();

        INSERT INTO pilot_admin_activity (at,actor,action,subject,source_key)
        SELECT at,actor,action,subject,source_key FROM (
            SELECT sent_at AS at,NULL::text AS actor,'Expiry warning sent' AS action,demo_id::text AS subject,
                'notice:' || demo_id || ':' || extract(epoch FROM expires_at) AS source_key
            FROM pilot_expiry_notices WHERE sent_at IS NOT NULL
            UNION ALL
            SELECT suspended_at,NULL,'Demo stopped at expiry',demo_id::text,
                'stop:' || demo_id || ':' || extract(epoch FROM suspended_at)
            FROM pilot_expiry WHERE suspended_at IS NOT NULL
            UNION ALL
            SELECT deleted_at,NULL,'Demo removed',demo_id::text,'removed:' || demo_id
            FROM pilot_expiry WHERE deleted_at IS NOT NULL
            UNION ALL
            SELECT reviewed_at,reviewed_by,CASE status WHEN 'active' THEN 'Consultant approved' ELSE 'Consultant declined' END,
                email,'review:' || id FROM pilot_consultants WHERE reviewed_at IS NOT NULL
        ) recorded ORDER BY at,source_key
        ON CONFLICT (source_key) DO NOTHING;
        """;

    internal async Task<(List<AdministratorEvent> Events, long? Before)> ReadActivityAsync(
        long? before, int size, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT id, at, actor, action, subject, details FROM pilot_admin_activity
            WHERE ($1 IS NULL OR (at, id) < (SELECT at, id FROM pilot_admin_activity WHERE id = $1))
            ORDER BY at DESC, id DESC LIMIT $2
            """);
        cmd.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Bigint, (object?)before ?? DBNull.Value);
        cmd.Parameters.AddWithValue(size + 1);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        var events = new List<AdministratorEvent>(size);
        while (await row.ReadAsync(ct))
        {
            if (events.Count == size) return (events, events[^1].Id);
            events.Add(new(row.GetInt64(0), row.GetDateTime(1), row.IsDBNull(2) ? null : row.GetString(2),
                row.GetString(3), row.GetString(4), row.IsDBNull(5) ? null : row.GetString(5)));
        }
        return (events, null);
    }

    internal async Task<Dictionary<Guid, AdministratorDemoInfo>> ReadDemoInfoAsync(Guid[] ids, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT id,label,template,created_at,ready_at FROM pilot_demos WHERE id = ANY($1)
            """);
        cmd.Parameters.AddWithValue(ids);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        var info = new Dictionary<Guid, AdministratorDemoInfo>();
        while (await row.ReadAsync(ct))
            info.Add(row.GetGuid(0), new(row.GetString(1), row.GetString(2),
                row.IsDBNull(3) ? null : row.GetDateTime(3), row.IsDBNull(4) ? null : row.GetDateTime(4)));
        return info;
    }

    internal async Task<AdministratorCounts> ReadAdministratorCountsAsync(CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            SELECT count(*) FILTER (WHERE status = 'active')::int,
                   count(*) FILTER (WHERE status = 'pending')::int,
                   coalesce((SELECT CASE WHEN checked_at < now() - interval '45 seconds' THEN 'Unknown'
                       WHEN reachable THEN 'Connected' ELSE 'Unreachable' END
                       FROM pilot_engine_health WHERE singleton), 'Unknown')
            FROM pilot_consultants
            """);
        await using var row = await cmd.ExecuteReaderAsync(ct);
        await row.ReadAsync(ct);
        return new(row.GetInt32(0), row.GetInt32(1), row.GetString(2));
    }

    internal async Task<bool> ExtendRunningAsync(Guid id, AdminExtension request, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || ConsultantCapacity.RegisteredSlot(id) is null) return false;
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await using var gate = new NpgsqlCommand(
            "SELECT 1 FROM pilot_demos WHERE id = $1 AND capacity_slot IS NOT NULL FOR UPDATE", connection, transaction);
        gate.Parameters.AddWithValue(id);
        if (await gate.ExecuteScalarAsync(ct) is null) return false;

        await using var insert = new NpgsqlCommand("""
            WITH eligible AS (
                SELECT e.demo_id FROM pilot_expiry e JOIN pilot_demos d ON d.id = e.demo_id
                WHERE d.id = $1 AND d.status = 'ready' AND e.phase = 'waiting'
                    AND e.expires_at > clock_timestamp()
                    AND coalesce((SELECT status FROM pilot_lifecycle WHERE demo_id = d.id
                                  ORDER BY sequence_id DESC LIMIT 1), 'ready') = 'ready'
                FOR UPDATE OF e
            ), admitted AS (
                INSERT INTO pilot_admin_extensions (request_id, demo_id, added_days, actor)
                SELECT $2, demo_id, $3, $4 FROM eligible
                ON CONFLICT (request_id) DO NOTHING
                RETURNING demo_id, added_days, actor
            ), extended AS (
                UPDATE pilot_expiry e
                SET expires_at = e.expires_at + make_interval(days => a.added_days),
                    due_at = e.expires_at + make_interval(days => a.added_days)
                FROM admitted a WHERE e.demo_id = a.demo_id RETURNING e.demo_id, a.actor, a.added_days
            )
            INSERT INTO pilot_admin_activity (actor,action,subject,details)
            SELECT actor,'Administrator extended demo',demo_id::text,added_days || ' days' FROM extended
            """, connection, transaction);
        insert.Parameters.AddWithValue(id);
        insert.Parameters.AddWithValue(request.RequestId);
        insert.Parameters.AddWithValue(request.Days);
        insert.Parameters.AddWithValue(actor);
        await insert.ExecuteNonQueryAsync(ct);

        await using var replay = new NpgsqlCommand("""
            SELECT 1 FROM pilot_admin_extensions WHERE demo_id=$1 AND request_id=$2 AND added_days=$3 AND actor=$4
            """, connection, transaction);
        replay.Parameters.AddWithValue(id);
        replay.Parameters.AddWithValue(request.RequestId);
        replay.Parameters.AddWithValue(request.Days);
        replay.Parameters.AddWithValue(actor);
        var accepted = await replay.ExecuteScalarAsync(ct) is not null;
        await transaction.CommitAsync(ct);
        return accepted;
    }

    internal async Task RecordEngineHealthAsync(bool reachable, CancellationToken ct)
    {
        await using var cmd = db.CreateCommand("""
            INSERT INTO pilot_engine_health (singleton, reachable, checked_at)
            VALUES (true, $1, statement_timestamp())
            ON CONFLICT (singleton) DO UPDATE SET reachable = EXCLUDED.reachable, checked_at = EXCLUDED.checked_at
            """);
        cmd.Parameters.AddWithValue(reachable);
        await cmd.ExecuteNonQueryAsync(ct);
    }
}
