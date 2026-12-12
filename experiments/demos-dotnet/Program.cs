using Demos.Pilot;

if (args is ["--verify-engine-contract", var address])
{
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(30));
    await EngineContractProbe.RunAsync(new Uri(address), timeout.Token);
    return;
}

var builder = WebApplication.CreateBuilder(args);
builder.WebHost.ConfigureKestrel(server => server.ListenLocalhost(5080));
builder.Services.AddHealthChecks();

var app = builder.Build();
app.MapHealthChecks("/healthz");
await app.RunAsync();
