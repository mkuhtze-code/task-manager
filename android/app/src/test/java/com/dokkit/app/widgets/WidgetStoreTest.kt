package com.dokkit.app.widgets

import android.content.Context
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class WidgetStoreTest {
    private val app: Context
        get() = RuntimeEnvironment.getApplication()

    @Before
    fun clearStore() {
        app.getSharedPreferences("dokkit_widgets", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test
    fun cacheRoundTripsWorkSettingsEventsAndTaskFields() {
        val store = SharedPrefsWidgetStore(app)
        val cache = RemoteCache(
            tasks = listOf(
                WidgetTask(
                    id = "a",
                    text = "Chase quote",
                    estimateMins = 60,
                    loggedMins = 15.0,
                    startedAt = "2026-12-25T09:30:00Z",
                    timeRole = "act",
                    dependsOnTaskId = "b",
                    orderIndex = 1,
                ),
            ),
            calendarEvents = listOf(
                WidgetCalendarEvent("e1", "Site visit", 1000L, 2000L, allDay = false, status = "tentative"),
            ),
            workSettings = WidgetWorkSettings("08:30", "16:30", listOf(1, 2, 3, 4, 5, 6)),
            fetchedAtMillis = 1234L,
            maxOrderIndex = 1,
        )
        store.saveCache(cache)
        val loaded = store.loadCache()
        assertEquals(1, loaded.tasks.size)
        assertEquals(15.0, loaded.tasks[0].loggedMins, 0.0)
        assertEquals("2026-12-25T09:30:00Z", loaded.tasks[0].startedAt)
        assertEquals("act", loaded.tasks[0].timeRole)
        assertEquals("b", loaded.tasks[0].dependsOnTaskId)
        assertEquals(1, loaded.calendarEvents.size)
        assertEquals("Site visit", loaded.calendarEvents[0].title)
        assertEquals("tentative", loaded.calendarEvents[0].status)
        assertNotNull(loaded.workSettings)
        assertEquals("08:30", loaded.workSettings?.workStart)
        assertEquals("16:30", loaded.workSettings?.workEnd)
        assertEquals(listOf(1, 2, 3, 4, 5, 6), loaded.workSettings?.workDays)
    }

    @Test
    fun oldCacheWithoutRingFieldsStillLoads() {
        val store = SharedPrefsWidgetStore(app)
        app.getSharedPreferences("dokkit_widgets", Context.MODE_PRIVATE).edit()
            .putString("cache", "{\"fetched_at\":5,\"max_order\":0,\"tasks\":[],\"meetings\":[]}")
            .commit()
        val loaded = store.loadCache()
        assertEquals(5L, loaded.fetchedAtMillis)
        assertEquals(0, loaded.calendarEvents.size)
        assertNull(loaded.workSettings)
    }
}
