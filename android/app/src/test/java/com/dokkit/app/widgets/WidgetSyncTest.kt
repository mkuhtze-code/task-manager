package com.dokkit.app.widgets

import java.time.ZoneId
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class InMemoryWidgetStore : WidgetStateStore {
    private var session: WidgetSession? = null
    private var webSeed = false
    private var cache = RemoteCache()
    private var queue = WidgetQueue()
    private var stale = false
    private var confirmation: WidgetConfirmation? = null

    override fun session(): WidgetSession? = session
    override fun saveSession(session: WidgetSession?) { this.session = session }
    override fun webNeedsSeed(): Boolean = webSeed
    override fun setWebNeedsSeed(value: Boolean) { webSeed = value }
    override fun loadCache(): RemoteCache = cache
    override fun saveCache(cache: RemoteCache) { this.cache = cache }
    override fun queue(): WidgetQueue = queue
    override fun saveQueue(queue: WidgetQueue) { this.queue = queue }
    override fun staleOffline(): Boolean = stale
    override fun setStaleOffline(value: Boolean) { stale = value }
    override fun confirmation(): WidgetConfirmation? = confirmation
    override fun saveConfirmation(confirmation: WidgetConfirmation?) { this.confirmation = confirmation }
}

class FakeWidgetRemote : WidgetRemote {
    var refreshOutcome: RefreshOutcome? = null
    var tasks: RemoteResult<List<WidgetTask>> = RemoteResult.Success(emptyList())
    var meetings: RemoteResult<List<WidgetMeeting>> = RemoteResult.Success(emptyList())
    var calendarEvents: RemoteResult<List<WidgetCalendarEvent>> = RemoteResult.Success(emptyList())
    var settings: RemoteResult<WidgetWorkSettings?> = RemoteResult.Success(null)
    var insertOutcomes: ArrayDeque<PushOutcome> = ArrayDeque()
    var completeOutcomes: ArrayDeque<PushOutcome> = ArrayDeque()
    val inserts = mutableListOf<QueuedCapture>()
    val completions = mutableListOf<QueuedCompletion>()
    val refreshCalls = mutableListOf<String>()

    override fun refresh(session: WidgetSession, nowSeconds: Long): RefreshOutcome {
        refreshCalls += session.refreshToken
        return refreshOutcome ?: RefreshOutcome.Unavailable
    }

    override fun fetchTasks(session: WidgetSession): RemoteResult<List<WidgetTask>> = tasks
    override fun fetchMeetings(session: WidgetSession): RemoteResult<List<WidgetMeeting>> = meetings
    override fun fetchCalendarEvents(session: WidgetSession): RemoteResult<List<WidgetCalendarEvent>> = calendarEvents
    override fun fetchSettings(session: WidgetSession): RemoteResult<WidgetWorkSettings?> = settings

    override fun insertCapture(session: WidgetSession, capture: QueuedCapture, today: String): PushOutcome {
        val outcome = insertOutcomes.removeFirstOrNull() ?: PushOutcome.OK
        if (outcome == PushOutcome.OK) inserts += capture
        return outcome
    }

    override fun completeTask(session: WidgetSession, completion: QueuedCompletion): PushOutcome {
        val outcome = completeOutcomes.removeFirstOrNull() ?: PushOutcome.OK
        if (outcome == PushOutcome.OK) completions += completion
        return outcome
    }
}

class WidgetSyncTest {
    private val zone = ZoneId.of("Pacific/Auckland")
    private val now = java.time.ZonedDateTime.of(2026, 12, 26, 10, 0, 0, 0, zone).toInstant().toEpochMilli()
    private val session = WidgetSession("access-1", "refresh-1", now / 1000 + 3600, "user-1")

    private fun engine(store: WidgetStateStore, remote: WidgetRemote) =
        WidgetSyncEngine(remote, store, clock = { now }, zoneProvider = { zone })

    @Test
    fun signedOutSyncClearsWidgetData() {
        val store = InMemoryWidgetStore()
        store.saveSession(null)
        store.saveCache(RemoteCache(tasks = listOf(WidgetTask("t", "Old"))))
        val result = engine(store, FakeWidgetRemote()).sync()
        assertTrue(result is SyncResult.SignedOut)
        assertTrue(store.loadCache().tasks.isEmpty())
    }

    @Test
    fun queuedCaptureIsInsertedThenShownFromFreshData() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        store.saveQueue(WidgetQueue(captures = listOf(QueuedCapture("c1", "Call the glazier", now, 3))))
        val remote = FakeWidgetRemote()
        remote.tasks = RemoteResult.Success(listOf(WidgetTask("c1", "Call the glazier", orderIndex = 3)))
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Success)
        assertEquals(listOf("Call the glazier"), remote.inserts.map { it.text })
        assertTrue(store.queue().isEmpty())
        assertEquals(1, (result as SyncResult.Success).snapshot.totalOpenCount)
        assertFalse(store.staleOffline())
    }

    @Test
    fun offlineCaptureStaysQueuedAndShowsAsPending() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        store.saveCache(RemoteCache(tasks = listOf(WidgetTask("a", "Existing", orderIndex = 1)), fetchedAtMillis = now - 600_000L))
        store.saveQueue(WidgetQueue(captures = listOf(QueuedCapture("c1", "Offline capture", now, 2))))
        val remote = FakeWidgetRemote()
        remote.insertOutcomes.addAll(listOf(PushOutcome.RETRY))
        remote.tasks = RemoteResult.Retry
        remote.meetings = RemoteResult.Retry
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Offline)
        assertEquals(1, store.queue().captures.size)
        val snapshot = (result as SyncResult.Offline).snapshot
        assertEquals(listOf("a", "c1"), snapshot.tasks.map { it.id })
        assertTrue(snapshot.tasks.last().pending)
        assertEquals(1, snapshot.queuedCount)
        assertTrue(snapshot.staleOffline)
    }

    @Test
    fun checkingOffATaskQueuesCompletionAndHidesItImmediately() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        store.saveCache(RemoteCache(tasks = listOf(WidgetTask("11111111-1111-4111-8111-111111111111", "One", orderIndex = 1)), fetchedAtMillis = now - 1000L))
        store.saveQueue(WidgetQueue(completions = listOf(QueuedCompletion("11111111-1111-4111-8111-111111111111", now))))
        val before = WidgetState.snapshot(store, now, zone)
        assertTrue(before.tasks.isEmpty())
        assertEquals(1, before.queuedCount)

        val remote = FakeWidgetRemote()
        remote.tasks = RemoteResult.Success(emptyList())
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Success)
        assertEquals(1, remote.completions.size)
        assertTrue(store.queue().isEmpty())
    }

    @Test
    fun expiredSessionRefreshesAndIsHandedBackToTheWebView() {
        val store = InMemoryWidgetStore()
        store.saveSession(session.copy(expiresAtSeconds = now / 1000 - 10))
        val remote = FakeWidgetRemote()
        val rotated = WidgetSession("access-2", "refresh-2", now / 1000 + 3600, "user-1")
        remote.refreshOutcome = RefreshOutcome.Success(rotated)
        remote.tasks = RemoteResult.Success(listOf(WidgetTask("a", "One", orderIndex = 1)))
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Success)
        assertEquals("refresh-2", store.session()?.refreshToken)
        assertTrue(store.webNeedsSeed())
        assertEquals(listOf("refresh-1"), remote.refreshCalls)
    }

    @Test
    fun revokedRefreshSignsOutCleanly() {
        val store = InMemoryWidgetStore()
        store.saveSession(session.copy(expiresAtSeconds = now / 1000 - 10))
        store.saveQueue(WidgetQueue(captures = listOf(QueuedCapture("c1", "Pending", now, 1))))
        val remote = FakeWidgetRemote()
        remote.refreshOutcome = RefreshOutcome.Revoked
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.SignedOut)
        assertNull(store.session())
        assertTrue(store.queue().isEmpty())
        assertFalse(WidgetState.snapshot(store, now, zone).signedIn)
    }

    @Test
    fun unauthorizedPushRefreshesOnceAndRetries() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        store.saveQueue(WidgetQueue(captures = listOf(QueuedCapture("c1", "Call", now, 1))))
        val remote = FakeWidgetRemote()
        remote.insertOutcomes.addAll(listOf(PushOutcome.UNAUTHORIZED, PushOutcome.OK))
        remote.refreshOutcome = RefreshOutcome.Success(WidgetSession("access-2", "refresh-2", now / 1000 + 3600, "user-1"))
        remote.tasks = RemoteResult.Success(listOf(WidgetTask("c1", "Call", orderIndex = 1)))
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Success)
        assertEquals(1, remote.inserts.size)
        assertEquals(listOf("refresh-1"), remote.refreshCalls)
        assertEquals("access-2", store.session()?.accessToken)
    }

    @Test
    fun syncCarriesWorkSettingsEventsAndRingNumbers() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        val remote = FakeWidgetRemote()
        // The engine clock is Saturday 10:00 local; include Saturday in work days.
        remote.settings = RemoteResult.Success(
            WidgetWorkSettings(workStart = "08:00", workEnd = "16:00", workDays = listOf(1, 2, 3, 4, 5, 6)),
        )
        remote.tasks = RemoteResult.Success(
            listOf(WidgetTask("a", "Chase quote", estimateMins = 60, orderIndex = 1)),
        )
        val eventStart = now + 4 * 3600_000L
        remote.calendarEvents = RemoteResult.Success(
            listOf(
                WidgetCalendarEvent(
                    id = "e1",
                    title = "Supplier call",
                    startAtMillis = eventStart,
                    endAtMillis = eventStart + 30 * 60_000L,
                ),
            ),
        )
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Success)
        val snapshot = (result as SyncResult.Success).snapshot
        assertTrue(snapshot.isWorkDay)
        assertEquals(360, snapshot.workdayLeftMins)
        assertEquals(90, snapshot.committedMins)
        assertEquals("Supplier call", snapshot.nextFixedTitle)
        assertEquals(eventStart, snapshot.nextFixedStartMillis)
        assertEquals("08:00", store.loadCache().workSettings?.workStart)
        assertEquals(1, store.loadCache().calendarEvents.size)
    }

    @Test
    fun offlineSyncKeepsLastWorkSettingsAndEvents() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        store.saveCache(
            RemoteCache(
                tasks = listOf(WidgetTask("a", "Existing", estimateMins = 30, orderIndex = 1)),
                workSettings = WidgetWorkSettings(workStart = "09:00", workEnd = "17:00"),
                calendarEvents = listOf(
                    WidgetCalendarEvent("e1", "Site visit", now + 60 * 60_000L, now + 90 * 60_000L),
                ),
                fetchedAtMillis = now - 600_000L,
            ),
        )
        val remote = FakeWidgetRemote()
        remote.tasks = RemoteResult.Retry
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Offline)
        val snapshot = (result as SyncResult.Offline).snapshot
        assertTrue(snapshot.staleOffline)
        assertEquals("09:00", snapshot.workSettings?.workStart)
        assertEquals(listOf("Site visit"), snapshot.calendarEvents.map { it.title })
    }

    @Test
    fun failedFetchKeepsLastKnownTasksOffline() {
        val store = InMemoryWidgetStore()
        store.saveSession(session)
        store.saveCache(RemoteCache(tasks = listOf(WidgetTask("a", "Last known", orderIndex = 1)), fetchedAtMillis = now - 3600_000L))
        val remote = FakeWidgetRemote()
        remote.tasks = RemoteResult.Retry
        val result = engine(store, remote).sync()
        assertTrue(result is SyncResult.Offline)
        val snapshot = (result as SyncResult.Offline).snapshot
        assertEquals(listOf("Last known"), snapshot.tasks.map { it.text })
        assertTrue(snapshot.staleOffline)
        assertNotNull(store.loadCache().fetchedAtMillis)
    }
}
