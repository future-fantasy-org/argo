package com.futurefantasy.argo.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class RuntimeHealthTest {
    @Test
    fun probeAppendsHealthPathToLocalOrSecureEndpoints() {
        for (endpoint in listOf(
            "http://10.0.2.2:4310",
            "http://127.0.0.1:4310",
            "http://localhost",
            "http://[::1]:4310",
            "https://runtime.example/argo",
        )) {
            assertEquals("$endpoint/v1/health", runtimeHealthUrl(" $endpoint// ")?.toString())
        }
    }

    @Test
    fun probeRejectsCredentialsInvalidUrlsAndRemoteCleartext() {
        for (endpoint in listOf(
            "", "localhost:4310", "http://no space", "file:///tmp/dsh", "https://host:65536",
            "https://name:pass@runtime.example", "https://runtime.example?token=x",
            "https://runtime.example/#key", "http://runtime.example", "http://10.0.2.2.example",
        )) {
            assertNull(endpoint, runtimeHealthUrl(endpoint))
        }
    }
}
