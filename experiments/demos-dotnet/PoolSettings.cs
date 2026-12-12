using System.Text.RegularExpressions;
using Npgsql;

namespace Demos.Pilot;

internal sealed record PoolSettings(Guid Revision, int DefaultLimit, int PoolCap, string AllowedDomain,
    int LifetimeSeconds, int WarningSeconds, int GraceSeconds, int ExtensionDays, int ExtensionsAllowed)
{
    internal bool IsValid() =>
        DefaultLimit is >= 0 && DefaultLimit <= ConsultantCapacity.Registered.Length &&
        PoolCap is >= 0 && PoolCap <= ConsultantCapacity.Registered.Length &&
        LifetimeSeconds is >= 30 and <= 5184000 && GraceSeconds is >= 0 and <= 2592000 &&
        WarningSeconds is >= 0 and <= 2592000 && WarningSeconds < LifetimeSeconds &&
        ExtensionDays is >= 0 and <= 30 && ExtensionsAllowed is >= 0 and <= 5 &&
        AllowedDomain is { Length: <= 253 } &&
        Regex.IsMatch(AllowedDomain, @"\A[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+\z",
            RegexOptions.NonBacktracking);
}

internal sealed record PoolConsultant(Guid Id, string Email, string FullName, string Status, int? DemoLimit,
    DateTime RequestedAt, DateTime? LastSignInAt, int DemosInUse);

internal sealed partial class DemoQueue
{
    private const int PoolLock = 64148013;
    private const string PoolSettingsSchema = """
        CREATE TABLE IF NOT EXISTS pilot_pool_settings (
            singleton boolean PRIMARY KEY CHECK (singleton),
            revision uuid NOT NULL,
            default_limit integer NOT NULL CHECK (default_limit BETWEEN 0 AND 2),
            pool_cap integer NOT NULL CHECK (pool_cap BETWEEN 0 AND 2),
            allowed_domain text NOT NULL,
            lifetime_seconds integer NOT NULL CHECK (lifetime_seconds BETWEEN 30 AND 5184000),
            warning_seconds integer NOT NULL CHECK (warning_seconds BETWEEN 0 AND 2592000 AND warning_seconds < lifetime_seconds),
            grace_seconds integer NOT NULL CHECK (grace_seconds BETWEEN 0 AND 2592000),
            extension_days integer NOT NULL CHECK (extension_days BETWEEN 0 AND 30),
            extensions_allowed integer NOT NULL CHECK (extensions_allowed BETWEEN 0 AND 5)
        );
        ALTER TABLE pilot_consultants DROP CONSTRAINT IF EXISTS pilot_consultants_status_check;
        ALTER TABLE pilot_consultants ADD CONSTRAINT pilot_consultants_status_check
            CHECK (status IN ('unverified','pending','active','declined','disabled'));
        ALTER TABLE pilot_consultants ADD COLUMN IF NOT EXISTS demo_limit integer CHECK (demo_limit BETWEEN 0 AND 2);
        ALTER TABLE pilot_consultants ADD COLUMN IF NOT EXISTS last_sign_in_at timestamptz;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS client_request_id uuid;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS pool_lifetime_seconds integer;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS pool_grace_seconds integer;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS pool_warning_seconds integer;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS pool_extension_days integer;
        ALTER TABLE pilot_demos ADD COLUMN IF NOT EXISTS pool_extensions_allowed integer;
        CREATE UNIQUE INDEX IF NOT EXISTS consultant_request ON pilot_demos(owner_email,client_request_id)
            WHERE client_request_id IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS consultant_fixed_owner ON pilot_demos(owner_email) WHERE capacity_slot IS NULL;
        DROP INDEX IF EXISTS consultant_active_owner;
        """;

    internal bool HasPoolSettings => registeredExpiry is not null;

    private static async Task LockPoolAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("SELECT pg_advisory_xact_lock($1)", connection, transaction);
        command.Parameters.AddWithValue(PoolLock);
        await command.ExecuteNonQueryAsync(ct);
    }

    internal async Task<PoolSettings> ReadPoolSettingsAsync(string domain, int warningSeconds, CancellationToken ct)
    {
        await using var command = db.CreateCommand("""
            SELECT revision,default_limit,pool_cap,allowed_domain,lifetime_seconds,warning_seconds,grace_seconds,
                extension_days,extensions_allowed FROM pilot_pool_settings WHERE singleton
            """);
        await using var row = await command.ExecuteReaderAsync(ct);
        return await row.ReadAsync(ct)
            ? new(row.GetGuid(0), row.GetInt32(1), row.GetInt32(2), row.GetString(3), row.GetInt32(4),
                row.GetInt32(5), row.GetInt32(6), row.GetInt32(7), row.GetInt32(8))
            : new(Guid.Empty, 1, ConsultantCapacity.Registered.Length, domain, registeredExpiry!.LifetimeSeconds,
                warningSeconds, registeredExpiry.GraceSeconds, 5, 1);
    }

    internal async Task<PoolSettings?> SavePoolSettingsAsync(PoolSettings setting, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || !setting.IsValid()) return null;
        var revision = Guid.NewGuid();
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await LockPoolAsync(connection, transaction, ct);
        await using var command = new NpgsqlCommand("""
            WITH saved AS (
                INSERT INTO pilot_pool_settings VALUES (true,$1,$2,$3,$4,$5,$6,$7,$8,$9)
                ON CONFLICT (singleton) DO UPDATE SET revision=$1,default_limit=$2,pool_cap=$3,allowed_domain=$4,
                    lifetime_seconds=$5,warning_seconds=$6,grace_seconds=$7,extension_days=$8,extensions_allowed=$9
                WHERE pilot_pool_settings.revision=$10
                RETURNING revision
            )
            INSERT INTO pilot_admin_activity (actor,action,subject,details)
            SELECT $11,'Demo settings changed','Expiry pool',
                format('Limit %s, cap %s, signup domain %s, lifetime %ss, warning %ss, grace %ss, extensions %s × %s days',
                    $2::integer,$3::integer,$4::text,$5::integer,$6::integer,$7::integer,$9::integer,$8::integer)
            FROM saved
            """, connection, transaction);
        if (setting.Revision != Guid.Empty)
        {
            await using var hasRevision = new NpgsqlCommand("SELECT revision FROM pilot_pool_settings WHERE singleton", connection, transaction);
            if (!Equals(await hasRevision.ExecuteScalarAsync(ct), setting.Revision)) return null;
        }
        command.Parameters.AddWithValue(revision);
        command.Parameters.AddWithValue(setting.DefaultLimit);
        command.Parameters.AddWithValue(setting.PoolCap);
        command.Parameters.AddWithValue(setting.AllowedDomain);
        command.Parameters.AddWithValue(setting.LifetimeSeconds);
        command.Parameters.AddWithValue(setting.WarningSeconds);
        command.Parameters.AddWithValue(setting.GraceSeconds);
        command.Parameters.AddWithValue(setting.ExtensionDays);
        command.Parameters.AddWithValue(setting.ExtensionsAllowed);
        command.Parameters.AddWithValue(setting.Revision);
        command.Parameters.AddWithValue(actor);
        if (await command.ExecuteNonQueryAsync(ct) == 0) return null;
        await transaction.CommitAsync(ct);
        return setting with { Revision = revision };
    }

    internal async Task<bool> CanRequestPoolAsync(string email, CancellationToken ct)
    {
        if (registeredExpiry is null) return false;
        await using var command = db.CreateCommand("""
            SELECT EXISTS (
                SELECT FROM pilot_consultants c LEFT JOIN pilot_pool_settings s ON s.singleton
                WHERE c.email=$1 AND c.status='active' AND
                  (SELECT count(*) FROM pilot_demos d
                    WHERE d.owner_email=c.email AND d.capacity_slot IS NOT NULL AND d.retired_at IS NULL)
                  < coalesce(c.demo_limit,s.default_limit,1)
            )
            """);
        command.Parameters.AddWithValue(email);
        return await command.ExecuteScalarAsync(ct) is true;
    }

    internal async Task<List<PoolConsultant>> ListPoolConsultantsAsync(CancellationToken ct)
    {
        await using var command = db.CreateCommand("""
            SELECT c.id,c.email,c.full_name,c.status,c.demo_limit,c.created_at,c.last_sign_in_at,
                (SELECT count(*)::int FROM pilot_demos d WHERE d.owner_email=c.email AND d.capacity_slot IS NOT NULL
                    AND d.retired_at IS NULL)
            FROM pilot_consultants c WHERE c.status <> 'unverified'
            ORDER BY (c.status='pending') DESC,c.full_name,c.email
            """);
        await using var row = await command.ExecuteReaderAsync(ct);
        var consultants = new List<PoolConsultant>();
        while (await row.ReadAsync(ct))
            consultants.Add(new(row.GetGuid(0),row.GetString(1),row.GetString(2),row.GetString(3),
                row.IsDBNull(4) ? null : row.GetInt32(4),row.GetDateTime(5),
                row.IsDBNull(6) ? null : row.GetDateTime(6),row.GetInt32(7)));
        return consultants;
    }

    internal async Task<bool> ChangeConsultantStatusAsync(Guid id, string status, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || status is not ("active" or "disabled")) return false;
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await LockPoolAsync(connection, transaction, ct);
        await using var command = new NpgsqlCommand("""
            WITH changed AS (
                UPDATE pilot_consultants SET status=$2,
                    session_hash=CASE WHEN $2='disabled' THEN NULL ELSE session_hash END,
                    session_until=CASE WHEN $2='disabled' THEN NULL ELSE session_until END
                WHERE id=$1 AND ((status='active' AND $2='disabled') OR (status='disabled' AND $2='active'))
                RETURNING email
            ), expiring AS (
                UPDATE pilot_expiry e SET expires_at=least(e.expires_at,statement_timestamp()),
                    due_at=least(e.due_at,statement_timestamp())
                FROM pilot_demos d JOIN changed c ON c.email=d.owner_email
                WHERE $2='disabled' AND d.id=e.demo_id AND d.capacity_slot IS NOT NULL
                    AND d.retired_at IS NULL AND e.phase='waiting'
            )
            INSERT INTO pilot_admin_activity(actor,action,subject)
            SELECT $3,CASE $2 WHEN 'disabled' THEN 'Consultant disabled' ELSE 'Consultant enabled' END,email FROM changed
            """, connection, transaction);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(status);
        command.Parameters.AddWithValue(actor);
        var changed = await command.ExecuteNonQueryAsync(ct) != 0;
        await transaction.CommitAsync(ct);
        return changed;
    }

    internal async Task<bool> SetConsultantLimitAsync(Guid id, int? limit, string actor, CancellationToken ct)
    {
        if (registeredExpiry is null || limit < 0 || limit > ConsultantCapacity.Registered.Length) return false;
        await using var connection = await db.OpenConnectionAsync(ct);
        await using var transaction = await connection.BeginTransactionAsync(ct);
        await LockPoolAsync(connection, transaction, ct);
        await using var command = new NpgsqlCommand("""
            WITH changed AS (
                UPDATE pilot_consultants SET demo_limit=$2
                WHERE id=$1 AND status IN ('active','disabled') AND demo_limit IS DISTINCT FROM $2 RETURNING email
            )
            INSERT INTO pilot_admin_activity(actor,action,subject,details)
            SELECT $3,'Consultant limit changed',email,coalesce($2::text,'Pool default') FROM changed
            """, connection, transaction);
        command.Parameters.AddWithValue(id);
        command.Parameters.AddWithValue(NpgsqlTypes.NpgsqlDbType.Integer, (object?)limit ?? DBNull.Value);
        command.Parameters.AddWithValue(actor);
        var changed = await command.ExecuteNonQueryAsync(ct) != 0;
        await transaction.CommitAsync(ct);
        return changed;
    }
}
