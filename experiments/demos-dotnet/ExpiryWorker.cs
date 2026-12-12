using System.Net;
using System.Text.Json;
using Npgsql;

namespace Demos.Pilot;

internal sealed class ExpiryWorker(DemoQueue queue, ILogger<ExpiryWorker> logger) : BackgroundService
{
    private readonly PilotEngine fixture = PilotEngine.ReadConfig(requireFixture: ConsultantCapacity.ExpiryPolicy() is null);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var http = fixture.Connect();
        var engine = new DemoEngineClient(http, fixture.Token);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (await queue.ClaimExpiryAsync(stoppingToken) is { } claim)
                    await ProcessAsync(engine, claim, stoppingToken);
                else
                    await Task.Delay(500, stoppingToken);
            }
            catch (NpgsqlException ex) when (ex.IsTransient)
            {
                logger.LogWarning("Pilot expiry database unavailable. Retrying in two seconds.");
                await Task.Delay(2000, stoppingToken);
            }
        }
    }

    private async Task ProcessAsync(DemoEngineClient engine, ExpiryClaim claim, CancellationToken ct)
    {
        const int maxAttempts = 180;
        var delay = 2;
        string next;
        try
        {
            next = claim.Attempts <= maxAttempts ? await AdvanceAsync(engine, claim, ct) : "failed";
        }
        catch (HttpRequestException ex) when (ex.StatusCode is null or HttpStatusCode.RequestTimeout
            or HttpStatusCode.TooManyRequests or >= HttpStatusCode.InternalServerError)
        {
            next = claim.Phase;
            delay = Math.Min(30, 2 * claim.Attempts);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            next = claim.Phase;
            delay = Math.Min(30, 2 * claim.Attempts);
        }
        catch (Exception ex) when (ex is HttpRequestException or InvalidDataException or JsonException)
        {
            next = "failed";
        }

        if (claim.Attempts >= maxAttempts && next != "deleted") next = "failed";
        await queue.FinishExpiryAsync(claim, next, delay, ct);
    }

    // Each lease performs one request. Lost POST acknowledgements replay the same desired state.
    private static async Task<string> AdvanceAsync(DemoEngineClient engine, ExpiryClaim claim, CancellationToken ct)
    {
        switch (claim.Phase)
        {
            case "waiting":
                await engine.SuspendAsync(claim.Id, ct);
                return "suspending";
            case "suspending":
                var demo = await engine.GetAsync(claim.Id, ct);
                return demo?.Host == claim.Host && demo.Status is "suspending" or "suspended"
                    ? demo.Status : "failed";
            case "removing":
                try
                {
                    await engine.RemoveFixtureAsync(claim.Id, claim.Host, ct);
                }
                catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
                {
                    // A replay after successful removal still needs both independent GET checks.
                }
                return "verifying-removal";
            case "verifying-removal":
            case "confirming-removal":
                var remaining = await engine.GetAsync(claim.Id, ct);
                if (remaining is null)
                    return claim.Phase == "confirming-removal" ? "deleted" : "confirming-removal";
                return remaining.Host == claim.Host && remaining.Status == "suspended"
                    ? "removing" : "failed";
            default:
                return "failed";
        }
    }
}
