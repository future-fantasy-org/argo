using System.Security.Cryptography;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Argo.Core;

public enum RuntimeBundleSource
{
    Active,
    Previous,
    Bundled
}

public sealed record RuntimeBundleManifest(
    [property: JsonPropertyName("runtimeVersion")] string RuntimeVersion,
    [property: JsonPropertyName("dshVersion")] string DshVersion,
    [property: JsonPropertyName("minProtocolVersion")] string MinProtocolVersion = "1.0",
    [property: JsonPropertyName("maxProtocolVersion")] string MaxProtocolVersion = "1.x",
    [property: JsonPropertyName("hostProfile")] string HostProfile = "node",
    [property: JsonPropertyName("entry")] string Entry = "dist/launcher.js",
    [property: JsonPropertyName("sha256")] string Sha256 = "",
    [property: JsonPropertyName("signature")] string? Signature = null,
    [property: JsonPropertyName("publishedAt")] string? PublishedAt = null);

public sealed record RuntimeBundleResolution(
    RuntimeBundleSource Source,
    string RuntimeDirectory,
    string EntryPath,
    string RuntimeVersion,
    string DshVersion,
    string Sha256,
    RuntimeBundleManifest? Manifest = null);

/// <summary>
/// Two-tier upgradeable runtime resolver for Windows (argo-host-node):
/// 1. &lt;LocalAppData&gt;/Argo/runtime/active/ (verified against runtime-manifest.json + SHA-256)
/// 2. &lt;LocalAppData&gt;/Argo/runtime/previous/ (verified fallback)
/// 3. Bundled &lt;AppDir&gt;/runtime/
/// </summary>
public sealed class RuntimeBundleResolver
{
    public string RuntimeRootDirectory { get; }
    public string? BundledRuntimeDirectory { get; }
    public string DefaultEntryRelativePath { get; }
    public string BundledVersion { get; }
    public string BundledDshVersion { get; }

    public string ActiveDirectory => Path.Combine(RuntimeRootDirectory, "active");
    public string PreviousDirectory => Path.Combine(RuntimeRootDirectory, "previous");

    public RuntimeBundleResolver(
        string runtimeRootDirectory,
        string? bundledRuntimeDirectory,
        string defaultEntryRelativePath = "dist/launcher.js",
        string bundledVersion = "0.2.2",
        string bundledDshVersion = "0.3.0-rc.4")
    {
        RuntimeRootDirectory = runtimeRootDirectory;
        BundledRuntimeDirectory = bundledRuntimeDirectory;
        DefaultEntryRelativePath = defaultEntryRelativePath;
        BundledVersion = bundledVersion;
        BundledDshVersion = bundledDshVersion;
    }

    public static string ComputeSha256Hex(byte[] data)
    {
        var hash = SHA256.HashData(data);
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public RuntimeBundleResolution Resolve()
    {
        var active = LoadVerifiedSlot(ActiveDirectory, RuntimeBundleSource.Active);
        if (active is not null) return active;

        var previous = LoadVerifiedSlot(PreviousDirectory, RuntimeBundleSource.Previous);
        if (previous is not null) return previous;

        if (string.IsNullOrWhiteSpace(BundledRuntimeDirectory))
            throw new FileNotFoundException("Bundled runtime directory is not configured.");

        var entry = Path.Combine(BundledRuntimeDirectory, DefaultEntryRelativePath.Replace('/', Path.DirectorySeparatorChar));
        if (!File.Exists(entry))
            throw new FileNotFoundException($"Bundled runtime entry not found: {entry}");

        return new RuntimeBundleResolution(
            RuntimeBundleSource.Bundled,
            BundledRuntimeDirectory,
            entry,
            BundledVersion,
            BundledDshVersion,
            ComputeSha256Hex(File.ReadAllBytes(entry)));
    }

    public RuntimeBundleResolution StageAndActivate(byte[] entryBytes, RuntimeBundleManifest manifest)
    {
        if (!manifest.MinProtocolVersion.StartsWith("1.", StringComparison.Ordinal))
            throw new InvalidOperationException($"Incompatible runtime protocol version: {manifest.MinProtocolVersion}");

        var actualHash = ComputeSha256Hex(entryBytes);
        if (!string.Equals(actualHash, manifest.Sha256, StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException($"Runtime SHA-256 mismatch: expected {manifest.Sha256}, got {actualHash}");

        Directory.CreateDirectory(RuntimeRootDirectory);
        var staging = Path.Combine(RuntimeRootDirectory, $"staging-{Guid.NewGuid():N}"[..16]);
        Directory.CreateDirectory(staging);

        try
        {
            var entryPath = Path.Combine(staging, manifest.Entry.Replace('/', Path.DirectorySeparatorChar));
            var entryParent = Path.GetDirectoryName(entryPath);
            if (!string.IsNullOrEmpty(entryParent)) Directory.CreateDirectory(entryParent);
            File.WriteAllBytes(entryPath, entryBytes);
            File.WriteAllText(Path.Combine(staging, "runtime-manifest.json"), JsonSerializer.Serialize(manifest));

            if (Directory.Exists(ActiveDirectory))
            {
                if (Directory.Exists(PreviousDirectory)) Directory.Delete(PreviousDirectory, recursive: true);
                Directory.Move(ActiveDirectory, PreviousDirectory);
            }
            Directory.Move(staging, ActiveDirectory);
        }
        finally
        {
            if (Directory.Exists(staging)) Directory.Delete(staging, recursive: true);
        }

        return new RuntimeBundleResolution(
            RuntimeBundleSource.Active,
            ActiveDirectory,
            Path.Combine(ActiveDirectory, manifest.Entry.Replace('/', Path.DirectorySeparatorChar)),
            manifest.RuntimeVersion,
            manifest.DshVersion,
            actualHash,
            manifest);
    }

    public RuntimeBundleResolution Rollback()
    {
        if (Directory.Exists(ActiveDirectory)) Directory.Delete(ActiveDirectory, recursive: true);
        if (Directory.Exists(PreviousDirectory)) Directory.Move(PreviousDirectory, ActiveDirectory);
        return Resolve();
    }

    private static RuntimeBundleResolution? LoadVerifiedSlot(string dir, RuntimeBundleSource source)
    {
        var manifestPath = Path.Combine(dir, "runtime-manifest.json");
        if (!File.Exists(manifestPath)) return null;
        try
        {
            var manifest = JsonSerializer.Deserialize<RuntimeBundleManifest>(File.ReadAllText(manifestPath));
            if (manifest is null || !manifest.MinProtocolVersion.StartsWith("1.", StringComparison.Ordinal))
                return null;

            var entryPath = Path.Combine(dir, manifest.Entry.Replace('/', Path.DirectorySeparatorChar));
            if (!File.Exists(entryPath)) return null;

            var actualHash = ComputeSha256Hex(File.ReadAllBytes(entryPath));
            if (!string.Equals(actualHash, manifest.Sha256, StringComparison.OrdinalIgnoreCase))
                return null;

            return new RuntimeBundleResolution(
                source,
                dir,
                entryPath,
                manifest.RuntimeVersion,
                manifest.DshVersion,
                actualHash,
                manifest);
        }
        catch
        {
            return null;
        }
    }
}
