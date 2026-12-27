package com.futurefantasy.argo.data

import com.google.gson.Gson
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID

enum class RuntimeBundleSource(val wireValue: String) {
    ACTIVE("active"),
    PREVIOUS("previous"),
    BUNDLED("bundled"),
}

data class RuntimeBundleManifest(
    val runtimeVersion: String,
    val dshVersion: String,
    val minProtocolVersion: String = "1.0",
    val maxProtocolVersion: String = "1.x",
    val hostProfile: String = "embedded",
    val entry: String = "argo-embedded.js",
    val sha256: String,
    val signature: String? = null,
    val publishedAt: String? = null,
)

data class RuntimeBundleResolution(
    val source: RuntimeBundleSource,
    val bundleFile: File?,
    val bundledAssetName: String?,
    val runtimeVersion: String,
    val dshVersion: String,
    val sha256: String,
    val manifest: RuntimeBundleManifest? = null,
)

/**
 * Two-tier upgradeable runtime loader with SHA-256 verification and automatic rollback:
 * 1. `<runtimeRootDir>/active/` (verified against `runtime-manifest.json`)
 * 2. `<runtimeRootDir>/previous/` (verified fallback)
 * 3. Bundled APK asset (`assets/argo-embedded.js`)
 */
class RuntimeBundleResolver(
    val runtimeRootDir: File,
    val bundledAssetName: String = "argo-embedded.js",
    val bundledVersion: String = "0.2.2",
    val bundledDshVersion: String = "0.3.0-rc.4",
    private val bundledReader: (() -> ByteArray)? = null,
) {
    private val gson = Gson()

    val activeDir: File get() = File(runtimeRootDir, "active")
    val previousDir: File get() = File(runtimeRootDir, "previous")

    fun resolve(): RuntimeBundleResolution {
        loadVerifiedSlot(activeDir, RuntimeBundleSource.ACTIVE)?.let { return it }
        loadVerifiedSlot(previousDir, RuntimeBundleSource.PREVIOUS)?.let { return it }
        val bytes = bundledReader?.invoke()
            ?: throw IOException("Bundled runtime asset $bundledAssetName is unavailable")
        return RuntimeBundleResolution(
            source = RuntimeBundleSource.BUNDLED,
            bundleFile = null,
            bundledAssetName = bundledAssetName,
            runtimeVersion = bundledVersion,
            dshVersion = bundledDshVersion,
            sha256 = sha256Hex(bytes),
            manifest = null,
        )
    }

    fun stageAndActivate(bundleBytes: ByteArray, manifest: RuntimeBundleManifest): RuntimeBundleResolution {
        if (!manifest.minProtocolVersion.startsWith("1.")) {
            throw IllegalArgumentException("Incompatible runtime protocol version: ${manifest.minProtocolVersion}")
        }
        val actualHash = sha256Hex(bundleBytes)
        if (!actualHash.equals(manifest.sha256, ignoreCase = true)) {
            throw SecurityException("Runtime bundle SHA-256 mismatch: expected ${manifest.sha256}, got $actualHash")
        }

        runtimeRootDir.mkdirs()
        val staging = File(runtimeRootDir, "staging-${UUID.randomUUID().toString().take(8)}")
        staging.mkdirs()
        try {
            File(staging, manifest.entry).writeBytes(bundleBytes)
            File(staging, "runtime-manifest.json").writeText(gson.toJson(manifest), Charsets.UTF_8)

            if (activeDir.exists()) {
                if (previousDir.exists()) previousDir.deleteRecursively()
                if (!activeDir.renameTo(previousDir)) {
                    throw IOException("Failed to rotate active runtime to previous")
                }
            }
            if (!staging.renameTo(activeDir)) {
                throw IOException("Failed to activate staged runtime bundle")
            }
        } finally {
            if (staging.exists()) staging.deleteRecursively()
        }

        return RuntimeBundleResolution(
            source = RuntimeBundleSource.ACTIVE,
            bundleFile = File(activeDir, manifest.entry),
            bundledAssetName = null,
            runtimeVersion = manifest.runtimeVersion,
            dshVersion = manifest.dshVersion,
            sha256 = actualHash,
            manifest = manifest,
        )
    }

    fun rollback(): RuntimeBundleResolution {
        if (activeDir.exists()) activeDir.deleteRecursively()
        if (previousDir.exists()) {
            previousDir.renameTo(activeDir)
        }
        return resolve()
    }

    private fun loadVerifiedSlot(dir: File, source: RuntimeBundleSource): RuntimeBundleResolution? {
        val manifestFile = File(dir, "runtime-manifest.json")
        if (!manifestFile.isFile) return null
        val manifest = runCatching {
            gson.fromJson(manifestFile.readText(Charsets.UTF_8), RuntimeBundleManifest::class.java)
        }.getOrNull() ?: return null
        if (!manifest.minProtocolVersion.startsWith("1.")) return null
        val entryFile = File(dir, manifest.entry)
        if (!entryFile.isFile) return null
        val actualHash = sha256Hex(entryFile.readBytes())
        if (!actualHash.equals(manifest.sha256, ignoreCase = true)) return null
        return RuntimeBundleResolution(
            source = source,
            bundleFile = entryFile,
            bundledAssetName = null,
            runtimeVersion = manifest.runtimeVersion,
            dshVersion = manifest.dshVersion,
            sha256 = actualHash,
            manifest = manifest,
        )
    }

    companion object {
        fun sha256Hex(bytes: ByteArray): String {
            val digest = MessageDigest.getInstance("SHA-256").digest(bytes)
            return digest.joinToString("") { "%02x".format(it) }
        }
    }
}
