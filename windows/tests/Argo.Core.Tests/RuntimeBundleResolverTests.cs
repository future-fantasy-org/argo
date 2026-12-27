using Argo.Core;
using Xunit;

namespace Argo.Core.Tests;

public sealed class RuntimeBundleResolverTests
{
    [Fact]
    public void ResolvesBundledActivatesVerifiedUpgradeAndRollsBack()
    {
        var root = Path.Combine(Path.GetTempPath(), $"argo-win-resolver-{Guid.NewGuid():N}");
        try
        {
            var bundledDir = Path.Combine(root, "bundled", "runtime");
            Directory.CreateDirectory(Path.Combine(bundledDir, "dist"));
            File.WriteAllText(Path.Combine(bundledDir, "dist", "launcher.js"), "console.log('bundled');");

            var resolver = new RuntimeBundleResolver(Path.Combine(root, "managed"), bundledDir);
            var initial = resolver.Resolve();
            Assert.Equal(RuntimeBundleSource.Bundled, initial.Source);

            var v2Bytes = "console.log('v2');"u8.ToArray();
            var v2Manifest = new RuntimeBundleManifest(
                "0.3.0",
                "0.3.1",
                Sha256: RuntimeBundleResolver.ComputeSha256Hex(v2Bytes));
            var active = resolver.StageAndActivate(v2Bytes, v2Manifest);
            Assert.Equal(RuntimeBundleSource.Active, active.Source);
            Assert.Equal("0.3.0", resolver.Resolve().RuntimeVersion);

            Assert.Throws<InvalidDataException>(() =>
                resolver.StageAndActivate(
                    "tampered"u8.ToArray(),
                    new RuntimeBundleManifest("0.4.0", "0.3.2", Sha256: "0000bad")));

            var rolled = resolver.Rollback();
            Assert.Equal(RuntimeBundleSource.Bundled, rolled.Source);
        }
        finally
        {
            if (Directory.Exists(root)) Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void CallerTagSeparatesKernelFromPlugins()
    {
        Assert.True(RuntimeCallerTag.Parse("kernel").IsKernel);
        Assert.False(RuntimeCallerTag.Parse("plugin:github").IsKernel);
        Assert.Equal("plugin:jira", RuntimeCallerTag.Plugin("jira").RawValue);
    }
}
