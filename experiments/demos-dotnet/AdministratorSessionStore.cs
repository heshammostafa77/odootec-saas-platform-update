using Npgsql;

namespace Demos.Pilot;

internal interface IAdministratorSessionStore
{
    Task<bool> TryStartAsync(string email, Guid session, long authenticatorStep, CancellationToken ct);
    Task<bool> IsActiveAsync(string email, Guid session, CancellationToken ct);
    Task RevokeAsync(string email, Guid session, CancellationToken ct);
}

internal sealed class AdministratorSessionStore(NpgsqlDataSource database) : IAdministratorSessionStore
{
    internal const string Schema = """
        CREATE TABLE IF NOT EXISTS pilot_administrator_sessions (
            administrator_email text PRIMARY KEY,
            authenticator_step bigint NOT NULL CHECK (authenticator_step >= 0),
            active_session uuid,
            expires_at timestamptz,
            CHECK ((active_session IS NULL) = (expires_at IS NULL))
        );
        """;

    public async Task<bool> TryStartAsync(string email, Guid session, long authenticatorStep, CancellationToken ct)
    {
        await using var command = database.CreateCommand("""
            INSERT INTO pilot_administrator_sessions (administrator_email, authenticator_step, active_session, expires_at)
            VALUES ($1, $2, $3, now() + interval '20 minutes')
            ON CONFLICT (administrator_email) DO UPDATE
            SET authenticator_step = EXCLUDED.authenticator_step,
                active_session = EXCLUDED.active_session,
                expires_at = EXCLUDED.expires_at
            WHERE pilot_administrator_sessions.authenticator_step < EXCLUDED.authenticator_step
            """);
        command.Parameters.AddWithValue(email);
        command.Parameters.AddWithValue(authenticatorStep);
        command.Parameters.AddWithValue(session);
        return await command.ExecuteNonQueryAsync(ct) == 1;
    }

    public async Task<bool> IsActiveAsync(string email, Guid session, CancellationToken ct)
    {
        await using var command = database.CreateCommand("""
            SELECT EXISTS (
                SELECT 1 FROM pilot_administrator_sessions
                WHERE administrator_email = $1 AND active_session = $2 AND expires_at > now()
            )
            """);
        command.Parameters.AddWithValue(email);
        command.Parameters.AddWithValue(session);
        return await command.ExecuteScalarAsync(ct) is true;
    }

    public async Task RevokeAsync(string email, Guid session, CancellationToken ct)
    {
        await using var command = database.CreateCommand("""
            UPDATE pilot_administrator_sessions SET active_session = NULL, expires_at = NULL
            WHERE administrator_email = $1 AND active_session = $2
            """);
        command.Parameters.AddWithValue(email);
        command.Parameters.AddWithValue(session);
        await command.ExecuteNonQueryAsync(ct);
    }
}
