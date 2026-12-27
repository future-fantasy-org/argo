using System.Text.Json.Serialization;

namespace Argo.Core;

public enum RuntimeExecutionMode
{
    Embedded,
    Gateway
}

public readonly record struct RuntimeCallerTag(string RawValue)
{
    public static RuntimeCallerTag Kernel => new("kernel");
    public static RuntimeCallerTag Plugin(string pluginId) => new($"plugin:{pluginId}");
    public bool IsKernel => string.Equals(RawValue, "kernel", StringComparison.Ordinal);

    public static RuntimeCallerTag Parse(string? raw) =>
        !string.IsNullOrWhiteSpace(raw) && raw.StartsWith("plugin:", StringComparison.Ordinal)
            ? new RuntimeCallerTag(raw)
            : Kernel;
}

public sealed record RuntimeVersionInfo(
    [property: JsonPropertyName("runtimeVersion")] string RuntimeVersion,
    [property: JsonPropertyName("dshVersion")] string DshVersion,
    [property: JsonPropertyName("protocolVersion")] string ProtocolVersion,
    [property: JsonPropertyName("hostProfile")] string HostProfile,
    [property: JsonPropertyName("bundleSource")] string BundleSource,
    [property: JsonPropertyName("activeSha256")] string? ActiveSha256 = null,
    [property: JsonPropertyName("capabilities")] List<string>? Capabilities = null);

public sealed record RuntimePluginRecord(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("version")] string Version,
    [property: JsonPropertyName("kind")] string Kind,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("enabled")] bool Enabled);

public sealed record RuntimeMcpServerRecord(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("name")] string Name,
    [property: JsonPropertyName("transport")] string Transport,
    [property: JsonPropertyName("url")] string? Url,
    [property: JsonPropertyName("enabled")] bool Enabled,
    [property: JsonPropertyName("connected")] bool Connected,
    [property: JsonPropertyName("toolNames")] List<string>? ToolNames);

/// <summary>
/// Unified runtime transport abstraction shared by Windows Node sidecar (argo-host-node)
/// and future embedded / remote transports.
/// </summary>
public interface IArgoRuntimeTransport
{
    RuntimeExecutionMode Mode { get; }
    Task<DshHealthResponse?> HealthAsync(CancellationToken ct = default);
    Task<RuntimeVersionInfo> GetVersionInfoAsync(CancellationToken ct = default);
    Task<IReadOnlyList<RuntimePluginRecord>> ListPluginsAsync(CancellationToken ct = default);
    Task<IReadOnlyList<RuntimeMcpServerRecord>> ListMcpServersAsync(CancellationToken ct = default);
}
