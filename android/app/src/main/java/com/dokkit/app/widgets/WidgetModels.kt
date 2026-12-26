package com.dokkit.app.widgets

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.TextStyle
import java.util.Locale

/**
 * Pure widget data model and Today rules shared by the native sync, the
 * render model and the unit tests. No Android types here.
 */
data class WidgetTask(
    val id: String,
    val text: String,
    val status: String = "pending",
    val estimateMins: Int = 0,
    val dueToday: Boolean = false,
    val orderIndex: Int = 0,
    val createdAt: String = "",
    val surfaceDate: String? = null,
    val intendedTime: String? = null,
    val pending: Boolean = false,
    // Used by the notification planner; the widgets ignore these.
    val dueDate: String? = null,
    val teamOfferId: String? = null,
    val teamOfferAcknowledged: Boolean = false,
)

data class WidgetMeeting(
    val id: String,
    val text: String,
    val startAtMillis: Long? = null,
    val durationMins: Int = 0,
    val kind: String? = null,
    val status: String? = null,
    val plannedDate: String? = null,
    val source: String? = null,
)

data class TodaySnapshot(
    val signedIn: Boolean = false,
    val fetchedAtMillis: Long = 0L,
    val tasks: List<WidgetTask> = emptyList(),
    val totalOpenCount: Int = 0,
    val nextMeeting: WidgetMeeting? = null,
    val maxOrderIndex: Int = 0,
    val queuedCount: Int = 0,
    val staleOffline: Boolean = false,
)

enum class MeetingTimeState { NOW, UPCOMING, PAST, DONE, NONE }

object TodayClock {
    fun localDate(nowMillis: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val date = Instant.ofEpochMilli(nowMillis).atZone(zone).toLocalDate()
        return date.toString()
    }

    fun dateLabel(nowMillis: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val date = Instant.ofEpochMilli(nowMillis).atZone(zone)
        val weekday = date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault())
        val month = date.month.getDisplayName(TextStyle.SHORT, Locale.getDefault())
        return "$weekday ${date.dayOfMonth} $month"
    }

    /** Matches the web app's compact clock, e.g. 9a, 2:30p, 12p. */
    fun clockLabel(hour: Int, minute: Int): String {
        val suffix = if (hour >= 12) "p" else "a"
        val hour12 = when (val h = hour % 12) {
            0 -> 12
            else -> h
        }
        return if (minute == 0) {
            "${hour12}${suffix}"
        } else {
            "${hour12}:${String.format(Locale.US, "%02d", minute)}${suffix}"
        }
    }

    fun clockLabel(hourMinute: String?): String {
        val value = hourMinute?.trim().orEmpty()
        if (value.isEmpty()) return ""
        val parts = value.split(":")
        val hour = parts.getOrNull(0)?.toIntOrNull() ?: return ""
        val minute = parts.getOrNull(1)?.take(2)?.toIntOrNull() ?: 0
        if (hour !in 0..23 || minute !in 0..59) return ""
        return clockLabel(hour, minute)
    }

    fun shortTime(nowMillis: Long, zone: ZoneId = ZoneId.systemDefault()): String {
        val time = Instant.ofEpochMilli(nowMillis).atZone(zone)
        return clockLabel(time.hour, time.minute)
    }
}

object MeetingRules {
    private const val DAY_MS = 24L * 60L * 60L * 1000L
    private val OPEN_STATUSES = setOf("scheduled", "tentative")

    fun isOpen(meeting: WidgetMeeting): Boolean {
        if (meeting.source == "outlook") return false
        val status = meeting.status
        return status == null || status in OPEN_STATUSES
    }

    fun endMillis(meeting: WidgetMeeting): Long? =
        meeting.startAtMillis?.let { it + maxOf(1, meeting.durationMins) * 60_000L }

    fun timeState(meeting: WidgetMeeting, nowMillis: Long): MeetingTimeState {
        if (meeting.status == "completed" || meeting.status == "no_show") return MeetingTimeState.DONE
        if (meeting.status == "cancelled") return MeetingTimeState.NONE
        val start = meeting.startAtMillis ?: return MeetingTimeState.NONE
        val end = start + maxOf(1, meeting.durationMins) * 60_000L
        return when {
            nowMillis < start -> MeetingTimeState.UPCOMING
            nowMillis < end -> MeetingTimeState.NOW
            else -> MeetingTimeState.PAST
        }
    }

    fun kindLabel(kind: String?): String = when (kind?.lowercase(Locale.US)) {
        "call" -> "Call"
        "meeting" -> "Meeting"
        "appointment" -> "Appointment"
        "booking" -> "Booking"
        "inspection" -> "Inspection"
        "event" -> "Event"
        "other" -> "Meeting"
        else -> "Meeting"
    }

    /**
     * The next meeting for the widget: a live or upcoming timed meeting in
     * the next 7 days wins (a live one has the earliest start), otherwise the
     * earliest untimed meeting planned for today or the next 7 days.
     */
    fun pickNextMeeting(
        meetings: List<WidgetMeeting>,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
    ): WidgetMeeting? {
        val open = meetings.filter { isOpen(it) }
        val horizon = nowMillis + 7 * DAY_MS
        val timed = open
            .filter { meeting ->
                val start = meeting.startAtMillis
                start != null && start <= horizon
            }
            .filter {
                val state = timeState(it, nowMillis)
                state == MeetingTimeState.NOW || state == MeetingTimeState.UPCOMING
            }
            .minWithOrNull(compareBy({ it.startAtMillis ?: Long.MAX_VALUE }, { it.id }))
        if (timed != null) return timed

        val today = LocalDate.parse(TodayClock.localDate(nowMillis, zone))
        val lastDay = today.plusDays(7).toString()
        val todayStr = today.toString()
        return open
            .filter { it.startAtMillis == null }
            .filter { meeting ->
                val planned = meeting.plannedDate?.take(10).orEmpty()
                planned.isNotEmpty() && planned in todayStr..lastDay
            }
            .minWithOrNull(compareBy({ it.plannedDate ?: "" }, { it.id }))
    }

    /**
     * Human label for the meeting strip, e.g.
     * "Call · Now", "Call · 2:30p · in 40m", "Booking · Tomorrow 9a".
     */
    fun timeLabel(
        meeting: WidgetMeeting,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
    ): String {
        val state = timeState(meeting, nowMillis)
        val start = meeting.startAtMillis
        if (start == null) {
            val planned = meeting.plannedDate?.take(10).orEmpty()
            if (planned.isEmpty()) return "Anytime"
            val today = LocalDate.parse(TodayClock.localDate(nowMillis, zone))
            val date = runCatching { LocalDate.parse(planned) }.getOrNull() ?: return "Anytime"
            return when {
                date == today -> "Today · no fixed time"
                date == today.plusDays(1) -> "Tomorrow · no fixed time"
                else -> {
                    val weekday = date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault())
                    "$weekday · no fixed time"
                }
            }
        }
        val startTime = Instant.ofEpochMilli(start).atZone(zone)
        val clock = TodayClock.clockLabel(startTime.hour, startTime.minute)
        return when (state) {
            MeetingTimeState.NOW -> "Now"
            MeetingTimeState.PAST, MeetingTimeState.DONE -> clock
            MeetingTimeState.UPCOMING -> {
                val today = LocalDate.parse(TodayClock.localDate(nowMillis, zone))
                val day = startTime.toLocalDate()
                val minutesUntil = ((start - nowMillis) / 60_000L).coerceAtLeast(0L)
                when {
                    day == today && minutesUntil < 12 * 60 -> "$clock · in ${minutesLabel(minutesUntil)}"
                    day == today -> "$clock · today"
                    day == today.plusDays(1) -> "Tomorrow $clock"
                    else -> {
                        val weekday = day.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.getDefault())
                        "$weekday $clock"
                    }
                }
            }
            MeetingTimeState.NONE -> clock
        }
    }

    fun minutesLabel(minutes: Long): String {
        val value = minutes.coerceAtLeast(0)
        if (value < 60) return "${value}m"
        val hours = value / 60
        val rest = value % 60
        return if (rest == 0L) "${hours}h" else "${hours}h ${rest}m"
    }
}

object TodaySnapshotBuilder {

    fun build(
        tasks: List<WidgetTask>,
        meetings: List<WidgetMeeting>,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
        pendingCompletions: Set<String> = emptySet(),
        pendingCaptures: List<QueuedCapture> = emptyList(),
        fetchedAtMillis: Long = nowMillis,
        staleOffline: Boolean = false,
    ): TodaySnapshot {
        val today = TodayClock.localDate(nowMillis, zone)
        val remoteMaxOrder = tasks.maxOfOrNull { it.orderIndex } ?: 0
        val captureTasks = pendingCaptures.mapIndexed { index, capture ->
            WidgetTask(
                id = capture.id,
                text = capture.text,
                status = "pending",
                estimateMins = 0,
                dueToday = false,
                orderIndex = maxOf(capture.orderIndex, remoteMaxOrder + index + 1),
                createdAt = Instant.ofEpochMilli(capture.createdAtMillis).toString(),
                surfaceDate = today,
                intendedTime = null,
                pending = true,
            )
        }
        val visible = (tasks + captureTasks)
            .filter { it.status != "done" }
            .filter { it.id !in pendingCompletions }
            .filter { isVisibleToday(it, today) }
            .sortedWith(taskOrder)

        val maxOrder = maxOf(
            remoteMaxOrder,
            captureTasks.maxOfOrNull { it.orderIndex } ?: 0,
        )
        return TodaySnapshot(
            signedIn = true,
            fetchedAtMillis = fetchedAtMillis,
            tasks = visible,
            totalOpenCount = visible.size,
            nextMeeting = MeetingRules.pickNextMeeting(meetings, nowMillis, zone),
            maxOrderIndex = maxOrder,
            queuedCount = pendingCaptures.size + pendingCompletions.size,
            staleOffline = staleOffline,
        )
    }

    fun isVisibleToday(task: WidgetTask, today: String): Boolean {
        val surface = task.surfaceDate?.trim().orEmpty()
        if (surface.isEmpty()) return true
        val day = surface.take(10)
        if (!Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(day)) return true
        return day <= today
    }

    /** Active work first, then due today, then Today's manual order. */
    val taskOrder: Comparator<WidgetTask> = compareBy(
        { if (it.status == "active") 0 else 1 },
        { if (it.dueToday) 0 else 1 },
        { it.orderIndex },
        { it.createdAt },
        { it.id },
    )

    fun zoneNowLabel(nowMillis: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(nowMillis).atZone(zone).toString()
}
