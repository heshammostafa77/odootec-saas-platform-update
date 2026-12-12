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
        await VerifyActivityAsync(database, ct);
        await VerifyPoolSettingsAsync(database, ct);
    }

    private static async Task VerifyActivityAsync(NpgsqlDataSource database, CancellationToken ct)
    {
        const string owner = "parity-activity@example.test";
        const string admin = "parity-admin@example.test";
        const string template = "demo:odoo-fixture@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        await using (var seed = database.CreateCommand("""
            INSERT INTO pilot_consultants(id,email,full_name,password_hash,status)
            VALUES (gen_random_uuid(),'parity-activity@example.test','Activity fixture','unused','active')
            """))
            await seed.ExecuteNonQueryAsync(ct);

        var queue = new DemoQueue(database, consultant: true, registeredExpiry: new(3600, 900));
        Require(await queue.EnqueueRegisteredAsync(owner, template, ct), "Approved consultant order rejected");
        var claim = await queue.ClaimAsync(ct) ?? throw new InvalidOperationException("Demo claim missing");
        var id = claim.Order.Id;
        await queue.FinishAsync(claim, "ready", "odoo-c.test", 0, ct);
        var expiry = await queue.FindExpiryAsync(id, ct) ?? throw new InvalidOperationException("Expiry missing");
        var request = new AdminExtension(Guid.NewGuid(), 2);
        Require(await queue.ExtendRunningAsync(id, request, admin, ct), "Ready extension rejected");
        Require(await queue.ExtendRunningAsync(id, request, admin, ct), "Extension replay rejected");
        Require(!await queue.ExtendRunningAsync(id, request with { Days = 3 }, admin, ct), "Changed replay accepted");
        var moved = (await queue.FindExpiryAsync(id, ct))!;
        Require(moved.ExpiresAt == expiry.ExpiresAt.AddDays(2), "Extension replay moved the deadline again");

        await using (var sent = database.CreateCommand("""
            INSERT INTO pilot_expiry_notices(demo_id,expires_at,attempts,sent_at)
            VALUES($1,$2,1,statement_timestamp())
            """))
        {
            sent.Parameters.AddWithValue(id);
            sent.Parameters.AddWithValue(moved.ExpiresAt);
            await sent.ExecuteNonQueryAsync(ct);
        }
        var metadata = (await queue.ReadDemoInfoAsync([id], ct))[id];
        Require(metadata.CreatedAt.HasValue && metadata.ReadyAt >= metadata.CreatedAt,
            "Created or ready timestamp missing");
        await queue.RecordEngineHealthAsync(true, ct);
        Require((await queue.ReadAdministratorCountsAsync(ct)).Engine == "Connected", "Engine status missing");

        await queue.MigrateAsync();
        var (first, cursor) = await queue.ReadActivityAsync(null, 2, ct);
        Require(cursor.HasValue && first.Count == 2, "Missing activity page cursor");
        var (older, _) = await queue.ReadActivityAsync(cursor, 100, ct);
        Require(!older.Any(x => first.Any(y => y.Id == x.Id)), "Activity pages overlap");
        var events = first.Concat(older).Where(x => x.Subject == id.ToString()).ToArray();
        Require(events.Count(e => e.Action == "Expiry warning sent") == 1, "Notice backfill duplicated a live event");
        Require(events.Count(e => e.Action == "Administrator extended demo" && e.Actor == admin) == 1,
            "Extension replay duplicated an event or lost the actor");
        Require(events.Any(e => e.Action == "Demo requested" && e.Actor == owner)
            && events.Any(e => e.Action == "Demo ready" && e.Actor is null), "Lifecycle activity missing");
        await using (var suspend = database.CreateCommand("""
            UPDATE pilot_expiry SET phase='suspended',suspended_at=statement_timestamp(),
                delete_after=statement_timestamp() + interval '15 minutes' WHERE demo_id=$1
            """))
        {
            suspend.Parameters.AddWithValue(id);
            await suspend.ExecuteNonQueryAsync(ct);
        }
        var recovery = new AdminExtension(Guid.NewGuid(), 1);
        Require(await queue.RestartExpiredDemoAsync(id, recovery, ct, admin) is { Action: "resume" },
            "Restart from grace rejected");
        Require(await queue.RestartExpiredDemoAsync(id, recovery, ct, admin) is not null,
            "Restart replay rejected");
        var (afterRecovery, _) = await queue.ReadActivityAsync(null, 100, ct);
        Require(afterRecovery.Count(e => e.Subject == id.ToString() && e.Action == "Extend and restart requested"
            && e.Actor == admin) == 1, "Restart replay duplicated an event or lost the actor");
        Require(afterRecovery.Any(e => e.Subject == id.ToString() && e.Action == "Demo stopped at expiry" && e.Actor is null),
            "Automatic expiry was not recorded as a system event");
        var recovered = await queue.ClaimLifecycleAsync(ct) ?? throw new InvalidOperationException("Missing resume claim");
        await queue.FinishLifecycleAsync(recovered.Operation, "ready", 0, ct);
        var sessions = new AdministratorSessionStore(database);
        var adminSession = Guid.NewGuid();
        Require(await sessions.TryStartAsync(admin, adminSession, 200, ct), "Missing admin session");
        var grant = await queue.IssueOdooGrantAsync(id, admin, adminSession, admin, ct)
            ?? throw new InvalidOperationException("Ready Odoo login was rejected");
        Require(await queue.ReadOdooGrantAsync(grant, "d", true, ct) is null, "Wrong slot redeemed the grant");
        Require(await queue.ReadOdooGrantAsync(grant, "c", false, ct) is null, "Unused grant allowed Odoo access");
        var redemptions = await Task.WhenAll(
            queue.ReadOdooGrantAsync(grant, "c", true, ct), queue.ReadOdooGrantAsync(grant, "c", true, ct));
        Require(redemptions.Count(result => result == id) == 1, "Grant was not single-use under contention");
        Require(await queue.ReadOdooGrantAsync(grant, "c", false, ct) == id, "Redeemed grant denied the same order");
        Require(!await queue.DeleteDemoAsync(OdooEngine.ConsultantAId, admin, ct), "Fixed slot admitted to manual cleanup");
        Require(await queue.DeleteDemoAsync(id, admin, ct), "Manual cleanup not admitted");
        Require(await queue.DeleteDemoAsync(id, admin, ct), "Manual cleanup replay lost the existing request");
        Require(await queue.ReadOdooGrantAsync(grant, "c", false, ct) is null, "Cleanup did not revoke Odoo access");
        var manual = await queue.ReadDemoDiagnosticsAsync(id, ct);
        Require(manual is { ManualRemoval: true, ProvisioningStatus: "ready" }, "Cleanup diagnostics missing");
        Require((await queue.ReadActivityAsync(null, 100, ct)).Events.Count(e => e.Subject == id.ToString()
            && e.Action == "Manual deletion requested") == 1, "Manual cleanup replay duplicated Activity");
        Console.WriteLine("PASS  Real activity, extension replay, single-use Odoo grants, and fixed-slot deletion denial");
    }

    private static async Task VerifyPoolSettingsAsync(NpgsqlDataSource database, CancellationToken ct)
    {
        const string owner = "settings-owner@example.test";
        const string admin = "settings-admin@example.test";
        const string template = "demo:odoo-fixture@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        var account = Guid.NewGuid();
        await using (var setup = database.CreateCommand("""
            WITH retired AS (UPDATE pilot_demos SET retired_at=statement_timestamp() WHERE capacity_slot IS NOT NULL)
            INSERT INTO pilot_consultants(id,email,full_name,password_hash,status)
            VALUES ($1,'settings-owner@example.test','=RISK','unused','active')
            """))
        {
            setup.Parameters.AddWithValue(account);
            await setup.ExecuteNonQueryAsync(ct);
        }

        var queue = new DemoQueue(database, consultant: true, registeredExpiry: new(3600, 900));
        var defaults = await queue.ReadPoolSettingsAsync("example.test", 60, ct);
        Require(defaults.Revision == Guid.Empty && defaults.PoolCap == 2 && defaults.DefaultLimit == 1,
            "Legacy pool defaults were not preserved");
        var policy = defaults with { PoolCap = 1, LifetimeSeconds = 7200, GraceSeconds = 180, WarningSeconds = 120,
            ExtensionDays = 3, ExtensionsAllowed = 2, AllowedDomain = "changed.test" };
        var saved = await queue.SavePoolSettingsAsync(policy, admin, ct) ?? throw new InvalidOperationException("Policy save failed");
        Require(await queue.SavePoolSettingsAsync(policy, admin, ct) is null, "Stale settings revision was accepted");
        Require(!((saved with { WarningSeconds = 9000 }).IsValid()), "A warning after expiry was accepted");
        Require(await queue.SetConsultantLimitAsync(account, 0, admin, ct), "Zero override failed");
        Require(!await queue.EnqueueRegisteredAsync(owner, template, ct, Guid.NewGuid()), "Zero override was bypassed");
        Require(await queue.SetConsultantLimitAsync(account, 2, admin, ct), "Two-demo override failed");

        var firstRequest = Guid.NewGuid();
        Require(await queue.EnqueueRegisteredAsync(owner, template, ct, firstRequest), "Pool request rejected");
        Require(await queue.EnqueueRegisteredAsync(owner, template, ct, firstRequest), "Pool replay rejected");
        Require(!await queue.EnqueueRegisteredAsync(owner, template, ct, Guid.NewGuid()), "Pool cap was bypassed");
        var raised = await queue.SavePoolSettingsAsync(saved with { PoolCap = 2, LifetimeSeconds = 9000,
            WarningSeconds = 300, GraceSeconds = 240, ExtensionsAllowed = 0 }, admin, ct)
            ?? throw new InvalidOperationException("Pool cap update failed");
        Require(raised.AllowedDomain == "changed.test", "Updated signup domain was lost");
        Require(await queue.EnqueueRegisteredAsync(owner, template, ct, Guid.NewGuid()), "Second slot was unavailable");
        Require((await queue.ListRegisteredAsync(owner, ct)).Length == 2, "Expected two distinct orders");
        var accounts = new ConsultantAccounts(database);
        var session = new byte[] { 2, 4, 6, 8 };
        Require(await accounts.StartSessionAsync(account, session, ct), "Disposable consultant sign-in failed");
        var a = (await queue.ClaimAsync(ct))!;
        await queue.FinishAsync(a, "ready", "test.local", 0, ct);
        var b = (await queue.ClaimAsync(ct))!;
        await queue.FinishAsync(b, "ready", "test.local", 0, ct);
        var states = new[] { (await queue.FindExpiryAsync(a.Order.Id, ct))!, (await queue.FindExpiryAsync(b.Order.Id, ct))! };
        var before = states.Single(state => state.ExpiresAfterSeconds == 7200);
        var after = states.Single(state => state.ExpiresAfterSeconds == 9000);
        Require(before.GraceSeconds == 180 && after.GraceSeconds == 240, "Settings rewrote an allocated demo");
        Require(await queue.ExtendRegisteredExpiryAsync(owner, before.Id, 4, ct) is null, "Per-demo extension maximum bypassed");
        Require(await queue.ExtendRegisteredExpiryAsync(owner, before.Id, 3, ct) is not null &&
            await queue.ExtendRegisteredExpiryAsync(owner, before.Id, 1, ct) is not null &&
            await queue.ExtendRegisteredExpiryAsync(owner, before.Id, 1, ct) is null, "Per-demo extension count was not enforced");
        Require(await queue.ExtendRegisteredExpiryAsync(owner, after.Id, 1, ct) is null, "Disabled extensions were accepted");
        Require(await queue.ChangeConsultantStatusAsync(account, "disabled", admin, ct), "Disable rejected");
        Require(await accounts.GetSessionAsync(session, ct) is null, "Disabled consultant kept access");
        Require((await queue.FindExpiryAsync(before.Id, ct))!.ExpiresAt <= DateTime.UtcNow &&
            (await queue.FindExpiryAsync(after.Id, ct))!.ExpiresAt <= DateTime.UtcNow, "Disabled account did not enter expiry");
        Require(!await queue.EnqueueRegisteredAsync(owner, template, ct, firstRequest), "Disabled account replay was accepted");
        Require(await queue.ChangeConsultantStatusAsync(account, "active", admin, ct), "Enable rejected");
        Require(await accounts.GetSessionAsync(session, ct) is null, "Enable revived the previous session");

        var consultant = (await queue.ListPoolConsultantsAsync(ct)).Single(person => person.Id == account);
        Require(consultant is { Status: "active", DemoLimit: 2, DemosInUse: 2, LastSignInAt: not null }, "Roster values missing");
        Require(AdministratorPortal.CsvCell(" =SUM(1,2)") == "\"' =SUM(1,2)\"" &&
            AdministratorPortal.CsvCell("Name, with \"quotes\"") == "\"Name, with \"\"quotes\"\"\"", "Unsafe CSV cell");
        Console.WriteLine("PASS  Settings revisions, two-slot limits, expiry snapshots, disable/re-enable and spreadsheet safety");
    }

    private static void Require(bool condition, string error)
    {
        if (!condition) throw new InvalidOperationException(error);
    }
}
