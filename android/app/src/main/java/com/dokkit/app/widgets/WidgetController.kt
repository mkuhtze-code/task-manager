package com.dokkit.app.widgets

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import com.dokkit.app.notifications.NotificationController
import java.time.ZoneId
import java.util.UUID

/**
 * Coordinates widget storage, sync, rendering and the alarm that refreshes
 * the widget when the day or a meeting changes.
 */
object WidgetController {

    private val lock = Any()

    fun store(context: Context): WidgetStateStore = SharedPrefsWidgetStore(context.applicationContext)

    fun snapshot(context: Context, nowMillis: Long = System.currentTimeMillis()): TodaySnapshot =
        WidgetState.snapshot(store(context), nowMillis)

    fun isSignedIn(context: Context): Boolean = store(context).session() != null

    fun sync(context: Context): SyncResult {
        val app = context.applicationContext
        synchronized(lock) {
            val store = store(app)
            val result = try {
                WidgetSyncEngine(SupabaseWidgetClient(), store).sync()
            } catch (_: Exception) {
                store.setStaleOffline(true)
                SyncResult.Offline(WidgetState.snapshot(store))
            }
            updateAll(app)
            scheduleNext(app)
            // Notifications plan from the same cache and session; run the pass
            // right after every widget sync so both always agree.
            try {
                NotificationController.onDataSynced(app)
            } catch (_: Exception) {
                // A notification pass failure never breaks the widget sync.
            }
            return result
        }
    }

    fun syncAsync(context: Context) {
        val app = context.applicationContext
        Thread {
            try {
                sync(app)
            } catch (_: Exception) {
                // A failed sync keeps the last known snapshot and the queue.
            }
        }.start()
    }

    /** Stores the session published by the WebView. Keeps the newer of the two. */
    fun publishSession(context: Context, rawJson: String?): Boolean {
        val app = context.applicationContext
        val incoming = WidgetSessions.fromJson(rawJson) ?: return false
        synchronized(lock) {
            val store = store(app)
            val current = store.session()
            val chosen = WidgetSessions.choose(current, incoming) ?: return false
            if (current != null && chosen.userId != current.userId) {
                store.saveCache(RemoteCache())
                store.saveQueue(WidgetQueue())
                store.saveConfirmation(null)
                store.setStaleOffline(false)
                NotificationController.reset(app)
            }
            store.saveSession(chosen)
            if (chosen === incoming || chosen.accessToken == incoming.accessToken) {
                // The WebView already holds this exact session.
                store.setWebNeedsSeed(false)
            }
        }
        return true
    }

    fun clearSession(context: Context) {
        val app = context.applicationContext
        synchronized(lock) {
            val store = store(app)
            store.saveSession(null)
            store.setWebNeedsSeed(false)
            store.saveCache(RemoteCache())
            store.saveQueue(WidgetQueue())
            store.saveConfirmation(null)
            store.setStaleOffline(false)
        }
        updateAll(app)
        scheduleNext(app)
        NotificationController.reset(app)
    }

    fun currentSessionJson(context: Context): String = store(context).session()?.toJson() ?: "null"

    /** A session refreshed natively is handed to the WebView on the next cold start. */
    fun pendingWebSeed(context: Context): Pair<String, String>? {
        val store = store(context)
        if (!store.webNeedsSeed()) return null
        val session = store.session() ?: return null
        return Pair(session.accessToken, session.refreshToken)
    }

    fun markWebSessionSeeded(context: Context) {
        store(context).setWebNeedsSeed(false)
    }

    /**
     * Saves a capture straight into the queue and the widget, then returns the
     * short confirmation to show. Never blocks, never asks a question, never
     * rejects non-empty text.
     */
    fun capture(context: Context, rawText: String?): WidgetConfirmation? {
        val app = context.applicationContext
        val text = CaptureText.tidy(rawText) ?: return null
        val confirmation: WidgetConfirmation
        synchronized(lock) {
            val store = store(app)
            val session = store.session() ?: return null
            if (session.userId.isBlank()) return null
            val queue = store.queue()
            val snapshot = WidgetState.snapshot(store)
            val order = snapshot.maxOrderIndex + queue.captures.size + 1
            val capture = QueuedCapture(
                id = UUID.randomUUID().toString(),
                text = text,
                createdAtMillis = System.currentTimeMillis(),
                orderIndex = order,
            )
            store.saveQueue(WidgetQueue(queue.captures + capture, queue.completions))
            confirmation = WidgetConfirmation(text, System.currentTimeMillis())
            store.saveConfirmation(confirmation)
        }
        updateAll(app)
        scheduleNext(app)
        syncAsync(app)
        return confirmation
    }

    /** Checks a task off in the widget: optimistic local removal plus queued sync. */
    fun completeTask(context: Context, taskId: String?): Boolean {
        if (!WidgetIntents.isTaskId(taskId)) return false
        val id = taskId!!.trim()
        val app = context.applicationContext
        synchronized(lock) {
            val store = store(app)
            if (store.session() == null) return false
            val queue = store.queue()
            if (queue.completions.any { it.taskId == id }) return true
            store.saveQueue(
                WidgetQueue(
                    captures = queue.captures,
                    completions = queue.completions + QueuedCompletion(id, System.currentTimeMillis()),
                ),
            )
        }
        // Checked off from a widget or a notification: the same task reminder
        // comes off the screen at once.
        NotificationController.onTaskCompleted(app, id)
        updateAll(app)
        scheduleNext(app)
        return true
    }

    fun updateAll(context: Context) {
        val app = context.applicationContext
        updateToday(app, TodayCompactWidgetProvider::class.java, WidgetRenderer.TodaySize.COMPACT)
        updateToday(app, TodayListWidgetProvider::class.java, WidgetRenderer.TodaySize.LIST)
        updateDayRing(app)
        updateQuickCapture(app)
    }

    fun updateDayRing(context: Context) {
        val app = context.applicationContext
        val manager = AppWidgetManager.getInstance(app)
        val ids = manager.getAppWidgetIds(ComponentName(app, DayRingWidgetProvider::class.java))
        if (ids.isEmpty()) return
        val snapshot = snapshot(app)
        val renderer = WidgetRenderer(app)
        val views = renderer.renderDayRing(snapshot)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    fun updateToday(context: Context, providerClass: Class<*>, size: WidgetRenderer.TodaySize) {
        val app = context.applicationContext
        val manager = AppWidgetManager.getInstance(app)
        val ids = manager.getAppWidgetIds(ComponentName(app, providerClass))
        if (ids.isEmpty()) return
        val snapshot = snapshot(app)
        val renderer = WidgetRenderer(app)
        val views = renderer.renderToday(snapshot, size)
        for (id in ids) manager.updateAppWidget(id, views)
    }

    fun updateQuickCapture(context: Context) {
        val app = context.applicationContext
        val manager = AppWidgetManager.getInstance(app)
        val ids = manager.getAppWidgetIds(ComponentName(app, QuickCaptureWidgetProvider::class.java))
        if (ids.isEmpty()) return
        val store = store(app)
        val snapshot = snapshot(app)
        val renderer = WidgetRenderer(app)
        val views = renderer.renderQuickCapture(
            signedIn = store.session() != null,
            queuedCount = snapshot.queuedCount,
            confirmation = store.confirmation(),
        )
        for (id in ids) manager.updateAppWidget(id, views)
    }

    fun scheduleNext(context: Context) {
        val app = context.applicationContext
        if (!hasAnyWidget(app)) return
        val store = store(app)
        val snapshot = snapshot(app)
        val at = WidgetRefresh.nextAt(snapshot, System.currentTimeMillis(), ZoneId.systemDefault(), store.confirmation())
        val alarm = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        runCatching {
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, WidgetIntents.refresh(app))
        }
    }

    private fun hasAnyWidget(context: Context): Boolean {
        val manager = AppWidgetManager.getInstance(context)
        val providers = listOf(
            TodayCompactWidgetProvider::class.java,
            TodayListWidgetProvider::class.java,
            DayRingWidgetProvider::class.java,
            QuickCaptureWidgetProvider::class.java,
        )
        return providers.any { manager.getAppWidgetIds(ComponentName(context, it)).isNotEmpty() }
    }
}
