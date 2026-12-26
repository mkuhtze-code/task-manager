package com.dokkit.app.widgets

import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetRenderModelTest {
    private val zone = ZoneId.of("Pacific/Auckland")
    private val now = java.time.ZonedDateTime.of(2026, 12, 26, 10, 0, 0, 0, zone).toInstant().toEpochMilli()

    @Test
    fun signedOutWidgetIsACleanSignInPrompt() {
        val model = WidgetRenderModelBuilder.buildToday(TodaySnapshot(signedIn = false), now, zone, 2)
        assertFalse(model.signedIn)
        assertTrue(model.signInPrompt)
        assertTrue(model.tasks.isEmpty())
        assertNull(model.meeting)
        assertEquals("Sign in to see your day.", model.emptyHint)
    }

    @Test
    fun signedInWidgetShowsCountRowsAndMeeting() {
        val snapshot = TodaySnapshotBuilder.build(
            tasks = listOf(
                WidgetTask("a", "Chase quote", estimateMins = 15, orderIndex = 1, intendedTime = "09:30"),
                WidgetTask("b", "Book scaffold", orderIndex = 2, pending = true),
                WidgetTask("c", "Pick up fixings", orderIndex = 3),
            ),
            meetings = listOf(
                WidgetMeeting("m", "Supplier", now + 40 * 60_000L, 30, "call"),
            ),
            nowMillis = now,
            zone = zone,
        )
        val compact = WidgetRenderModelBuilder.buildToday(snapshot, now, zone, 2)
        assertTrue(compact.signedIn)
        assertEquals("3 open", compact.countLabel)
        assertEquals(listOf("Chase quote", "Book scaffold"), compact.tasks.map { it.text })
        assertEquals("15m · 9:30a", compact.tasks.first().meta)
        assertEquals("Saving…", compact.tasks[1].meta)
        assertTrue(compact.tasks[1].pending)
        assertEquals("Call · 10:40a · in 40m", compact.meeting?.title)
        assertEquals("Supplier", compact.meeting?.text)
        assertFalse(compact.meeting!!.live)
        assertEquals("Updated 10a", compact.updatedLabel)

        val list = WidgetRenderModelBuilder.buildToday(snapshot, now, zone, 4)
        assertEquals(3, list.tasks.size)
        assertEquals("3 open", list.countLabel)
    }

    @Test
    fun emptyAndOfflineStatesReadCalmly() {
        val loading = TodaySnapshotBuilder.build(emptyList(), emptyList(), now, zone, fetchedAtMillis = 0L)
        assertEquals("Updating…", WidgetRenderModelBuilder.buildToday(loading, now, zone, 2).emptyHint)

        val clear = TodaySnapshotBuilder.build(emptyList(), emptyList(), now, zone)
        val model = WidgetRenderModelBuilder.buildToday(clear, now, zone, 2)
        assertTrue(model.empty)
        assertEquals("Your day is clear.", model.emptyHint)
        assertEquals("All clear", model.countLabel)

        val offline = TodaySnapshotBuilder.build(
            tasks = listOf(WidgetTask("a", "One", orderIndex = 1)),
            meetings = emptyList(),
            nowMillis = now,
            zone = zone,
            pendingCompletions = setOf("gone"),
            pendingCaptures = listOf(QueuedCapture("p", "Two", now, 2)),
            fetchedAtMillis = now - 3600_000L,
            staleOffline = true,
        )
        val offlineModel = WidgetRenderModelBuilder.buildToday(offline, now, zone, 2)
        assertEquals("2 waiting · offline", offlineModel.footer)
        assertEquals("Updated 9a", offlineModel.updatedLabel)
    }

    @Test
    fun quickCaptureConfirmsBrieflyThenReturnsToThePrompt() {
        val confirmation = WidgetConfirmation("Call the glazier", now)
        val confirming = WidgetRenderModelBuilder.buildQuickCapture(true, 1, confirmation, now + 500L)
        assertTrue(confirming.confirming)
        assertEquals("Added to Today", confirming.title)
        assertEquals("Call the glazier", confirming.detail)
        assertEquals("Sending when online", confirming.hint)

        val after = WidgetRenderModelBuilder.buildQuickCapture(
            true, 0, confirmation, now + WidgetRenderModelBuilder.CONFIRMATION_MS + 1,
        )
        assertFalse(after.confirming)
        assertEquals("Add to Today", after.title)
        assertEquals("Tap to type a task or note", after.hint)

        val signedOut = WidgetRenderModelBuilder.buildQuickCapture(false, 0, null, now)
        assertFalse(signedOut.signedIn)
        assertEquals("Sign in to capture", signedOut.title)
        assertEquals("Tap to open Dokkit", signedOut.hint)
    }
}
