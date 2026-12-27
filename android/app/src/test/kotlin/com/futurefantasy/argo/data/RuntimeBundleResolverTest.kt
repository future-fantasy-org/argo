package com.futurefantasy.argo.data

import java.io.File
import java.nio.file.Files
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RuntimeBundleResolverTest {
    @Test
    fun resolvesBundledThenActivatesVerifiedUpgradeAndRollsBack() {
        val root = Files.createTempDirectory("argo-android-resolver").toFile()
        try {
            val bundledBytes = "console.log('bundled');".toByteArray(Charsets.UTF_8)
            val resolver = RuntimeBundleResolver(
                runtimeRootDir = File(root, "runtime"),
                bundledAssetName = "argo-embedded.js",
                bundledReader = { bundledBytes },
            )

            val initial = resolver.resolve()
            assertEquals(RuntimeBundleSource.BUNDLED, initial.source)

            val v2Bytes = "console.log('v2');".toByteArray(Charsets.UTF_8)
            val v2Manifest = RuntimeBundleManifest(
                runtimeVersion = "0.3.0",
                dshVersion = "0.3.1",
                sha256 = RuntimeBundleResolver.sha256Hex(v2Bytes),
            )
            val activated = resolver.stageAndActivate(v2Bytes, v2Manifest)
            assertEquals(RuntimeBundleSource.ACTIVE, activated.source)
            assertEquals("0.3.0", activated.runtimeVersion)
            assertEquals(RuntimeBundleSource.ACTIVE, resolver.resolve().source)

            var rejected = false
            try {
                resolver.stageAndActivate(
                    "console.log('tampered');".toByteArray(Charsets.UTF_8),
                    RuntimeBundleManifest(runtimeVersion = "0.4.0", dshVersion = "0.3.2", sha256 = "0000bad"),
                )
            } catch (_: SecurityException) {
                rejected = true
            }
            assertTrue("Tampered bundle must be rejected", rejected)

            val rolled = resolver.rollback()
            assertEquals(RuntimeBundleSource.BUNDLED, rolled.source)
        } finally {
            root.deleteRecursively()
        }
    }

    @Test
    fun callerTagSeparatesKernelFromPlugins() {
        assertTrue(RuntimeCallerTag.fromRaw("kernel").isKernel)
        assertFalse(RuntimeCallerTag.fromRaw("plugin:com.example.tool").isKernel)
        assertEquals("plugin:github", RuntimeCallerTag.Plugin("github").rawValue)
    }
}
