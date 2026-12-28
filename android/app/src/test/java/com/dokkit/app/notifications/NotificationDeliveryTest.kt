package com.dokkit.app.notifications

import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import androidx.core.app.NotificationCompat
import com.dokkit.app.R
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class NotificationDeliveryTest {

    private val app: Context
        get() = RuntimeEnvironment.getApplication()

    private val manager: NotificationManager
        get() = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    @Before
    fun ensureChannels() {
        NotificationChannels.ensure(app)
    }

    private fun taskAlert() = PlannedAlert(
        key = "task:t1:2026-12-28",
        kind = NotificationKind.TASK,
        entityId = "t1",
        title = "Send quote to Sam",
        body = "Due today.",
        destination = "/app?task=t1&open=1",
        actions = listOf(
            AlertAction(NotificationPlanner.ACTION_DONE, "Done"),
            AlertAction(NotificationPlanner.ACTION_SNOOZE_SHORT, "Snooze 15m"),
            AlertAction(NotificationPlanner.ACTION_SNOOZE_LATER, "Snooze 1h"),
        ),
        atMillis = 1_000L,
    )

    @Test
    fun normalChannelsAreHighImportanceAndSilentChannelsStayLow() {
        for (kind in NotificationKind.values()) {
            val normal = manager.getNotificationChannel(kind.channelId)
            assertNotNull("normal channel for $kind", normal)
            assertEquals(NotificationManager.IMPORTANCE_HIGH, normal!!.importance)
            assertEquals(Notification.VISIBILITY_PUBLIC, normal.lockscreenVisibility)
            assertTrue("normal channel vibrates for $kind", normal.shouldVibrate())

            val silent = manager.getNotificationChannel("${kind.channelId}_silent")
            assertNotNull("silent channel for $kind", silent)
            assertEquals(NotificationManager.IMPORTANCE_LOW, silent!!.importance)
            assertEquals(Notification.VISIBILITY_PUBLIC, silent.lockscreenVisibility)
        }
    }

    @Test
    fun legacyChannelsAreRemovedOnUpgrade() {
        manager.createNotificationChannel(
            android.app.NotificationChannel(
                "dokkit_tasks",
                "Task reminders",
                NotificationManager.IMPORTANCE_DEFAULT,
            )
        )
        manager.createNotificationChannel(
            android.app.NotificationChannel(
                "dokkit_tasks_silent",
                "Task reminders (silent)",
                NotificationManager.IMPORTANCE_LOW,
            )
        )
        NotificationChannels.ensure(app)
        assertNull(manager.getNotificationChannel("dokkit_tasks"))
        assertNull(manager.getNotificationChannel("dokkit_tasks_silent"))
        assertNotNull(manager.getNotificationChannel("dokkit_tasks_v2"))
    }

    @Test
    fun notificationUsesDokkitSmallIconLargeIconAndHeadsUpSettings() {
        val notification = NotificationController.buildNotification(
            app,
            taskAlert(),
            NotificationSettings(),
        )
        assertEquals("dokkit_tasks_v2", notification.channelId)
        assertEquals(NotificationCompat.PRIORITY_HIGH, notification.priority)
        assertEquals(Notification.VISIBILITY_PUBLIC, notification.visibility)
        assertEquals(R.drawable.ic_notification, notification.smallIcon.resId)
        assertNotNull(notification.getLargeIcon())
        assertEquals(3, notification.actions.size)
        assertEquals("Done", notification.actions[0].title.toString())
        assertEquals("Send quote to Sam", notification.extras.getCharSequence(Notification.EXTRA_TITLE).toString())
        assertEquals("Due today.", notification.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
    }

    @Test
    fun silentStyleUsesLowPriorityAndSilentChannel() {
        val notification = NotificationController.buildNotification(
            app,
            taskAlert(),
            NotificationSettings(notificationStyle = "silent"),
        )
        assertEquals("dokkit_tasks_v2_silent", notification.channelId)
        assertEquals(NotificationCompat.PRIORITY_LOW, notification.priority)
        assertEquals(3, notification.actions.size)
    }

    @Test
    fun smallIconAndLargeLogoDrawablesExist() {
        assertNotNull(app.getDrawable(R.drawable.ic_notification))
        assertNotNull(app.getDrawable(R.drawable.splash_logo))
        val logo = app.getDrawable(R.drawable.splash_logo)
        val bitmap = Bitmap.createBitmap(64, 64, Bitmap.Config.ARGB_8888)
        logo!!.setBounds(0, 0, 64, 64)
        logo.draw(android.graphics.Canvas(bitmap))
        assertTrue(bitmap.width == 64 && bitmap.height == 64)
    }
}
