namespace Demos.Pilot;

internal sealed record ConsultantSlot(string Name, Guid OrderId)
{
    internal string Host(string clusterNamespace) => $"odoo-{Name}.{clusterNamespace}.svc.cluster.local";
}

internal static class ConsultantCapacity
{
    internal static readonly ConsultantSlot[] Registered =
    [
        new("c", new("1fcfb233-4871-4ee0-b986-19b2172b57c3")),
        new("d", new("d1d728cc-4e98-45e3-8bfa-adc450aa6f6e"))
    ];

    internal static bool Enabled => Environment.GetEnvironmentVariable("DemosEngine__RegisteredCapacity") == "1";

    internal static string Namespace()
    {
        var value = Environment.GetEnvironmentVariable("DemosEngine__ConsultantNamespace") ?? "demos-consultant";
        return value is "demos-consultant" or "erpunity-consultant-capacity"
            ? value : throw new InvalidOperationException("Unknown consultant namespace.");
    }

    internal static ConsultantSlot? RegisteredSlot(Guid orderId) =>
        Registered.SingleOrDefault(slot => slot.OrderId == orderId);
}
