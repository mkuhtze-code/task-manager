package com.dokkit.app.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Today 2x2. Shows the next two open tasks, the open count and the next
 * meeting. Tap opens Today; the ring checks a task off.
 */
class TodayCompactWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetController.updateToday(
            context,
            TodayCompactWidgetProvider::class.java,
            WidgetRenderer.TodaySize.COMPACT,
        )
        WidgetController.syncAsync(context)
    }

    override fun onEnabled(context: Context) {
        WidgetController.syncAsync(context)
    }
}

/**
 * Today 4x2. Shows up to four open tasks, the date, the next meeting and any
 * offline or queued state.
 */
class TodayListWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetController.updateToday(
            context,
            TodayListWidgetProvider::class.java,
            WidgetRenderer.TodaySize.LIST,
        )
        WidgetController.syncAsync(context)
    }

    override fun onEnabled(context: Context) {
        WidgetController.syncAsync(context)
    }
}

/**
 * Day Ring 2x2. Shows today's rest-of-workday ring from the same committed
 * minutes and workday minutes left that Today uses. Tap opens Today.
 */
class DayRingWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetController.updateDayRing(context)
        WidgetController.syncAsync(context)
    }

    override fun onEnabled(context: Context) {
        WidgetController.syncAsync(context)
    }
}

/** Quick capture 4x1. Tap opens the small native capture sheet. */
class QuickCaptureWidgetProvider : AppWidgetProvider() {
    override fun onUpdate(context: Context, appWidgetManager: AppWidgetManager, appWidgetIds: IntArray) {
        WidgetController.updateQuickCapture(context)
        WidgetController.scheduleNext(context)
    }
}

/**
 * Handles widget actions: check a task off, refresh from the periodic alarm or
 * a web-app change. Uses goAsync so the process stays alive for the sync.
 */
class WidgetActionReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val app = context.applicationContext
        when (intent?.action) {
            WidgetIntents.ACTION_TOGGLE_TASK -> {
                val taskId = intent.getStringExtra(WidgetIntents.EXTRA_TASK_ID)
                WidgetController.completeTask(app, taskId)
                runAsync { WidgetController.sync(app) }
            }
            WidgetIntents.ACTION_REFRESH -> runAsync { WidgetController.sync(app) }
        }
    }

    private fun runAsync(work: () -> Unit) {
        val pending = goAsync()
        Thread {
            try {
                work()
            } catch (_: Exception) {
                // Keep the last snapshot; the next refresh tries again.
            } finally {
                pending.finish()
            }
        }.start()
    }
}
