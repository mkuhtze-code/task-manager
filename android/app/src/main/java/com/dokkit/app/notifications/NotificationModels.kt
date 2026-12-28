package com.dokkit.app.notifications

/** Notification preferences shared with the web Preferences screen. */
data class NotificationSettings(
    val notificationStyle: String = "default",
    val tasks: Boolean = true,
    val meetings: Boolean = true,
    val incoming: Boolean = true,
    val dailyPlan: Boolean = true,
    val quietHoursEnabled: Boolean = true,
    val quietStart: String = "21:00",
    val quietEnd: String = "07:00",
    val dailyPlanTime: String = "08:00",
    val taskReminderTime: String = "09:00",
    val meetingReminderMins: Int = 15,
) {
    val silent: Boolean get() = notificationStyle == "silent"

    companion object {
        const val DEFAULT_QUIET_START = "21:00"
        const val DEFAULT_QUIET_END = "07:00"
        const val DEFAULT_DAILY_PLAN_TIME = "08:00"
        const val DEFAULT_TASK_REMINDER_TIME = "09:00"
        const val DEFAULT_MEETING_REMINDER_MINS = 15
        val ALLOWED_LEADS = setOf(5, 10, 15, 30, 60)

        /** "HH:MM" or "HH:MM:SS" to "HH:MM", or null when invalid. */
        fun normalizeTime(value: String?): String? {
            val raw = value?.trim().orEmpty()
            if (raw.length < 5) return null
            val head = raw.take(5)
            val parts = head.split(":")
            if (parts.size != 2 || parts[0].length != 2 || parts[1].length != 2) return null
            val hour = parts[0].toIntOrNull() ?: return null
            val minute = parts[1].toIntOrNull() ?: return null
            if (hour !in 0..23 || minute !in 0..59) return null
            if (raw.length > 5 && !raw[5].equals(':')) return null
            return String.format(java.util.Locale.US, "%02d:%02d", hour, minute)
        }
    }
}

data class NotificationTask(
    val id: String,
    val text: String,
    val status: String = "pending",
    val dueToday: Boolean = false,
    val dueDate: String? = null,
    val surfaceDate: String? = null,
    val intendedTime: String? = null,
    val createdAtMillis: Long? = null,
    val teamOfferId: String? = null,
    val teamOfferAcknowledged: Boolean = false,
)

data class NotificationMeeting(
    val id: String,
    val text: String,
    val startAtMillis: Long? = null,
    val durationMins: Int = 0,
    val kind: String? = null,
    val status: String? = null,
    val source: String? = null,
)

enum class NotificationKind(val wire: String, val channelId: String) {
    // _v2: HIGH-importance channels (heads-up). Android cannot raise the
    // importance of an existing channel, so the IDs changed in 0.4.2.
    TASK("task", "dokkit_tasks_v2"),
    MEETING("meeting", "dokkit_meetings_v2"),
    INCOMING("incoming", "dokkit_incoming_v2"),
    DAILY_PLAN("daily_plan", "dokkit_daily_v2");

    companion object {
        fun fromWire(value: String?): NotificationKind? =
            values().firstOrNull { it.wire == value }
    }
}

data class AlertAction(val action: String, val title: String)

data class PlannedAlert(
    val key: String,
    val kind: NotificationKind,
    val entityId: String?,
    val title: String,
    val body: String,
    val destination: String,
    val actions: List<AlertAction>,
    val atMillis: Long,
)

data class PlanResult(
    val alerts: List<PlannedAlert>,
    /** Active keys whose item is done, moved, deleted or switched off. */
    val cancelKeys: List<String>,
)

/**
 * Delivery memory. `fired` maps key to shown time, `snoozed` maps key to the
 * new fire time, and `active` holds notifications currently on screen.
 */
data class NotificationLedger(
    val fired: Map<String, Long> = emptyMap(),
    val snoozed: Map<String, Long> = emptyMap(),
    val active: Map<String, Long> = emptyMap(),
)
