using System.Net;
using System.Text.Json;
using Npgsql;

namespace Demos.Pilot;

internal sealed class DemoWorker(DemoQueue queue, ILogger<DemoWorker> logger) : BackgroundService
{
    private const string FakeEngine = "http://fake-engine.demos-pilot.svc.cluster.local:8080/";
    private const string OdooEngine = "http://odoo-engine.demos-pilot.svc.cluster.local:8080/";
    private readonly (Uri Address, string Token) engineConfig = ReadConfig();

    private static (Uri, string) ReadConfig()
    {
        var token = Environment.GetEnvironmentVariable("DemosEngine__Token");
        var address = Environment.GetEnvironmentVariable("DemosEngine__BaseUrl");
        if (address is not (FakeEngine or OdooEngine) ||
            string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("The pilot requires an isolated pilot engine and token.");

        return (new Uri(address), token);
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var http = new HttpClient(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false })
        {
            BaseAddress = engineConfig.Address,
            MaxResponseContentBufferSize = 16 * 1024
        };
        var engine = new DemoEngineClient(http, engineConfig.Token);
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (await queue.ClaimAsync(stoppingToken) is { } claim)
                    await ProcessAsync(engine, claim, stoppingToken);
                else
                    await Task.Delay(500, stoppingToken);
            }
            catch (NpgsqlException ex) when (ex.IsTransient)
            {
                logger.LogWarning("Pilot database unavailable. Retrying in two seconds.");
                await Task.Delay(2000, stoppingToken);
            }
        }
    }

    private async Task ProcessAsync(DemoEngineClient engine, Claim claim, CancellationToken ct)
    {
        EngineDemo? demo;
        try
        {
            demo = claim.Status == "queued"
                ? await engine.CreateAsync(claim.Order, ct)
                : await engine.GetAsync(claim.Order.Id, ct);
        }
        catch (HttpRequestException ex) when (ex.StatusCode is null or HttpStatusCode.RequestTimeout
            or HttpStatusCode.TooManyRequests or >= HttpStatusCode.InternalServerError)
        {
            await RetryAsync(claim, ct);
            return;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            await RetryAsync(claim, ct);
            return;
        }
        catch (Exception ex) when (ex is HttpRequestException or InvalidDataException or JsonException)
        {
            // Rejected requests (including 409/422) and invalid replies are terminal.
            demo = null;
        }

        var status = demo?.Status switch
        {
            "queued" or "provisioning" => "provisioning",
            "ready" => "ready",
            _ => "failed"
        };
        await queue.FinishAsync(claim, status, status == "ready" ? demo!.Host : null, 1, ct);
    }

    private Task RetryAsync(Claim claim, CancellationToken ct) =>
        queue.FinishAsync(claim, claim.Status, null, 1 << Math.Min(claim.Attempt, 5), ct);
}
