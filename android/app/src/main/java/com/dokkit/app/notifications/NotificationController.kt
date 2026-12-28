package com.dokkit.app.notifications

import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.dokkit.app.BuildConfig
import com.dokkit.app.MainActivity
import com.dokkit.app.R
import com.dokkit.app.widgets.PushOutcome
import com.dokkit.app.widgets.WidgetController
import com.dokkit.app.widgets.WidgetSession
import java.time.ZoneId

/** Tracks whether the app is on screen; reminders are not shown over the app. */
object AppVisibility {
    @Volatile
    var foreground: Boolean = false
}

/**
 * Coordinates the native reminders: reads the cached Today data and account
 * settings, applies the shared pure planning rules, shows, cancels and
 * re-schedules alerts, and keeps the home-screen widgets in step when the
 * person acts from a notification.
 */
object NotificationController {

    private val lock = Any()
    @Volatile
    private var largeIconCache: Bitmap? = null
    private const val SETTINGS_TTL_MS = 15L * 60L * 1000L
    private const val TICK_WAIT_MS = 5L * 60L * 1000L
    private const val REQUEST_TICK = 5201

    fun ensureScheduled(context: Context) {
        val app = context.applicationContext
        NotificationChannels.ensure(app)
        scheduleNext(app, System.currentTimeMillis())
    }

    fun onDataSynced(context: Context) {
        val app = context.applicationContext
        tick(app, System.currentTimeMillis())
    }

    fun tickAsync(context: Context) {
        val app = context.applicationContext
        Thread {
            try {
                tick(app, System.currentTimeMillis())
            } catch (_: Exception) {
                // Keep the last ledger; the next alarm tries again.
            }
        }.start()
    }

    /**
     * Shows due alerts, cancels stale ones and persists the ledger. Signed out
     * clears active notifications and the ledger; offline keeps using the last
     * cached data and settings, so nothing breaks without a connection.
     */
    fun tick(context: Context, nowMillis: Long) {
        val app = context.applicationContext
        NotificationChannels.ensure(app)
        val store = NotificationStore(app)
        val widgetStore = WidgetController.store(app)
        val session = widgetStore.session()
        if (session == null) {
            cancelActiveAndReset(app, store)
            scheduleNext(app, nowMillis)
            return
        }

        synchronized(lock) {
            retryPendingMeetings(app, store, session)

            var settings = store.settings()
            if (nowMillis - store.settingsFetchedAt() > SETTINGS_TTL_MS) {
                val fresh = SupabaseNotificationClient().fetchSettings(session)
                if (fresh != null) {
                    store.saveSettings(fresh)
                    store.setSettingsFetchedAt(nowMillis)
                    settings = fresh
                }
            }

            val cache = widgetStore.loadCache()
            val queue = widgetStore.queue()
            val pendingDone = queue.completions.map { it.taskId }.toSet()
            val tasks = cache.tasks
                .filter { it.id !in pendingDone && it.status != "done" }
                .map { task ->
                    NotificationTask(
                        id = task.id,
                        text = task.text,
                        status = task.status,
                        dueToday = task.dueToday,
                        dueDate = task.dueDate,
                        surfaceDate = task.surfaceDate,
                        intendedTime = task.intendedTime,
                        createdAtMillis = parseTimestamp(task.createdAt),
                        teamOfferId = task.teamOfferId,
                        teamOfferAcknowledged = task.teamOfferAcknowledged,
                    )
                }
            val meetings = cache.meetings.map { meeting ->
                NotificationMeeting(
                    id = meeting.id,
                    text = meeting.text,
                    startAtMillis = meeting.startAtMillis,
                    durationMins = meeting.durationMins,
                    kind = meeting.kind,
                    status = meeting.status,
                    source = meeting.source,
                )
            }

            val ledger = store.ledger()
            val plan = NotificationPlanner.plan(
                nowMillis = nowMillis,
                zone = ZoneId.systemDefault(),
                settings = settings,
                tasks = tasks,
                meetings = meetings,
                ledger = ledger,
            )

            val manager = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            for (key in plan.cancelKeys) {
                manager.cancel(key, notificationId(key))
            }
            var next = NotificationPlanner.markCancelled(ledger, plan.cancelKeys)

            if (AppVisibility.foreground) {
                // The person is already looking at the app: count due alerts as
                // handled instead of firing them when the app closes.
                next = NotificationPlanner.markSeenInApp(next, nowMillis, plan.alerts)
            } else if (notificationsEnabled(app)) {
                for (alert in plan.alerts) {
                    show(app, alert, settings)
                    next = NotificationPlanner.markShown(next, nowMillis, alert)
                }
            }

            store.saveLedger(NotificationPlanner.pruneLedger(next, nowMillis))
        }
        scheduleNext(app, nowMillis)
    }

    /** Postpones one alert and removes it from the screen. */
    fun snooze(context: Context, key: String, kindWire: String?, later: Boolean) {
        val kind = NotificationKind.fromWire(kindWire) ?: return
        val delay = NotificationPlanner.snoozeDelayMs(kind, later) ?: return
        val app = context.applicationContext
        val now = System.currentTimeMillis()
        synchronized(lock) {
            val store = NotificationStore(app)
            store.saveLedger(NotificationPlanner.snoozeKey(store.ledger(), key, now + delay))
        }
        cancelNotification(app, key)
        scheduleNext(app, now)
    }

    /** Called when a task is checked off in a widget: cancel its reminders. */
    fun onTaskCompleted(context: Context, taskId: String) {
        onEntityDone(context, NotificationKind.TASK, taskId, null)
    }

    /** Cancels reminders for a completed item and clears it from the ledger. */
    fun onEntityDone(
        context: Context,
        kind: NotificationKind,
        entityId: String,
        explicitKey: String?,
    ) {
        val app = context.applicationContext
        synchronized(lock) {
            val store = NotificationStore(app)
            val (next, activeKeys) = NotificationPlanner.dropEntity(store.ledger(), kind, entityId)
            val keys = (activeKeys + listOfNotNull(explicitKey)).distinct()
            for (key in keys) cancelNotification(app, key)
            store.saveLedger(next)
        }
    }

    /** Handles Done from a notification. Task done goes through the widget queue. */
    fun performDone(context: Context, key: String?, kindWire: String?, entityId: String?) {
        val app = context.applicationContext
        val kind = NotificationKind.fromWire(kindWire) ?: return
        val id = entityId?.trim().orEmpty()
        if (id.isEmpty()) {
            cancelNotification(app, key ?: return)
            return
        }
        when (kind) {
            NotificationKind.TASK -> {
                val accepted = WidgetController.completeTask(app, id)
                onEntityDone(app, NotificationKind.TASK, id, key)
                if (accepted) WidgetController.sync(app)
            }
            NotificationKind.MEETING -> {
                val store = NotificationStore(app)
                store.addPendingMeeting(id)
                val session = WidgetController.store(app).session()
                val outcome = if (session != null) {
                    SupabaseNotificationClient().completeMeeting(session, id)
                } else {
                    PushOutcome.RETRY
                }
                if (outcome == PushOutcome.OK) {
                    store.removePendingMeeting(id)
                    onEntityDone(app, NotificationKind.MEETING, id, key)
                    WidgetController.syncAsync(app)
                } else {
                    // Offline: remove the alert now and finish the meeting on a
                    // later tick when the connection is back.
                    onEntityDone(app, NotificationKind.MEETING, id, key)
                }
            }
            else -> cancelNotification(app, key ?: return)
        }
    }

    fun reset(context: Context) {
        val app = context.applicationContext
        val store = NotificationStore(app)
        cancelActiveAndReset(app, store)
    }

    fun scheduleNext(context: Context, nowMillis: Long) {
        val app = context.applicationContext
        val alarm = app.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pending = tickPendingIntent(app)
        if (WidgetController.store(app).session() == null) {
            runCatching { alarm.cancel(pending) }
            return
        }
        runCatching {
            alarm.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, nowMillis + TICK_WAIT_MS, pending)
        }
    }

    /** True when the Today cache is older than the widget refresh window. */
    fun cacheNeedsSync(context: Context, nowMillis: Long): Boolean {
        val store = WidgetController.store(context.applicationContext)
        if (store.session() == null) return false
        val fetchedAt = store.loadCache().fetchedAtMillis
        return fetchedAt <= 0L || nowMillis - fetchedAt > 15L * 60L * 1000L
    }

    private fun retryPendingMeetings(app: Context, store: NotificationStore, session: WidgetSession) {
        val pending = store.pendingMeetingIds()
        if (pending.isEmpty()) return
        val client = SupabaseNotificationClient()
        for (id in pending) {
            when (client.completeMeeting(session, id)) {
                PushOutcome.OK -> {
                    store.removePendingMeeting(id)
                    onEntityDone(app, NotificationKind.MEETING, id, null)
                }
                PushOutcome.UNAUTHORIZED -> return
                PushOutcome.RETRY -> Unit
            }
        }
    }

    private fun cancelActiveAndReset(app: Context, store: NotificationStore) {
        synchronized(lock) {
            val ledger = store.ledger()
            for (key in ledger.active.keys) cancelNotification(app, key)
            for (key in ledger.snoozed.keys) cancelNotification(app, key)
            store.saveLedger(NotificationLedger())
            store.clearPendingMeetings()
            for (key in ledger.fired.keys) cancelNotification(app, key)
        }
    }

    private fun notificationsEnabled(context: Context): Boolean =
        NotificationManagerCompat.from(context).areNotificationsEnabled()

    private fun show(context: Context, alert: PlannedAlert, settings: NotificationSettings) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(alert.key, notificationId(alert.key), buildNotification(context, alert, settings))
    }

    /** Builds one reminder notification. Visible to unit tests. */
    internal fun buildNotification(
        context: Context,
        alert: PlannedAlert,
        settings: NotificationSettings,
    ): android.app.Notification {
        val channel = NotificationChannels.channelId(alert.kind, settings.silent)
        val builder = NotificationCompat.Builder(context, channel)
            .setSmallIcon(R.drawable.ic_notification)
            .setLargeIcon(largeIcon(context))
            .setContentTitle(alert.title)
            .setContentText(alert.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(alert.body))
            .setAutoCancel(true)
            .setOnlyAlertOnce(true)
            .setSilent(settings.silent)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setPriority(
                if (settings.silent) NotificationCompat.PRIORITY_LOW else NotificationCompat.PRIORITY_HIGH
            )
            .setCategory(
                if (alert.kind == NotificationKind.MEETING) {
                    NotificationCompat.CATEGORY_EVENT
                } else {
                    NotificationCompat.CATEGORY_REMINDER
                }
            )
            .setContentIntent(openPendingIntent(context, alert.destination, alert.key))
        for (action in alert.actions) {
            builder.addAction(
                0,
                action.title,
                actionPendingIntent(context, alert.key, action.action, alert.kind, alert.entityId),
            )
        }
        return builder.build()
    }

    /** The full Dokkit logo, drawn from the brand vector as the large icon. */
    private fun largeIcon(context: Context): Bitmap? {
        largeIconCache?.let { return it }
        val rendered = runCatching {
            val drawable = ContextCompat.getDrawable(context, R.drawable.splash_logo) ?: return null
            val density = context.resources.displayMetrics.density
            val size = (64f * density).toInt().coerceIn(64, 256)
            val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(bitmap)
            drawable.setBounds(0, 0, size, size)
            drawable.draw(canvas)
            bitmap
        }.getOrNull()
        largeIconCache = rendered
        return rendered
    }

    private fun openPendingIntent(context: Context, destination: String, key: String): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse(destinationUrl(destination, BuildConfig.APP_URL))
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        return PendingIntent.getActivity(
            context,
            key.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun actionPendingIntent(
        context: Context,
        key: String,
        action: String,
        kind: NotificationKind,
        entityId: String?,
    ): PendingIntent {
        val receiverAction = when (action) {
            NotificationPlanner.ACTION_SNOOZE_SHORT -> NotificationReceivers.ACTION_SNOOZE_SHORT
            NotificationPlanner.ACTION_SNOOZE_LATER -> NotificationReceivers.ACTION_SNOOZE_LATER
            else -> NotificationReceivers.ACTION_DONE
        }
        val intent = Intent(context, NotificationActionReceiver::class.java).apply {
            this.action = receiverAction
            data = Uri.parse("dokkitnotif://${action}/${Uri.encode(key)}")
            putExtra(NotificationReceivers.EXTRA_KEY, key)
            putExtra(NotificationReceivers.EXTRA_KIND, kind.wire)
            putExtra(NotificationReceivers.EXTRA_ENTITY_ID, entityId)
        }
        return PendingIntent.getBroadcast(
            context,
            (key + action).hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun tickPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context, NotificationTickReceiver::class.java).apply {
            action = NotificationReceivers.ACTION_TICK
            data = Uri.parse("dokkitnotif://tick")
        }
        return PendingIntent.getBroadcast(
            context,
            REQUEST_TICK,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun cancelNotification(context: Context, key: String) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        manager.cancel(key, notificationId(key))
    }

    private fun notificationId(key: String): Int = key.hashCode()

    private fun parseTimestamp(value: String?): Long? {
        val raw = value?.trim().orEmpty()
        if (raw.isEmpty()) return null
        return runCatching { java.time.OffsetDateTime.parse(raw).toInstant().toEpochMilli() }
            .recoverCatching { java.time.Instant.parse(raw).toEpochMilli() }
            .getOrNull()
    }

    /** Turns a planner destination into a full in-app URL. */
    fun destinationUrl(destination: String, appUrl: String = BuildConfig.APP_URL): String {
        val base = appUrl.trimEnd('/')
        return when {
            destination == "/app" -> base
            destination.startsWith("/app?") -> base + destination.removePrefix("/app")
            destination.startsWith("/app/") -> base + destination.removePrefix("/app")
            destination.startsWith("/") -> base + destination
            else -> "$base/$destination"
        }
    }
}

