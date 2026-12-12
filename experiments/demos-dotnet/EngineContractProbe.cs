using System.Net;

namespace Demos.Pilot;

internal static class EngineContractProbe
{
    public static async Task RunAsync(Uri address, CancellationToken cancellationToken)
    {
        if (address is not { Scheme: "http", Host: "127.0.0.1", PathAndQuery: "/", UserInfo: "", Fragment: "" })
            throw new ArgumentException("The contract probe requires the loopback test engine.");

        var token = Environment.GetEnvironmentVariable("DEMOS_PILOT_TEST_TOKEN")
            ?? throw new InvalidOperationException("The test engine token is missing.");
        using var handler = new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false };
        using var http = new HttpClient(handler)
        {
            BaseAddress = address,
            Timeout = Timeout.InfiniteTimeSpan
        };
        var engine = new DemoEngineClient(http, token);
        var template = $"demo:pilot@{new string('a', 40)}";
        var order = new DemoOrder(Guid.NewGuid(), template, "Synthetic Demo", "pilot@example.test", "pilot-demo");

        try
        {
            await engine.CreateAsync(order, cancellationToken);
            throw new InvalidOperationException("Expected the fake engine to drop the first create response.");
        }
        catch (HttpRequestException exception) when (exception.StatusCode == HttpStatusCode.BadGateway)
        {
            // Retry the same order and idempotency key after the fake engine stored it.
        }

        var queued = await engine.CreateAsync(order, cancellationToken);
        var ready = await engine.GetAsync(order.Id, cancellationToken);
        if (queued.Status != "queued" || ready is not { Status: "ready", Host: { } host })
            throw new InvalidOperationException("The test demo did not reach ready.");

        await engine.SuspendAsync(order.Id, cancellationToken);
        await engine.RemoveAsync(order.Id, host, cancellationToken);
        if (await engine.GetAsync(order.Id, cancellationToken) is not null)
            throw new InvalidOperationException("The test demo was not removed.");

        Console.WriteLine("PASS: lost create response, retry, ready, suspend, remove, and final 404");
    }
}
