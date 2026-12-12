using Demos.Pilot;
using Npgsql;

internal static class AdministratorStoreCheck
{
    internal static async Task RunAsync()
    {
        const string fixture = "erpunity_admin_check";
        var connection = new NpgsqlConnectionStringBuilder(
            Environment.GetEnvironmentVariable("ERPUNITY_ADMIN_TEST_DATABASE") ??
            throw new InvalidOperationException("Missing administrator test database."));
        if (connection.Database != fixture || connection.Username != fixture || connection.Host != "127.0.0.1")
            throw new InvalidOperationException("Use the disposable, laptop-forwarded administrator test database.");
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
        var ct = timeout.Token;
        await using var database = NpgsqlDataSource.Create(connection.ConnectionString);
        await using var verify = database.CreateCommand("SELECT current_database()");
        if (!Equals(await verify.ExecuteScalarAsync(ct), fixture))
            throw new InvalidOperationException("Unexpected administrator test database.");

        var queue = new DemoQueue(database, consultant: true);
        await queue.MigrateAsync();
        await queue.MigrateAsync();
        var email = $"admin-{Guid.NewGuid():N}@example.test";
        var first = new AdministratorSessionStore(database);
        var restarted = new AdministratorSessionStore(database);
        var options = new[] { Guid.NewGuid(), Guid.NewGuid() };
        var outcomes = await Task.WhenAll(first.TryStartAsync(email, options[0], 100, ct),
            restarted.TryStartAsync(email, options[1], 100, ct));
        Require(outcomes.Count(outcome => outcome) == 1, "Two concurrent sign-ins accepted the same code");
        var winner = options[outcomes[0] ? 0 : 1];
        var loser = options[outcomes[0] ? 1 : 0];
        Require(await restarted.IsActiveAsync(email, winner, ct), "New store did not see the committed session");
        Require(!await restarted.IsActiveAsync(email, loser, ct), "Losing sign-in generated an active session");
        Require(!await restarted.TryStartAsync(email, loser, 99, ct), "Older code was accepted");
        Require(!await restarted.TryStartAsync(email, loser, 100, ct), "Code replay after store restart was accepted");
        Require(await restarted.TryStartAsync(email, loser, 101, ct), "New code could not replace the session");
        await first.RevokeAsync(email, winner, ct);
        Require(!await first.IsActiveAsync(email, winner, ct), "Previous session remained active");
        Require(await first.IsActiveAsync(email, loser, ct), "Previous session revoked a newer session");

        await restarted.RevokeAsync(email, loser, ct);
        Require(!await first.IsActiveAsync(email, loser, ct), "Revoked session remained active");
        Require(!await first.TryStartAsync(email, winner, 101, ct), "Sign-out reset authenticator replay state");

        Require(await first.TryStartAsync(email, winner, 102, ct), "Fresh code could not sign in after logout");
        await using var expire = database.CreateCommand("""
            UPDATE pilot_administrator_sessions SET expires_at = now() - interval '1 second'
            WHERE administrator_email = $1
            """);
        expire.Parameters.AddWithValue(email);
        await expire.ExecuteNonQueryAsync(ct);
        Require(!await restarted.IsActiveAsync(email, winner, ct), "Expired session remained active");
        Console.WriteLine("PASS  PostgreSQL migration, concurrent MFA replay fence, restart, rotation, logout and expiry");
        await ConsultantRegistrationCheck.RunAsync(database, ct);
    }

    private static void Require(bool condition, string error)
    {
        if (!condition) throw new InvalidOperationException(error);
    }
}
