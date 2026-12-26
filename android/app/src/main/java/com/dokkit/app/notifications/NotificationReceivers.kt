package com.dokkit.app.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.dokkit.app.widgets.WidgetController

/** Internal action names and extras for notification receivers. */
object NotificationReceivers {
    const val ACTION_DONE = "com.dokkit.app.notifications.action.DONE"
    const val ACTION_SNOOZE_SHORT = "com.dokkit.app.notifications.action.SNOOZE_SHORT"
    const val ACTION_SNOOZE_LATER = "com.dokkit.app.notifications.action.SNOOZE_LATER"
    const val ACTION_TICK = "com.dokkit.app.notifications.action.TICK"

    const val EXTRA_KEY = "com.dokkit.app.notifications.KEY"
    const val EXTRA_KIND = "com.dokkit.app.notifications.KIND"
    const val EXTRA_ENTITY_ID = "com.dokkit.app.notifications.ENTITY_ID"
}

/**
 * Handles Done and Snooze taps from native notifications. Done for a task uses
 * the same queue as the widget check-off, so the task and the widget agree.
 */
class NotificationActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        val key = intent?.getStringExtra(NotificationReceivers.EXTRA_KEY)
        val kind = intent?.getStringExtra(NotificationReceivers.EXTRA_KIND)
        val entityId = intent?.getStringExtra(NotificationReceivers.EXTRA_ENTITY_ID)
        when (intent?.action) {
            NotificationReceivers.ACTION_SNOOZE_SHORT -> {
                if (key != null) NotificationController.snooze(app, key, kind, later = false)
            }
            NotificationReceivers.ACTION_SNOOZE_LATER -> {
                if (key != null) NotificationController.snooze(app, key, kind, later = true)
            }
            NotificationReceivers.ACTION_DONE -> {
                val pending = goAsync()
                Thread {
                    try {
                        NotificationController.performDone(app, key, kind, entityId)
                    } catch (_: Exception) {
                        // Keep the notification; the next tick reconciles it.
                    } finally {
                        pending.finish()
                    }
                }.start()
            }
        }
    }
}

/**
 * Periodic wake-up: refreshes Today data when it is stale, then runs the
 * notification planner so task, meeting, incoming and morning-plan reminders
 * appear on time without a server push.
 */
class NotificationTickReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        val pending = goAsync()
        Thread {
            try {
                val now = System.currentTimeMillis()
                if (NotificationController.cacheNeedsSync(app, now)) {
                    // A successful sync runs the planner with fresh data.
                    WidgetController.sync(app)
                } else {
                    NotificationController.tick(app, now)
                }
            } catch (_: Exception) {
                NotificationController.scheduleNext(app, System.currentTimeMillis())
            } finally {
                pending.finish()
            }
        }.start()
    }
}

/** Re-schedules the periodic reminder check after a reboot. */
class NotificationBootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        if (intent?.action != Intent.ACTION_BOOT_COMPLETED) return
        val app = context.applicationContext
        NotificationController.scheduleNext(app, System.currentTimeMillis())
    }
}
