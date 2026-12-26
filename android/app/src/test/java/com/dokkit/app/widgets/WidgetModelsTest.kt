package com.dokkit.app.widgets

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetModelsTest {

    private val zone = java.time.ZoneId.of("Pacific/Auckland")
    private val now = java.time.ZonedDateTime.of(2026, 12, 26, 10, 0, 0, 0, zone).toInstant().toEpochMilli()

    private fun task(
        id: String,
        text: String = "Task $id",
        status: String = "pending",
        estimateMins: Int = 0,
        dueToday: Boolean = false,
        orderIndex: Int = 0,
        createdAt: String = "2026-12-26T00:00:00Z",
        surfaceDate: String? = null,
        intendedTime: String? = null,
        pending: Boolean = false,
    ) = WidgetTask(id, text, status, estimateMins, dueToday, orderIndex, createdAt, surfaceDate, intendedTime, pending)

    private fun meeting(
        id: String,
        text: String = "Meeting $id",
        startAtMillis: Long? = null,
        durationMins: Int = 30,
        kind: String? = "call",
        status: String? = "scheduled",
        plannedDate: String? = null,
        source: String? = "manual",
    ) = WidgetMeeting(id, text, startAtMillis, durationMins, kind, status, plannedDate, source)

    @Test
    fun todayListKeepsVisibleOpenTasksAndSortsActiveThenDueThenOrder() {
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(
                task("a", orderIndex = 2),
                task("b", orderIndex = 1, dueToday = true),
                task("c", orderIndex = 0, status = "active"),
                task("done", status = "done", orderIndex = 0),
                task("later", surfaceDate = "2026-12-27", orderIndex = 0),
                task("yesterday", surfaceDate = "2026-12-25", orderIndex = 3),
                task("waiting", orderIndex = 4),
            ),
            meetings = emptyList(),
            nowMillis = now,
            zone = zone,
        )
        assertEquals(listOf("c", "b", "a", "yesterday", "waiting"), snapshot.tasks.map { it.id })
        assertEquals(5, snapshot.totalOpenCount)
        assertTrue(snapshot.signedIn)
        assertFalse(snapshot.staleOffline)
    }

    @Test
    fun pendingCompletionsHideTasksAndPendingCapturesShowOnTopOfCount() {
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(task("one", orderIndex = 1), task("two", orderIndex = 2)),
            meetings = emptyList(),
            nowMillis = now,
            zone = zone,
            pendingCompletions = setOf("one"),
            pendingCaptures = listOf(
                QueuedCapture("pending-capture", "Call the glazier", now, orderIndex = 3),
            ),
        )
        assertEquals(listOf("two", "pending-capture"), snapshot.tasks.map { it.id })
        assertEquals(2, snapshot.totalOpenCount)
        val capture = snapshot.tasks.last()
        assertTrue(capture.pending)
        assertEquals("2026-12-26", capture.surfaceDate)
        assertEquals(3, snapshot.maxOrderIndex)
        assertEquals(2, snapshot.queuedCount)
    }

    @Test
    fun meetingStateFollowsNowUpcomingPastAndDone() {
        val start = now + 30 * 60_000L
        val upcoming = meeting("upcoming", startAtMillis = start)
        val live = meeting("live", startAtMillis = now - 5 * 60_000L, durationMins = 30)
        val past = meeting("past", startAtMillis = now - 90 * 60_000L, durationMins = 30)
        val done = meeting("done", startAtMillis = now + 10 * 60_000L, status = "completed")
        assertEquals(MeetingTimeState.UPCOMING, MeetingRules.timeState(upcoming, now))
        assertEquals(MeetingTimeState.NOW, MeetingRules.timeState(live, now))
        assertEquals(MeetingTimeState.PAST, MeetingRules.timeState(past, now))
        assertEquals(MeetingTimeState.DONE, MeetingRules.timeState(done, now))
        assertEquals("Call", MeetingRules.kindLabel("call"))
        assertEquals("Booking", MeetingRules.kindLabel("booking"))
        assertEquals("Inspection", MeetingRules.kindLabel("inspection"))
    }

    @Test
    fun nextMeetingPrefersLiveAndUpcomingTodayThenNextWeekThenUntimed() {
        val laterToday = meeting("later", startAtMillis = now + 2 * 3600_000L)
        val live = meeting("live", startAtMillis = now - 5 * 60_000L, durationMins = 30)
        val past = meeting("past", startAtMillis = now - 5 * 3600_000L)
        val cancelled = meeting("cancelled", startAtMillis = now + 10 * 60_000L, status = "cancelled")
        val outlook = meeting("outlook", startAtMillis = now + 10 * 60_000L, source = "outlook")
        val todayUntimed = meeting("untimed", startAtMillis = null, plannedDate = "2026-12-26")
        assertEquals("live", MeetingRules.pickNextMeeting(listOf(past, laterToday, live, cancelled, outlook, todayUntimed), now, zone)?.id)

        val tomorrow = meeting("tomorrow", startAtMillis = now + 24 * 3600_000L, source = "manual")
        assertEquals("tomorrow", MeetingRules.pickNextMeeting(listOf(past, cancelled, tomorrow, todayUntimed), now, zone)?.id)
        assertEquals("untimed", MeetingRules.pickNextMeeting(listOf(past, cancelled, todayUntimed), now, zone)?.id)
        assertNull(MeetingRules.pickNextMeeting(listOf(past, cancelled), now, zone))
    }

    @Test
    fun meetingLabelsReadCalmly() {
        val live = meeting("live", startAtMillis = now - 5 * 60_000L, durationMins = 30)
        val soon = meeting("soon", startAtMillis = now + 40 * 60_000L)
        val tonight = meeting("tonight", startAtMillis = now + 5 * 3600_000L)
        val tomorrow = meeting("tomorrow", startAtMillis = now + 24 * 3600_000L, kind = "booking")
        assertEquals("Now", MeetingRules.timeLabel(live, now, zone))
        assertEquals("10:40a · in 40m", MeetingRules.timeLabel(soon, now, zone))
        assertEquals("3p · in 5h", MeetingRules.timeLabel(tonight, now, zone))
        assertTrue(MeetingRules.timeLabel(tomorrow, now, zone).startsWith("Tomorrow 10a"))
        assertEquals("Today · no fixed time", MeetingRules.timeLabel(meeting("u", plannedDate = "2026-12-26"), now, zone))
    }

    @Test
    fun refreshScheduleWakesAtMeetingOrMidnightBeforeFifteenMinutes() {
        val live = meeting("live", startAtMillis = now + 10 * 60_000L)
        val snapshot = TodaySnapshotBuilder.build(emptyList(), listOf(live), now, zone)
        val next = WidgetRefresh.nextAt(snapshot, now, zone)
        assertEquals(now + 10 * 60_000L, next)

        val quiet = TodaySnapshotBuilder.build(emptyList(), emptyList(), now, zone)
        assertEquals(now + 15 * 60_000L, WidgetRefresh.nextAt(quiet, now, zone))

        val late = java.time.ZonedDateTime.of(2026, 12, 26, 23, 55, 0, 0, zone).toInstant().toEpochMilli()
        val midnight = java.time.LocalDate.parse("2026-12-27").atStartOfDay(zone).toInstant().toEpochMilli()
        assertEquals(midnight, WidgetRefresh.nextAt(TodaySnapshotBuilder.build(emptyList(), emptyList(), late, zone), late, zone))

        val confirmation = WidgetConfirmation("Call", late)
        val withConfirm = WidgetRefresh.nextAt(quiet, late, zone, confirmation)
        assertEquals(late + WidgetRenderModelBuilder.CONFIRMATION_MS, withConfirm)
    }
}
