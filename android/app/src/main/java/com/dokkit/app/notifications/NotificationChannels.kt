package com.dokkit.app.notifications

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build
import com.dokkit.app.R

/**
 * Creates the notification channels. Each alert type has a normal channel and
 * a silent variant used when the person picks the Silent notification style in
 * Preferences.
 *
 * Normal channels use IMPORTANCE_HIGH so a new alert shows as a heads-up
 * banner and on the lock screen. Android does not let an app raise the
 * importance of a channel it already created, so the channels carry a version
 * suffix (_v2). The old default-importance channels are removed on upgrade so
 * the notification settings screen does not show duplicates.
 */
object NotificationChannels {

    fun ensure(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val app = context.applicationContext
        val manager = app.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        for (legacyId in legacyChannelIds()) {
            manager.deleteNotificationChannel(legacyId)
        }
        for (spec in SPECS) {
            val normal = NotificationChannel(
                spec.kind.channelId,
                app.getString(spec.nameRes),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = app.getString(spec.descriptionRes)
                enableVibration(true)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            val silent = NotificationChannel(
                silentChannelId(spec.kind),
                app.getString(spec.silentNameRes),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = app.getString(spec.descriptionRes)
                setSound(null, null)
                enableVibration(false)
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(normal)
            manager.createNotificationChannel(silent)
        }
    }

    fun channelId(kind: NotificationKind, silent: Boolean): String =
        if (silent) silentChannelId(kind) else kind.channelId

    private fun silentChannelId(kind: NotificationKind): String = "${kind.channelId}_silent"

    private fun legacyChannelId(kind: NotificationKind): String =
        kind.channelId.removeSuffix(CHANNEL_VERSION)

    private fun legacyChannelIds(): List<String> {
        val ids = mutableListOf<String>()
        for (spec in SPECS) {
            val legacy = legacyChannelId(spec.kind)
            if (legacy != spec.kind.channelId) {
                ids += legacy
                ids += "${legacy}_silent"
            }
        }
        return ids
    }

    private data class Spec(
        val kind: NotificationKind,
        val nameRes: Int,
        val silentNameRes: Int,
        val descriptionRes: Int,
    )

    private const val CHANNEL_VERSION = "_v2"

    private val SPECS = listOf(
        Spec(
            NotificationKind.TASK,
            R.string.notification_channel_tasks,
            R.string.notification_channel_tasks_silent,
            R.string.notification_channel_tasks_desc,
        ),
        Spec(
            NotificationKind.MEETING,
            R.string.notification_channel_meetings,
            R.string.notification_channel_meetings_silent,
            R.string.notification_channel_meetings_desc,
        ),
        Spec(
            NotificationKind.INCOMING,
            R.string.notification_channel_incoming,
            R.string.notification_channel_incoming_silent,
            R.string.notification_channel_incoming_desc,
        ),
        Spec(
            NotificationKind.DAILY_PLAN,
            R.string.notification_channel_daily,
            R.string.notification_channel_daily_silent,
            R.string.notification_channel_daily_desc,
        ),
    )
}
