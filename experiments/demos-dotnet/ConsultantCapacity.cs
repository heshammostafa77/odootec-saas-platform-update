namespace Demos.Pilot;

internal sealed record ConsultantSlot(string Name, Guid OrderId)
{
    internal string Host(string clusterNamespace) => $"odoo-{Name}.{clusterNamespace}.svc.cluster.local";
}

internal sealed record RegisteredExpiryPolicy(int LifetimeSeconds, int GraceSeconds);

internal static class ConsultantCapacity
{
    internal static readonly ConsultantSlot[] Registered =
    [
        new("c", new("1fcfb233-4871-4ee0-b986-19b2172b57c3")),
        new("d", new("d1d728cc-4e98-45e3-8bfa-adc450aa6f6e"))
    ];

    internal const string PreviewNamespace = "erpunity-consultant-capacity";

    internal static RegisteredExpiryPolicy? ExpiryPolicy()
    {
        if (Environment.GetEnvironmentVariable("DemosEngine__RegisteredExpiry") != "1") return null;
        if (Namespace() != PreviewNamespace ||
            Environment.GetEnvironmentVariable("DEMOS_PILOT_CONSULTANT") != "1" ||
            !int.TryParse(Environment.GetEnvironmentVariable("DemosEngine__ExpirySeconds"), out var lifetime) ||
            !int.TryParse(Environment.GetEnvironmentVariable("DemosEngine__GraceSeconds"), out var grace) ||
            lifetime is < 30 or > 5184000 || grace is < 15 or > 2592000)
            throw new InvalidOperationException("Registered expiry is restricted to the disposable capacity preview.");
        return new(lifetime, grace);
    }

    internal static bool Enabled => Environment.GetEnvironmentVariable("DemosEngine__RegisteredCapacity") == "1";

    internal static string Namespace()
    {
        var value = Environment.GetEnvironmentVariable("DemosEngine__ConsultantNamespace") ?? "demos-consultant";
        return value is "demos-consultant" or PreviewNamespace
            ? value : throw new InvalidOperationException("Unknown consultant namespace.");
    }

    internal static ConsultantSlot? RegisteredSlot(Guid orderId) =>
        Registered.SingleOrDefault(slot => slot.OrderId == orderId);
}
