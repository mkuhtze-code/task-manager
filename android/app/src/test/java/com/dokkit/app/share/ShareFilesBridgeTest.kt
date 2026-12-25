package com.dokkit.app.share

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.file.Files
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ShareFilesBridgeTest {
    @Test
    fun listJsonCarriesNameTypeAndSizeForTheWebBridge() {
        val files = listOf(
            SharedAttachment(File("site.jpg"), "Site \"front\"\n.jpg", "image/jpeg", 2048L),
            SharedAttachment(File("quote.pdf"), "quote.pdf", "application/pdf", 4096L),
        )
        assertEquals(
            "[{\"name\":\"Site \\\"front\\\"\\n.jpg\",\"type\":\"image/jpeg\",\"size\":2048}," +
                "{\"name\":\"quote.pdf\",\"type\":\"application/pdf\",\"size\":4096}]",
            SharedFilesPayload.listJson(files),
        )
    }

    @Test
    fun readChunkReturnsBase64ForTheRequestedBytesOnly() {
        val file = Files.createTempFile("dokkit-share", ".bin").toFile()
        try {
            file.writeBytes(byteArrayOf(1, 2, 3, 4, 5))
            val encoded = SharedFilesPayload.readChunk(file, offset = 1, length = 2)
            assertEquals(listOf<Byte>(2, 3), Base64.getDecoder().decode(encoded).toList())
            assertEquals("", SharedFilesPayload.readChunk(file, offset = 9, length = 2))
            assertEquals("", SharedFilesPayload.readChunk(file, offset = 0, length = 0))
            assertEquals("", SharedFilesPayload.readChunk(null, offset = 0, length = 2))
        } finally {
            file.delete()
        }
    }

    @Test
    fun controllerDelegatesListAndChunks() {
        val file = Files.createTempFile("dokkit-share", ".pdf").toFile()
        try {
            file.writeBytes("pdf".toByteArray())
            val controller = ShareFilesBridgeController()
            controller.setFiles(
                listOf(SharedAttachment(file, "quote.pdf", "application/pdf", file.length())),
            )
            assertTrue(controller.listJson().contains("\"name\":\"quote.pdf\""))
            val decoded = Base64.getDecoder().decode(controller.readChunk(0, 0, 3))
            assertEquals("pdf", String(decoded))
            controller.clear()
            assertEquals("[]", controller.listJson())
        } finally {
            file.delete()
        }
    }

    @Test
    fun largeFileGuardRejectsOverTenMegabytesWithAFriendlyMessage() {
        assertFalse(ShareFilePolicy.isTooLarge(ShareFilePolicy.MAX_FILE_BYTES))
        assertTrue(ShareFilePolicy.isTooLarge(ShareFilePolicy.MAX_FILE_BYTES + 1))
        assertTrue(ShareFilePolicy.TOO_LARGE_MESSAGE.contains("Dokkit"))
        assertTrue(ShareFilePolicy.TOO_LARGE_MESSAGE.contains("10 MB"))
    }

    @Test
    fun copyBoundedKeepsFilesAtTheLimitAndRejectsLargerStreams() {
        val small = ByteArray(ShareFilePolicy.MAX_FILE_BYTES.toInt()) { 7 }
        val out = ByteArrayOutputStream()
        assertEquals(small.size.toLong(), ShareFilePolicy.copyBounded(ByteArrayInputStream(small), out))
        assertEquals(small.size, out.size())

        val over = ByteArray(ShareFilePolicy.MAX_FILE_BYTES.toInt() + 1) { 7 }
        assertNull(ShareFilePolicy.copyBounded(ByteArrayInputStream(over), ByteArrayOutputStream()))
    }
}
