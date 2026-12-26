package com.dokkit.app.widgets

import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetQueueTest {

    @Test
    fun captureTextTidiesQuietlyAndNeverRejectsRealWords() {
        assertEquals("Call the glazier", CaptureText.tidy("  Call   the\nglazier \n"))
        assertEquals("Quote\nline two".replace("\n", " "), CaptureText.tidy("Quote\nline two"))
        assertNull(CaptureText.tidy("   \n\t  "))
        assertNull(CaptureText.tidy(null))
        val long = "x".repeat(700)
        val tidied = CaptureText.tidy(long)
        assertEquals(CaptureText.MAX_LENGTH, tidied?.length)
    }

    @Test
    fun queueRoundTripsThroughJson() {
        val queue = WidgetQueue(
            captures = listOf(QueuedCapture("id-1", "Call Ben", 1700000000000L, 4)),
            completions = listOf(QueuedCompletion("task-1", 1700000001000L)),
        )
        val encoded = WidgetQueueCodec.encode(queue)
        assertEquals(queue, WidgetQueueCodec.decode(encoded))
        assertEquals(2, queue.size)
        assertTrue(WidgetQueueCodec.decode("not json").isEmpty())
    }

    @Test
    fun snapshotRoundTripsThroughJson() {
        val snapshot = TodaySnapshot(
            signedIn = true,
            fetchedAtMillis = 1000L,
            tasks = listOf(WidgetTask("t1", "Chase quote", estimateMins = 15, orderIndex = 2, intendedTime = "09:30", pending = true)),
            totalOpenCount = 3,
            nextMeeting = WidgetMeeting("m1", "Supplier", 5000L, 30, "call", "scheduled", null, "manual"),
            maxOrderIndex = 7,
            queuedCount = 1,
            staleOffline = true,
        )
        assertEquals(snapshot, SnapshotCodec.decode(SnapshotCodec.encode(snapshot)))
        assertNull(SnapshotCodec.decode(null))
    }

    @Test
    fun sessionParsesFromWebPayloadAndDerivesUserFromJwt() {
        val payload = jwt("user-123")
        val session = WidgetSessions.fromJson(
            """{"access_token":"$payload","refresh_token":"refresh-1","expires_at":2000,"user_id":""}""",
        )
        assertNotNull(session)
        assertEquals("user-123", session!!.userId)
        assertEquals(2000L, session.expiresAtSeconds)
        assertTrue(session.needsRefresh(1950))
        assertTrue(!session.needsRefresh(1800))
        assertNull(WidgetSessions.fromJson("""{"access_token":"a"}"""))
    }

    @Test
    fun newerSessionWinsButAnotherAccountAlwaysReplaces() {
        val old = WidgetSession("a", "r1", 1000, "user-1")
        val newer = WidgetSession("b", "r2", 2000, "user-1")
        val stale = WidgetSession("c", "r3", 500, "user-1")
        val other = WidgetSession("d", "r4", 1500, "user-2")
        assertEquals(newer, WidgetSessions.choose(old, newer))
        assertEquals(old, WidgetSessions.choose(old, stale))
        assertEquals(other, WidgetSessions.choose(old, other))
        assertEquals(old, WidgetSessions.choose(old, null))
        assertEquals(newer, WidgetSessions.choose(null, newer))
    }

    @Test
    fun refreshResponseBuildsTheRotatedSession() {
        val fallback = WidgetSession("old", "refresh-old", 1000, "user-1")
        val next = WidgetSessions.fromRefreshResponse(
            """{"access_token":"${jwt("user-1")}","refresh_token":"refresh-new","expires_in":3600,"user":{"id":"user-1"}}""",
            fallback,
            nowSeconds = 2000,
        )
        assertNotNull(next)
        assertEquals("refresh-new", next!!.refreshToken)
        assertEquals(5600L, next.expiresAtSeconds)
        assertNull(WidgetSessions.fromRefreshResponse("{}", fallback, 2000))
    }

    @Test
    fun onlyUuidTaskIdsCanBeCheckedOff() {
        assertTrue(WidgetIntents.isTaskId("11111111-1111-4111-8111-111111111111"))
        assertFalse(WidgetIntents.isTaskId("pending-capture"))
        assertFalse(WidgetIntents.isTaskId(""))
        assertFalse(WidgetIntents.isTaskId(null))
    }

    private fun jwt(subject: String): String {
        val header = Base64.getUrlEncoder().withoutPadding().encodeToString("{\"alg\":\"HS256\"}".toByteArray())
        val payload = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("{\"sub\":\"$subject\",\"exp\":9999999999}".toByteArray())
        return "$header.$payload.signature"
    }
}
