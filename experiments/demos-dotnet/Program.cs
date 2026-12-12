using Demos.Pilot;
using Npgsql;
using Microsoft.AspNetCore.Identity;

if (args is ["--verify-engine-contract", var address])
{
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
    await EngineContractProbe.RunAsync(new Uri(address), timeout.Token);
    return;
}

if (args is ["--hash-administrator-password"])
{
    if (!Console.IsInputRedirected || Console.ReadLine() is not { Length: >= 16 and <= 256 } password)
        throw new InvalidOperationException("Supply a password of 16–256 characters over standard input.");
    Console.WriteLine(new PasswordHasher<string>().HashPassword("demos-administrator", password));
    return;
}

var cluster = Environment.GetEnvironmentVariable("DEMOS_PILOT_CLUSTER") == "1";
if (args is not [] && !(cluster && args is ["--worker" or "--migrate" or "--odoo-engine"]))
    throw new ArgumentException("Worker, migration and Odoo engine modes require DEMOS_PILOT_CLUSTER=1.");

var odooEngine = args is ["--odoo-engine"];
var expiryFixture = Environment.GetEnvironmentVariable("DEMOS_PILOT_EXPIRY_FIXTURE") == "1";
var browser = Environment.GetEnvironmentVariable("DEMOS_PILOT_BROWSER") == "1";
var nextPortal = Environment.GetEnvironmentVariable("DEMOS_PILOT_NEXT") == "1";
var consultant = Environment.GetEnvironmentVariable("DEMOS_PILOT_CONSULTANT") == "1";
if (consultant && (!cluster || expiryFixture || browser || nextPortal))
    throw new InvalidOperationException("Consultant mode requires its own cluster deployment.");
if (nextPortal && (!cluster || expiryFixture || browser))
    throw new InvalidOperationException("Next mode requires its own cluster deployment.");
if (browser && (!cluster || expiryFixture))
    throw new InvalidOperationException("Browser mode requires its own cluster deployment.");
var localFixture = Environment.GetEnvironmentVariable("DEMOS_PILOT_FIXTURE_LOCAL") == "1";
if (expiryFixture && (!cluster || odooEngine) || localFixture && !expiryFixture)
    throw new InvalidOperationException("Expiry fixtures require the isolated cluster API, worker or migration mode.");

var connectionString = cluster && !odooEngine
    ? Environment.GetEnvironmentVariable("ConnectionStrings__Demos")
        ?? throw new InvalidOperationException("Missing pilot database connection.")
    : null;
if (connectionString is not null &&
    (new NpgsqlConnectionStringBuilder(connectionString).Database == "demos_consultant") != consultant)
    throw new InvalidOperationException("Consultant mode requires a dedicated demos_consultant database.");
if (connectionString is not null &&
    (new NpgsqlConnectionStringBuilder(connectionString).Database == "demos_next") != nextPortal)
    throw new InvalidOperationException("Next mode requires a dedicated demos_next database.");
if (connectionString is not null &&
    (new NpgsqlConnectionStringBuilder(connectionString).Database == "demos_browser") != browser)
    throw new InvalidOperationException("Browser mode requires a dedicated demos_browser database.");
if (connectionString is not null &&
    (new NpgsqlConnectionStringBuilder(connectionString).Database == "demos_expiry") != expiryFixture)
    throw new InvalidOperationException("Expiry fixture mode and the demos_expiry database must be used together.");
await using var database = connectionString is null ? null : NpgsqlDataSource.Create(connectionString);
if (database is not null && (expiryFixture || browser || nextPortal || consultant))
{
    await using var check = database.CreateCommand("SELECT current_database()");
    if (!Equals(await check.ExecuteScalarAsync(), consultant ? "demos_consultant" : nextPortal ? "demos_next" : browser ? "demos_browser" : "demos_expiry"))
        throw new InvalidOperationException("Unexpected pilot database.");
}
var registeredExpiry = ConsultantCapacity.ExpiryPolicy();
var queue = database is null ? null : new DemoQueue(database, expiryFixture, consultant, registeredExpiry);

if (args is ["--migrate"])
{
    await queue!.MigrateAsync();
    return;
}

if (args is ["--worker"])
{
    var host = Host.CreateApplicationBuilder();
    host.Services.AddSingleton(queue!);
    host.Services.AddHostedService<DemoWorker>();
    if (consultant && registeredExpiry is not null) host.Services.AddHostedService<AdministratorHealthWorker>();
    if (expiryFixture || registeredExpiry is not null) host.Services.AddHostedService<ExpiryWorker>();
    if (registeredExpiry is not null &&
        ExpiryWarningSettings.Read(host.Configuration, registeredExpiry) is { } warningSettings)
    {
        host.Services.AddSingleton(warningSettings);
        host.Services.AddHostedService<ExpiryWarningWorker>();
    }
    await host.Build().RunAsync();
    return;
}

var builder = WebApplication.CreateBuilder();
builder.WebHost.ConfigureKestrel(server =>
{
    if (cluster)
    {
        server.Listen(localFixture ? System.Net.IPAddress.Loopback : System.Net.IPAddress.Any, 8080);
        server.Limits.MaxRequestBodySize = 16 * 1024;
    }
    else server.ListenLocalhost(5080);
});
builder.Services.AddHealthChecks();
if (consultant && !odooEngine && ConsultantCapacity.Enabled)
    builder.Services.AddSingleton<AdminOdooGateway>();
var administrator = AdministratorPortal.Configure(builder, consultant ? new AdministratorSessionStore(database!) : null);
var registration = ConsultantRegistration.Configure(builder, consultant ? new ConsultantAccounts(database!) : null);
if (registration is not null && administrator is null)
    throw new InvalidOperationException("Consultant registration requires the administrator review workflow.");
if (registration is not null)
{
    await using var check = database!.CreateCommand("SELECT 1 FROM pilot_consultants LIMIT 0");
    await check.ExecuteNonQueryAsync();
}

if (administrator is not null)
{
    await using var check = database!.CreateCommand("SELECT 1 FROM pilot_administrator_sessions LIMIT 0");
    await check.ExecuteNonQueryAsync();
}

var app = builder.Build();
app.MapHealthChecks("/healthz");
if (odooEngine)
{
    using var kubernetes = OdooEngine.CreateKubernetesClient();
    OdooEngine.FromEnvironment(kubernetes).MapEndpoints(app);
    await app.RunAsync();
    return;
}
if (consultant)
{
    ConsultantPortal.Map(app, queue!.FindOwnedAsync, queue!.EnqueueOwnedAsync, administrator, registration, queue);
    await app.RunAsync();
    return;
}
if (nextPortal)
{
    NextPortal.Map(app, queue!.FindAsync, queue!.EnqueueAsync);
    await app.RunAsync();
    return;
}
if (browser)
{
    BrowserPortal.Map(app, queue!.FindAsync, queue!.EnqueueAsync);
    await app.RunAsync();
    return;
}
if (queue is not null)
{
    app.MapPost("/api/pilot/demos", async Task<IResult> (PilotOrder order, CancellationToken ct) =>
    {
        if (!order.Valid() || expiryFixture && !order.Template.StartsWith("demo:expiry-pilot@", StringComparison.Ordinal)) return Results.BadRequest();
        if (!await queue.EnqueueAsync(order, ct)) return Results.Conflict();
        return Results.Accepted($"/api/pilot/demos/{order.Id}", new { order.Id });
    });
    if (expiryFixture)
    {
        const string expiry = "/api/pilot/demos/{id:guid}/expiry";
        app.MapPost(expiry, async Task<IResult> (Guid id, ExpiryRequest request, CancellationToken ct) =>
        {
            if (request.ExpiresAfterSeconds is < 1 or > 86400 || request.GraceSeconds is < 1 or > 86400)
                return Results.BadRequest();
            var (found, state) = await queue.ScheduleExpiryAsync(id, request, ct);
            if (!found) return Results.NotFound();
            if (state is null) return Results.Conflict();
            return Results.Accepted($"/api/pilot/demos/{id}/expiry", state);
        });
        app.MapGet(expiry, async Task<IResult> (Guid id, CancellationToken ct) =>
            await queue.FindExpiryAsync(id, ct) is { } state ? Results.Ok(state) : Results.NotFound());
    }
    const string lifecycle = "/api/pilot/demos/{id:guid}/lifecycle";
    app.MapPost(lifecycle, async Task<IResult> (Guid id, LifecycleRequest request, CancellationToken ct) =>
    {
        if (expiryFixture) return Results.Conflict();
        if (request.RequestId == Guid.Empty || request.Action is not ("suspend" or "resume"))
            return Results.BadRequest();
        var (found, operation) = await queue.EnqueueLifecycleAsync(id, request, ct);
        if (!found) return Results.NotFound();
        if (operation is null) return Results.Conflict();
        return Results.Accepted($"/api/pilot/demos/{id}/lifecycle/{request.RequestId}", operation);
    });
    app.MapGet(lifecycle + "/{requestId:guid}", async Task<IResult> (Guid id, Guid requestId, CancellationToken ct) =>
        await queue.FindLifecycleAsync(id, requestId, ct) is { } operation
            ? Results.Ok(operation) : Results.NotFound());
    app.MapGet("/api/pilot/demos/{id:guid}", async Task<IResult> (Guid id, CancellationToken ct) =>
        await queue.FindAsync(id, ct) is { } demo ? Results.Ok(demo) : Results.NotFound());
}
await app.RunAsync();
