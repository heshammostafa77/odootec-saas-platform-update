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

    internal const string PublicNamespace = "demos-consultant";
    internal const string PreviewNamespace = "erpunity-consultant-capacity";

    internal static RegisteredExpiryPolicy? ExpiryPolicy()
    {
        var mode = Environment.GetEnvironmentVariable("DemosEngine__RegisteredExpiry");
        if (mode is not ("1" or "public-pool")) return null;
        var expectedNamespace = mode == "public-pool" ? PublicNamespace : PreviewNamespace;
        if (Namespace() != expectedNamespace ||
            Environment.GetEnvironmentVariable("DEMOS_PILOT_CONSULTANT") != "1" ||
            !int.TryParse(Environment.GetEnvironmentVariable("DemosEngine__ExpirySeconds"), out var lifetime) ||
            !int.TryParse(Environment.GetEnvironmentVariable("DemosEngine__GraceSeconds"), out var grace) ||
            lifetime is < 30 or > 5184000 || grace is < 15 or > 2592000)
            throw new InvalidOperationException("Registered expiry requires the matching ERPUnity pool namespace and a valid expiry policy.");
        return new(lifetime, grace);
    }

    internal static bool PublicExpiryPool =>
        Environment.GetEnvironmentVariable("DemosEngine__RegisteredExpiry") == "public-pool";

    internal static bool Enabled => Environment.GetEnvironmentVariable("DemosEngine__RegisteredCapacity") == "1";

    internal static string Namespace()
    {
        var value = Environment.GetEnvironmentVariable("DemosEngine__ConsultantNamespace") ?? "demos-consultant";
        return value is "demos-consultant" or PreviewNamespace
            ? value : throw new InvalidOperationException("Unknown consultant namespace.");
    }

    internal static Guid NextOrder(ConsultantSlot slot) =>
        Guid.ParseExact(slot.Name + Guid.CreateVersion7().ToString("N")[1..], "N");

    internal static ConsultantSlot? RegisteredSlot(Guid orderId)
    {
        var key = orderId.ToString("N");
        return Registered.SingleOrDefault(slot => slot.OrderId == orderId ||
            (orderId.Version == 7 && key[0] == slot.Name[0]));
    }

    internal static bool IsNewerOrder(Guid candidate, Guid previous)
    {
        var slot = RegisteredSlot(candidate);
        if (slot is null || RegisteredSlot(previous) != slot || candidate.Version != 7) return false;
        // UUIDv7 puts the allocation timestamp before the random portion. An
        // older create replay may never reclaim a tombstoned generation.
        return previous == slot.OrderId || string.CompareOrdinal(
            candidate.ToString("N")[1..12], previous.ToString("N")[1..12]) > 0;
    }
}
