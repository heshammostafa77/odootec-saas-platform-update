using Npgsql;

namespace Demos.Pilot;

internal sealed class AdministratorHealthWorker(DemoQueue queue, ILogger<AdministratorHealthWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var http = PilotEngine.ReadConfig().Connect();
        http.Timeout = TimeSpan.FromSeconds(3);
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(15));
        do
        {
            var reachable = false;
            try
            {
                using var response = await http.GetAsync("healthz", stoppingToken);
                reachable = response.IsSuccessStatusCode;
            }
            catch (HttpRequestException) { }
            catch (OperationCanceledException) when (!stoppingToken.IsCancellationRequested) { }

            try
            {
                await queue.RecordEngineHealthAsync(reachable, stoppingToken);
            }
            catch (NpgsqlException error) when (error.IsTransient)
            {
                logger.LogWarning("Availability check could not write to the Demos database.");
            }
        } while (await timer.WaitForNextTickAsync(stoppingToken));
    }
}
