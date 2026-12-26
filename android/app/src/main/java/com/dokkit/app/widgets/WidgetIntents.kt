package com.dokkit.app.widgets

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import com.dokkit.app.MainActivity
import com.dokkit.app.QuickCaptureActivity

/**
 * PendingIntent builders for the widgets. Only the app's own component and,
 * for a task toggle, the task id travel in an intent. No session data goes
 * into a widget or a PendingIntent.
 */
object WidgetIntents {
    const val EXTRA_OPEN_TODAY = "com.dokkit.app.widgets.OPEN_TODAY"
    const val ACTION_TOGGLE_TASK = "com.dokkit.app.widgets.action.TOGGLE_TASK"
    const val ACTION_REFRESH = "com.dokkit.app.widgets.action.REFRESH"
    const val EXTRA_TASK_ID = "com.dokkit.app.widgets.TASK_ID"

    private const val REQUEST_OPEN_TODAY = 5101
    private const val REQUEST_OPEN_CAPTURE = 5102

    fun openToday(context: Context): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            putExtra(EXTRA_OPEN_TODAY, true)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        return PendingIntent.getActivity(
            context,
            REQUEST_OPEN_TODAY,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun openCapture(context: Context): PendingIntent {
        val intent = Intent(context, QuickCaptureActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(
            context,
            REQUEST_OPEN_CAPTURE,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun toggleTask(context: Context, taskId: String): PendingIntent {
        val intent = Intent(context, WidgetActionReceiver::class.java).apply {
            action = ACTION_TOGGLE_TASK
            data = Uri.parse("dokkitwidget://task/$taskId")
            putExtra(EXTRA_TASK_ID, taskId)
        }
        return PendingIntent.getBroadcast(
            context,
            taskId.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    fun refresh(context: Context): PendingIntent {
        val intent = Intent(context, WidgetActionReceiver::class.java).apply {
            action = ACTION_REFRESH
            data = Uri.parse("dokkitwidget://refresh")
        }
        return PendingIntent.getBroadcast(
            context,
            REQUEST_REFRESH,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private const val REQUEST_REFRESH = 5103

    fun isTaskId(value: String?): Boolean {
        val clean = value?.trim().orEmpty()
        return Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
            .matches(clean)
    }
}
