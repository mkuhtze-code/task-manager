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
    val loggedMins: Double = 0.0,
    val startedAt: String? = null,
    val timeRole: String? = null,
    val dependsOnTaskId: String? = null,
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

data class WidgetCalendarEvent(
    val id: String,
    val title: String,
    val startAtMillis: Long,
    val endAtMillis: Long,
    val allDay: Boolean = false,
    val status: String = "confirmed",
)

/** Work window from user_settings, with the same defaults as the web app. */
data class WidgetWorkSettings(
    val workStart: String = "08:00",
    val workEnd: String = "16:00",
    val workDays: List<Int> = listOf(1, 2, 3, 4, 5),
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
    val workSettings: WidgetWorkSettings? = null,
    val calendarEvents: List<WidgetCalendarEvent> = emptyList(),
    val isWorkDay: Boolean = false,
    val committedMins: Int = 0,
    val workdayLeftMins: Int = 0,
    val nextFixedTitle: String? = null,
    val nextFixedStartMillis: Long? = null,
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
        workSettings: WidgetWorkSettings? = null,
        calendarEvents: List<WidgetCalendarEvent> = emptyList(),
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
        val ring = DayRingRules.compute(
            tasks = visible,
            meetings = meetings,
            calendarEvents = calendarEvents,
            settings = workSettings,
            nowMillis = nowMillis,
            zone = zone,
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
            workSettings = workSettings,
            calendarEvents = calendarEvents,
            isWorkDay = ring.isWorkDay,
            committedMins = ring.committedMins,
            workdayLeftMins = ring.workdayLeftMins,
            nextFixedTitle = ring.nextFixedTitle,
            nextFixedStartMillis = ring.nextFixedStartMillis,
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

enum class DayDialState { OUTSIDE, ENDED, OVER, FULL, CLEAR, AVAILABLE }

data class DayDialModel(
    val state: DayDialState,
    val committedMins: Int,
    val workdayLeftMins: Int,
    val roomMins: Int,
    val overMins: Int,
    val ratio: Double,
    val percent: Int,
)

/** Exact Kotlin mirror of deriveDayDialModel in lib/today/dayDial.ts. */
object DayDialMath {
    fun wholeMinutes(value: Double): Int {
        if (!value.isFinite()) return 0
        return maxOf(0, Math.round(value).toInt())
    }

    fun derive(
        committedMins: Int,
        workdayLeftMins: Int,
        isWorkDay: Boolean,
    ): DayDialModel {
        val committed = maxOf(committedMins, 0)
        val left = maxOf(workdayLeftMins, 0)
        val state = when {
            !isWorkDay -> DayDialState.OUTSIDE
            left <= 0 -> DayDialState.ENDED
            committed > left -> DayDialState.OVER
            committed == left -> DayDialState.FULL
            committed == 0 -> DayDialState.CLEAR
            else -> DayDialState.AVAILABLE
        }
        val roomMins = when (state) {
            DayDialState.AVAILABLE, DayDialState.FULL, DayDialState.CLEAR ->
                maxOf(left - committed, 0)
            else -> 0
        }
        val overMins = if (state == DayDialState.OVER) committed - left else 0
        val ratio = if (state == DayDialState.OUTSIDE || state == DayDialState.ENDED || left <= 0) {
            0.0
        } else {
            (committed.toDouble() / left.toDouble()).coerceIn(0.0, 1.0)
        }
        val percent = if (state == DayDialState.OUTSIDE || state == DayDialState.ENDED) {
            0
        } else {
            Math.round(ratio * 100.0).toInt()
        }
        return DayDialModel(
            state = state,
            committedMins = committed,
            workdayLeftMins = left,
            roomMins = roomMins,
            overMins = overMins,
            ratio = ratio,
            percent = percent,
        )
    }
}

data class DayRingSnapshotValues(
    val isWorkDay: Boolean,
    val committedMins: Int,
    val workdayLeftMins: Int,
    val nextFixedTitle: String?,
    val nextFixedStartMillis: Long?,
)

/**
 * Builds the rest-of-workday numbers the Day Ring widget shows, from the same
 * sources Today reads: user_settings work window, open tasks, today's meetings
 * and today's calendar events. Fixed commitments clip to [now, work end] and
 * overlap counts once, like computeAvailability in lib/calendar/planning.ts.
 */
object DayRingRules {
    private val DEFAULT_WORK_DAYS = listOf(1, 2, 3, 4, 5)
    private const val DEFAULT_WORK_START_MINS = 8 * 60
    private const val DEFAULT_WORK_END_MINS = 16 * 60

    private fun parseClockMinutes(value: String?): Int? {
        val match = Regex("^([01]?\\d|2[0-3]):([0-5]\\d)").find(value?.trim().orEmpty()) ?: return null
        return match.groupValues[1].toInt() * 60 + match.groupValues[2].toInt()
    }

    fun compute(
        tasks: List<WidgetTask>,
        meetings: List<WidgetMeeting>,
        calendarEvents: List<WidgetCalendarEvent>,
        settings: WidgetWorkSettings?,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
    ): DayRingSnapshotValues {
        val workDays = settings?.workDays?.takeIf { it.isNotEmpty() } ?: DEFAULT_WORK_DAYS
        val startMins = parseClockMinutes(settings?.workStart) ?: DEFAULT_WORK_START_MINS
        val endMins = parseClockMinutes(settings?.workEnd) ?: DEFAULT_WORK_END_MINS
        val now = Instant.ofEpochMilli(nowMillis).atZone(zone)
        val todayDow = now.dayOfWeek.value % 7
        val isWorkDay = workDays.contains(todayDow) && endMins > startMins
        val nowMins = now.hour * 60 + now.minute
        val workdayLeftMins = if (isWorkDay) maxOf(endMins - nowMins, 0) else 0
        val today = now.toLocalDate().toString()
        val workEndMillis = now.toLocalDate().atStartOfDay(zone)
            .plusMinutes(endMins.toLong()).toInstant().toEpochMilli()
        val dayEndMillis = now.toLocalDate().plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()

        val openMeetings = meetings.filter {
            it.source != "outlook" && MeetingRules.isOpen(it) &&
                it.status != "completed" && it.status != "no_show"
        }
        val intervals = mutableListOf<Pair<Long, Long>>()
        for (meeting in openMeetings) {
            val start = meeting.startAtMillis ?: continue
            if (meeting.durationMins <= 0) continue
            val end = start + meeting.durationMins * 60_000L
            if (end > start) intervals += start to end
        }
        for (event in calendarEvents) {
            if (event.status == "cancelled") continue
            if (event.endAtMillis > event.startAtMillis) intervals += event.startAtMillis to event.endAtMillis
        }
        val blockedMins = if (isWorkDay && workdayLeftMins > 0) {
            blockedMinutes(intervals, nowMillis, minOf(workEndMillis, dayEndMillis))
        } else {
            0.0
        }
        val untimedManualMins = openMeetings
            .filter { it.startAtMillis == null && it.plannedDate.isNullOrBlank() && it.durationMins > 0 }
            .sumOf { it.durationMins }
        val taskMins = tasks
            .filter { task -> !isWaiting(task) && isDemandToday(task, today) }
            .sumOf { remainingTaskMins(it, nowMillis) }
        val committedMins = DayDialMath.wholeMinutes(blockedMins + untimedManualMins + taskMins)
        val nextFixed = nextFixedCommitment(openMeetings, calendarEvents, nowMillis, dayEndMillis)
        return DayRingSnapshotValues(
            isWorkDay = isWorkDay,
            committedMins = committedMins,
            workdayLeftMins = workdayLeftMins,
            nextFixedTitle = nextFixed?.first,
            nextFixedStartMillis = nextFixed?.second,
        )
    }

    private fun isWaiting(task: WidgetTask): Boolean =
        !task.dependsOnTaskId.isNullOrBlank() || task.timeRole == "conditional"

    private fun isDemandToday(task: WidgetTask, today: String): Boolean {
        val due = task.dueDate?.take(10).orEmpty()
        val surface = task.surfaceDate?.take(10).orEmpty()
        return !(due.isNotEmpty() && due > today && surface.isEmpty())
    }

    private fun remainingTaskMins(task: WidgetTask, nowMillis: Long): Double {
        var logged = task.loggedMins.coerceAtLeast(0.0)
        if (task.status == "active" && !task.startedAt.isNullOrBlank()) {
            val startedMs = runCatching { Instant.parse(task.startedAt).toEpochMilli() }.getOrNull()
            if (startedMs != null) logged += maxOf(0L, nowMillis - startedMs) / 60_000.0
        }
        return maxOf(task.estimateMins.toDouble() - logged, 0.0)
    }

    private fun blockedMinutes(
        intervals: List<Pair<Long, Long>>,
        fromMillis: Long,
        toMillis: Long,
    ): Double {
        if (toMillis <= fromMillis) return 0.0
        val clipped = intervals
            .map { (start, end) -> maxOf(start, fromMillis) to minOf(end, toMillis) }
            .filter { (start, end) -> end > start }
            .sortedBy { it.first }
        var totalMs = 0L
        var cursor = Long.MIN_VALUE
        var currentEnd = Long.MIN_VALUE
        for ((start, end) in clipped) {
            if (cursor == Long.MIN_VALUE) {
                cursor = start
                currentEnd = end
            } else if (start <= currentEnd) {
                currentEnd = maxOf(currentEnd, end)
            } else {
                totalMs += currentEnd - cursor
                cursor = start
                currentEnd = end
            }
        }
        if (cursor != Long.MIN_VALUE) totalMs += currentEnd - cursor
        return Math.round(totalMs / 60_000.0).toDouble()
    }

    private data class FixedCandidate(val title: String, val start: Long, val end: Long)

    private fun nextFixedCommitment(
        meetings: List<WidgetMeeting>,
        events: List<WidgetCalendarEvent>,
        nowMillis: Long,
        dayEndMillis: Long,
    ): Pair<String, Long>? {
        val candidates = mutableListOf<FixedCandidate>()
        for (meeting in meetings) {
            val start = meeting.startAtMillis ?: continue
            if (meeting.durationMins <= 0) continue
            val end = start + meeting.durationMins * 60_000L
            candidates += FixedCandidate(meeting.text.trim().ifEmpty { "Commitment" }, start, end)
        }
        for (event in events) {
            if (event.status == "cancelled" || event.allDay) continue
            candidates += FixedCandidate(
                event.title.trim().ifEmpty { "Calendar event" },
                event.startAtMillis,
                event.endAtMillis,
            )
        }
        return candidates
            .filter { it.end > it.start && it.start > nowMillis && it.start < dayEndMillis }
            .sortedWith(compareBy({ it.start }, { it.end }))
            .firstOrNull()
            ?.let { it.title to it.start }
    }
}
