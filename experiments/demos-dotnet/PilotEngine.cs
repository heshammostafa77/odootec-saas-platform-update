namespace Demos.Pilot;

internal sealed record PilotEngine(Uri Address, string Token)
{
    private const string FakeEngine = "http://fake-engine.demos-pilot.svc.cluster.local:8080/";
    private const string OdooEngine = "http://odoo-engine.demos-pilot.svc.cluster.local:8080/";
    private const string ConsultantEngine = "http://odoo-engine.demos-consultant.svc.cluster.local:8080/";
    private const string NextEngine = "http://odoo-engine.demos-next.svc.cluster.local:8080/";
    private const string BrowserEngine = "http://odoo-engine.demos-browser.svc.cluster.local:8080/";
    private const string ExpiryEngine = "http://expiry-engine.demos-expiry.svc.cluster.local:8080/";

    public static PilotEngine ReadConfig(bool requireFixture = false)
    {
        var token = Environment.GetEnvironmentVariable("DemosEngine__Token");
        var address = Environment.GetEnvironmentVariable("DemosEngine__BaseUrl");
        var fixture = Environment.GetEnvironmentVariable("DEMOS_PILOT_EXPIRY_FIXTURE") == "1";
        var browser = Environment.GetEnvironmentVariable("DEMOS_PILOT_BROWSER") == "1";
        var nextPortal = Environment.GetEnvironmentVariable("DEMOS_PILOT_NEXT") == "1";
        var consultant = Environment.GetEnvironmentVariable("DEMOS_PILOT_CONSULTANT") == "1";
        var allowed = consultant ? !requireFixture && !fixture && !browser && !nextPortal && address == ConsultantEngine
            : nextPortal ? !requireFixture && !fixture && !browser && address == NextEngine
            : browser ? !requireFixture && !fixture && address == BrowserEngine
            : fixture
            ? address == ExpiryEngine || IsLocalFixture(address)
            : !requireFixture && address is FakeEngine or OdooEngine;
        if (!allowed || string.IsNullOrWhiteSpace(token))
            throw new InvalidOperationException("The pilot requires an isolated pilot engine and token.");

        return new PilotEngine(new Uri(address!), token);
    }

    private static bool IsLocalFixture(string? address) =>
        Environment.GetEnvironmentVariable("DEMOS_PILOT_FIXTURE_LOCAL") == "1" &&
        Uri.TryCreate(address, UriKind.Absolute, out var uri) && uri.Port > 1023 &&
        address == $"http://127.0.0.1:{uri.Port}/";

    public HttpClient Connect() => new(new SocketsHttpHandler { AllowAutoRedirect = false, UseProxy = false })
    {
        BaseAddress = Address,
        MaxResponseContentBufferSize = 16 * 1024
    };
}
