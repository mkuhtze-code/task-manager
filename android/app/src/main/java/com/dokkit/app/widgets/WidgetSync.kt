package com.dokkit.app.widgets

import java.time.Instant
import java.time.ZoneId

/** Last successful remote read. Pending widget ops are overlaid at render time. */
data class RemoteCache(
    val tasks: List<WidgetTask> = emptyList(),
    val meetings: List<WidgetMeeting> = emptyList(),
    val fetchedAtMillis: Long = 0L,
    val maxOrderIndex: Int = 0,
    val calendarEvents: List<WidgetCalendarEvent> = emptyList(),
    val workSettings: WidgetWorkSettings? = null,
)

/** App-private storage contract, backed by SharedPreferences on the phone. */
interface WidgetStateStore {
    fun session(): WidgetSession?
    fun saveSession(session: WidgetSession?)
    fun webNeedsSeed(): Boolean
    fun setWebNeedsSeed(value: Boolean)
    fun loadCache(): RemoteCache
    fun saveCache(cache: RemoteCache)
    fun queue(): WidgetQueue
    fun saveQueue(queue: WidgetQueue)
    fun staleOffline(): Boolean
    fun setStaleOffline(value: Boolean)
    fun confirmation(): WidgetConfirmation?
    fun saveConfirmation(confirmation: WidgetConfirmation?)
}

sealed class RefreshOutcome {
    data class Success(val session: WidgetSession) : RefreshOutcome()
    object Revoked : RefreshOutcome()
    object Unavailable : RefreshOutcome()
}

enum class PushOutcome { OK, RETRY, UNAUTHORIZED }

sealed class RemoteResult<out T> {
    data class Success<T>(val value: T) : RemoteResult<T>()
    object Unauthorized : RemoteResult<Nothing>()
    object Retry : RemoteResult<Nothing>()
}

/** Network seam so the sync rules can be unit-tested without HTTP. */
interface WidgetRemote {
    fun refresh(session: WidgetSession, nowSeconds: Long): RefreshOutcome
    fun fetchTasks(session: WidgetSession): RemoteResult<List<WidgetTask>>
    fun fetchMeetings(session: WidgetSession): RemoteResult<List<WidgetMeeting>>
    fun fetchCalendarEvents(session: WidgetSession): RemoteResult<List<WidgetCalendarEvent>>
    fun fetchSettings(session: WidgetSession): RemoteResult<WidgetWorkSettings?>
    fun insertCapture(session: WidgetSession, capture: QueuedCapture, today: String): PushOutcome
    fun completeTask(session: WidgetSession, completion: QueuedCompletion): PushOutcome
}

sealed class SyncResult {
    data class Success(val snapshot: TodaySnapshot) : SyncResult()
    data class Offline(val snapshot: TodaySnapshot) : SyncResult()
    object SignedOut : SyncResult()
}

object WidgetState {
    fun snapshot(
        store: WidgetStateStore,
        nowMillis: Long = System.currentTimeMillis(),
        zone: ZoneId = ZoneId.systemDefault(),
    ): TodaySnapshot {
        if (store.session() == null) {
            return TodaySnapshot(signedIn = false)
        }
        val cache = store.loadCache()
        val queue = store.queue()
        val built = TodaySnapshotBuilder.build(
            tasks = cache.tasks,
            meetings = cache.meetings,
            nowMillis = nowMillis,
            zone = zone,
            pendingCompletions = queue.completions.map { it.taskId }.toSet(),
            pendingCaptures = queue.captures,
            fetchedAtMillis = cache.fetchedAtMillis,
            staleOffline = store.staleOffline(),
            workSettings = cache.workSettings,
            calendarEvents = cache.calendarEvents,
        )
        return built.copy(maxOrderIndex = maxOf(built.maxOrderIndex, cache.maxOrderIndex))
    }
}

/**
 * Sync rules for the home-screen widgets.
 *
 * - Reads and writes go straight to Supabase with the signed-in user's own
 *   session, so a capture lands in the same Dokkit account without opening the
 *   app.
 * - Queue first for writes: the widget updates at once and the queue is retried
 *   on the next refresh when the phone is offline.
 * - The session is kept in step with the WebView: a refresh done here is
 *   handed back to the WebView on the next app open.
 */
class WidgetSyncEngine(
    private val remote: WidgetRemote,
    private val store: WidgetStateStore,
    private val clock: () -> Long = { System.currentTimeMillis() },
    private val zoneProvider: () -> ZoneId = { ZoneId.systemDefault() },
) {
    private enum class AuthAttempt { REFRESHED, REVOKED, UNAVAILABLE }

    fun sync(): SyncResult {
        val now = clock()
        val zone = zoneProvider()
        var session = store.session()
        if (session == null) {
            resetToSignedOut()
            return SyncResult.SignedOut
        }
        val nowSeconds = now / 1000
        if (session.needsRefresh(nowSeconds)) {
            when (val refreshed = remote.refresh(session, nowSeconds)) {
                is RefreshOutcome.Success -> {
                    session = refreshed.session
                    store.saveSession(session)
                    store.setWebNeedsSeed(true)
                }
                RefreshOutcome.Revoked -> {
                    resetToSignedOut()
                    return SyncResult.SignedOut
                }
                RefreshOutcome.Unavailable -> {
                    store.setStaleOffline(true)
                    return SyncResult.Offline(WidgetState.snapshot(store, now, zone))
                }
            }
        }

        var refreshTried = false
        fun tryRefresh(): AuthAttempt {
            if (refreshTried) return AuthAttempt.UNAVAILABLE
            refreshTried = true
            return when (val refreshed = remote.refresh(session!!, nowSeconds)) {
                is RefreshOutcome.Success -> {
                    session = refreshed.session
                    store.saveSession(session!!)
                    store.setWebNeedsSeed(true)
                    AuthAttempt.REFRESHED
                }
                RefreshOutcome.Revoked -> AuthAttempt.REVOKED
                RefreshOutcome.Unavailable -> AuthAttempt.UNAVAILABLE
            }
        }

        val queue = store.queue()
        val today = TodayClock.localDate(now, zone)

        val capturesLeft = mutableListOf<QueuedCapture>()
        val inserted = mutableListOf<QueuedCapture>()
        var index = 0
        while (index < queue.captures.size) {
            val capture = queue.captures[index]
            var outcome = remote.insertCapture(session!!, capture, today)
            if (outcome == PushOutcome.UNAUTHORIZED) {
                when (tryRefresh()) {
                    AuthAttempt.REFRESHED -> outcome = remote.insertCapture(session!!, capture, today)
                    AuthAttempt.REVOKED -> {
                        resetToSignedOut()
                        return SyncResult.SignedOut
                    }
                    AuthAttempt.UNAVAILABLE -> Unit
                }
            }
            if (outcome == PushOutcome.OK) {
                inserted += capture
                index += 1
            } else {
                capturesLeft += queue.captures.drop(index)
                break
            }
        }

        val completionsLeft = mutableListOf<QueuedCompletion>()
        index = 0
        while (index < queue.completions.size) {
            val completion = queue.completions[index]
            var outcome = remote.completeTask(session!!, completion)
            if (outcome == PushOutcome.UNAUTHORIZED) {
                when (tryRefresh()) {
                    AuthAttempt.REFRESHED -> outcome = remote.completeTask(session!!, completion)
                    AuthAttempt.REVOKED -> {
                        resetToSignedOut()
                        return SyncResult.SignedOut
                    }
                    AuthAttempt.UNAVAILABLE -> Unit
                }
            }
            if (outcome == PushOutcome.OK) {
                index += 1
            } else {
                completionsLeft += queue.completions.drop(index)
                break
            }
        }

        val remainingQueue = WidgetQueue(capturesLeft, completionsLeft)
        if (remainingQueue != queue) store.saveQueue(remainingQueue)
        val pendingInsertions = inserted.filter { capture -> capturesLeft.none { it.id == capture.id } }
        val doneIds = queue.completions
            .filter { done -> completionsLeft.none { it.taskId == done.taskId } }
            .map { it.taskId }
            .toSet()

        // Fetch fresh data (retry once after a session refresh).
        val tasksResult = fetchWithRefresh({ remote.fetchTasks(session!!) }, { tryRefresh() })
        if (tasksResult is RemoteResult.Success) {
            val tasksWithInserted = mergeInserted(tasksResult.value, pendingInsertions, today)
            val withoutDone = tasksWithInserted.filter { it.id !in doneIds }
            val maxOrder = maxOf(
                withoutDone.maxOfOrNull { it.orderIndex } ?: 0,
                store.loadCache().maxOrderIndex,
                pendingInsertions.maxOfOrNull { it.orderIndex } ?: 0,
            )
            val meetingsResult = fetchWithRefresh({ remote.fetchMeetings(session!!) }, { tryRefresh() })
            val eventsResult = fetchWithRefresh({ remote.fetchCalendarEvents(session!!) }, { tryRefresh() })
            val settingsResult = fetchWithRefresh({ remote.fetchSettings(session!!) }, { tryRefresh() })
            if (meetingsResult is RemoteResult.Unauthorized ||
                eventsResult is RemoteResult.Unauthorized ||
                settingsResult is RemoteResult.Unauthorized
            ) {
                return signedOutOrOffline(now, zone)
            }
            val allFresh = meetingsResult is RemoteResult.Success &&
                eventsResult is RemoteResult.Success &&
                settingsResult is RemoteResult.Success
            if (allFresh) {
                store.saveCache(
                    RemoteCache(
                        tasks = withoutDone,
                        meetings = freshOr(meetingsResult, emptyList()),
                        fetchedAtMillis = now,
                        maxOrderIndex = maxOrder,
                        calendarEvents = freshOr(eventsResult, emptyList()),
                        workSettings = freshOr(settingsResult, null),
                    ),
                )
                store.setStaleOffline(false)
                return SyncResult.Success(WidgetState.snapshot(store, now, zone))
            }
            val existing = store.loadCache()
            store.saveCache(
                RemoteCache(
                    tasks = withoutDone,
                    meetings = freshOr(meetingsResult, existing.meetings),
                    fetchedAtMillis = existing.fetchedAtMillis,
                    maxOrderIndex = maxOrder,
                    calendarEvents = freshOr(eventsResult, existing.calendarEvents),
                    workSettings = freshOr(settingsResult, existing.workSettings),
                ),
            )
        } else if (tasksResult is RemoteResult.Unauthorized) {
            return signedOutOrOffline(now, zone)
        }

        // Read failed: keep last known tasks, add captures already accepted, show offline.
        if (pendingInsertions.isNotEmpty() || doneIds.isNotEmpty()) {
            val cache = store.loadCache()
            val merged = mergeInserted(cache.tasks, pendingInsertions, today).filter { it.id !in doneIds }
            store.saveCache(cache.copy(tasks = merged))
        }
        store.setStaleOffline(true)
        return SyncResult.Offline(WidgetState.snapshot(store, now, zone))
    }

    private fun <T> freshOr(result: RemoteResult<T>, fallback: T): T =
        if (result is RemoteResult.Success) result.value else fallback

    private fun mergeInserted(
        tasks: List<WidgetTask>,
        inserted: List<QueuedCapture>,
        today: String,
    ): List<WidgetTask> {
        if (inserted.isEmpty()) return tasks
        val existing = tasks.map { it.id }.toSet()
        val extra = inserted
            .filter { it.id !in existing }
            .map { capture ->
                WidgetTask(
                    id = capture.id,
                    text = capture.text,
                    status = "pending",
                    estimateMins = 0,
                    dueToday = false,
                    orderIndex = capture.orderIndex,
                    createdAt = Instant.ofEpochMilli(capture.createdAtMillis).toString(),
                    surfaceDate = today,
                    intendedTime = null,
                )
            }
        return tasks + extra
    }

    private fun signedOutOrOffline(now: Long, zone: ZoneId): SyncResult {
        store.setStaleOffline(true)
        return SyncResult.Offline(WidgetState.snapshot(store, now, zone))
    }

    private fun <T> fetchWithRefresh(
        call: () -> RemoteResult<T>,
        refresh: () -> AuthAttempt,
    ): RemoteResult<T> {
        val first = call()
        if (first !is RemoteResult.Unauthorized) return first
        return when (refresh()) {
            AuthAttempt.REFRESHED -> call()
            AuthAttempt.REVOKED -> RemoteResult.Unauthorized
            AuthAttempt.UNAVAILABLE -> RemoteResult.Retry
        }
    }

    private fun resetToSignedOut() {
        store.saveSession(null)
        store.setWebNeedsSeed(false)
        store.saveCache(RemoteCache())
        store.saveQueue(WidgetQueue())
        store.setStaleOffline(false)
    }
}
