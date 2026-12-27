package com.dokkit.app.widgets

import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DayRingRenderModelTest {
    private val zone = ZoneId.of("Pacific/Auckland")

    // Friday 25 Dec 2026, 10:00 local. Work window 08:00-16:00 leaves 360m.
    private val friday = ZonedDateTime.of(2026, 12, 25, 10, 0, 0, 0, zone).toInstant().toEpochMilli()
    private val settings = WidgetWorkSettings(workStart = "08:00", workEnd = "16:00", workDays = listOf(1, 2, 3, 4, 5))

    private fun snapshot(
        committedMins: Int,
        workdayLeftMins: Int,
        isWorkDay: Boolean = true,
    ) = TodaySnapshotBuilder.build(
        tasks = emptyList(),
        meetings = emptyList(),
        nowMillis = friday,
        zone = zone,
        workSettings = settings,
    ).copy(
        committedMins = committedMins,
        workdayLeftMins = workdayLeftMins,
        isWorkDay = isWorkDay,
    )

    @Test
    fun clearDayShowsZeroAndDayClear() {
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot(0, 360), friday, zone)
        assertTrue(model.signedIn)
        assertEquals(DayDialState.CLEAR, model.state)
        assertEquals("0%", model.headline)
        assertEquals("Day clear", model.stateLabel)
        assertEquals(0f, model.fillFraction, 0.0001f)
    }

    @Test
    fun availableDayShowsPercentAndRoom() {
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot(120, 360), friday, zone)
        assertEquals(DayDialState.AVAILABLE, model.state)
        assertEquals("33%", model.headline)
        assertEquals("4h room", model.stateLabel)
        assertEquals(33, model.percent)
        assertEquals(120f / 360f, model.fillFraction, 0.0001f)
    }

    @Test
    fun roomFormattingUsesHoursAndMinutes() {
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot(60, 320), friday, zone)
        assertEquals("4h 20m room", model.stateLabel)
        val minutes = WidgetRenderModelBuilder.buildDayRing(snapshot(60, 120), friday, zone)
        assertEquals("1h room", minutes.stateLabel)
        val halfHour = WidgetRenderModelBuilder.buildDayRing(snapshot(30, 75), friday, zone)
        assertEquals("45m room", halfHour.stateLabel)
    }

    @Test
    fun fullDayShowsFull() {
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot(360, 360), friday, zone)
        assertEquals(DayDialState.FULL, model.state)
        assertEquals("100%", model.headline)
        assertEquals("Full", model.stateLabel)
        assertEquals(100, model.percent)
        assertEquals(1f, model.fillFraction, 0.0001f)
    }

    @Test
    fun overDayShowsOverMins() {
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot(405, 360), friday, zone)
        assertEquals(DayDialState.OVER, model.state)
        assertEquals("45m over", model.stateLabel)
        assertEquals(100, model.percent)
        assertEquals(1f, model.fillFraction, 0.0001f)
        val longer = WidgetRenderModelBuilder.buildDayRing(snapshot(450, 360), friday, zone)
        assertEquals("1h 30m over", longer.stateLabel)
    }

    @Test
    fun endedDayShowsDayDone() {
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot(120, 0), friday, zone)
        assertEquals(DayDialState.ENDED, model.state)
        assertEquals("Done", model.headline)
        assertEquals("Day done", model.stateLabel)
        assertEquals(0f, model.fillFraction, 0.0001f)
    }

    @Test
    fun outsideDayShowsNotAWorkDay() {
        val model = WidgetRenderModelBuilder.buildDayRing(
            snapshot(120, 0, isWorkDay = false),
            friday,
            zone,
        )
        assertEquals(DayDialState.OUTSIDE, model.state)
        assertEquals("Off", model.headline)
        assertEquals("Not a work day", model.stateLabel)
        assertEquals(0f, model.fillFraction, 0.0001f)
    }

    @Test
    fun buildDayRingMatchesDeriveDayDialModelEdgeCases() {
        val over = DayDialMath.derive(405, 360, true)
        assertEquals(DayDialState.OVER, over.state)
        assertEquals(45, over.overMins)
        assertEquals(0, over.roomMins)
        assertEquals(100, over.percent)
        val clear = DayDialMath.derive(0, 360, true)
        assertEquals(360, clear.roomMins)
        assertEquals(0, clear.percent)
        val outside = DayDialMath.derive(500, 360, false)
        assertEquals(DayDialState.OUTSIDE, outside.state)
        assertEquals(0.0, outside.ratio, 0.0)
        assertEquals(0, outside.percent)
    }

    @Test
    fun nextFixedCommitmentLineWinsOverOpenTask() {
        val meetingStart = friday + 4 * 3600_000L // 14:00 local
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(WidgetTask("a", "Chase quote", estimateMins = 60, orderIndex = 1)),
            meetings = listOf(WidgetMeeting("m1", "Call Julian", meetingStart, 30, "call")),
            nowMillis = friday,
            zone = zone,
            workSettings = settings,
            calendarEvents = listOf(
                WidgetCalendarEvent("e1", "Site visit", friday + 5 * 3600_000L, friday + 6 * 3600_000L),
            ),
        )
        assertEquals("Call Julian", snapshot.nextFixedTitle)
        assertEquals(meetingStart, snapshot.nextFixedStartMillis)
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot, friday, zone)
        assertEquals("Next: Call Julian 2p", model.nextLine)
    }

    @Test
    fun nextOpenTaskIsTheFallbackLine() {
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(
                WidgetTask("a", "Chase quote", estimateMins = 60, orderIndex = 1),
                WidgetTask("b", "Book scaffold", estimateMins = 30, orderIndex = 2),
            ),
            meetings = emptyList(),
            nowMillis = friday,
            zone = zone,
            workSettings = settings,
        )
        assertNull(snapshot.nextFixedTitle)
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot, friday, zone)
        assertEquals("Chase quote", model.nextLine)
    }

    @Test
    fun noCommitmentAndNoOpenTaskMeansNoLine() {
        val snapshot = TodaySnapshotBuilder.build(
            tasks = emptyList(),
            meetings = emptyList(),
            nowMillis = friday,
            zone = zone,
            workSettings = settings,
        )
        assertNull(WidgetRenderModelBuilder.buildDayRing(snapshot, friday, zone).nextLine)
    }

    @Test
    fun signedOutShowsSignInPrompt() {
        val model = WidgetRenderModelBuilder.buildDayRing(TodaySnapshot(signedIn = false), friday, zone)
        assertFalse(model.signedIn)
        assertTrue(model.signInPrompt)
        assertEquals("Sign in to see your day.", model.stateLabel)
        assertEquals("", model.headline)
        assertNull(model.nextLine)
        assertNull(model.footerLine)
    }

    @Test
    fun staleOfflineUsesLastSnapshotWithOfflineHint() {
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(WidgetTask("a", "Chase quote", estimateMins = 60, orderIndex = 1)),
            meetings = emptyList(),
            nowMillis = friday,
            zone = zone,
            fetchedAtMillis = friday - 3600_000L,
            staleOffline = true,
            pendingCaptures = listOf(QueuedCapture("p1", "Call glazier", friday, 2)),
            workSettings = settings,
        )
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot, friday, zone)
        assertTrue(model.signedIn)
        assertEquals("1 waiting · offline", model.footer)
        assertEquals("Updated 9a", model.updatedLabel)
        assertEquals("1 waiting · offline", model.footerLine)
        assertEquals("Chase quote", model.nextLine)
    }

    @Test
    fun snapshotRingNumbersComeFromWorkWindowTasksMeetingsAndEvents() {
        val meetingStart = friday + 3600_000L // 11:00
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(
                WidgetTask(
                    "a",
                    "Chase quote",
                    estimateMins = 60,
                    loggedMins = 15.0,
                    orderIndex = 1,
                ),
                WidgetTask(
                    "waiting",
                    "Wait on supplier",
                    estimateMins = 90,
                    orderIndex = 2,
                    timeRole = "conditional",
                ),
            ),
            meetings = listOf(
                WidgetMeeting("m1", "Call Julian", meetingStart, 30, "call"),
                WidgetMeeting("u1", "Quick chat", null, 20, "call", plannedDate = null),
            ),
            nowMillis = friday,
            zone = zone,
            workSettings = settings,
            calendarEvents = listOf(
                WidgetCalendarEvent("e1", "Site visit", friday + 2 * 3600_000L, friday + 3 * 3600_000L),
            ),
        )
        assertTrue(snapshot.isWorkDay)
        assertEquals(360, snapshot.workdayLeftMins)
        // 45 task + 30 meeting + 60 event + 20 untimed = 155. Waiting task is excluded.
        assertEquals(155, snapshot.committedMins)
        assertEquals("Call Julian", snapshot.nextFixedTitle)
        assertEquals(meetingStart, snapshot.nextFixedStartMillis)
    }

    @Test
    fun weekendIsOutsideTheWorkWindow() {
        val saturday = ZonedDateTime.of(2026, 12, 26, 10, 0, 0, 0, zone).toInstant().toEpochMilli()
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(WidgetTask("a", "Chase quote", estimateMins = 60, orderIndex = 1)),
            meetings = emptyList(),
            nowMillis = saturday,
            zone = zone,
            workSettings = settings,
        )
        assertFalse(snapshot.isWorkDay)
        assertEquals(0, snapshot.workdayLeftMins)
        assertEquals(DayDialState.OUTSIDE, WidgetRenderModelBuilder.buildDayRing(snapshot, saturday, zone).state)
    }
}
