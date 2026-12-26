package com.dokkit.app.notifications

import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.TextStyle
import java.util.Locale
import kotlin.math.ceil

/**
 * Pure notification rules shared with the web planner (lib/notifications/planner.ts).
 * No Android types here, so scheduling, dedupe and quiet hours are all unit-tested
 * on the JVM.
 */
object NotificationPlanner {
    const val TASK_CATCH_UP_MS = 4L * 60L * 60L * 1000L
    const val DAILY_CATCH_UP_MS = 4L * 60L * 60L * 1000L
    const val INCOMING_CATCH_UP_MS = 24L * 60L * 60L * 1000L
    const val TASK_KEY_RETENTION_MS = 14L * 24L * 60L * 60L * 1000L

    private const val MINUTE_MS = 60_000L
    private const val DAY_MS = 24L * 60L * MINUTE_MS

    const val ACTION_DONE = "done"
    const val ACTION_SNOOZE_SHORT = "snooze-short"
    const val ACTION_SNOOZE_LATER = "snooze-later"

    private val OPEN_MEETING_STATUSES = setOf("scheduled", "tentative")
    private val DATE_RE = Regex("^\\d{4}-\\d{2}-\\d{2}$")
    private val TIME_RE = Regex("^(\\d{1,2}):(\\d{2})$")

    /** Snooze delay for a kind and option; null when the kind cannot snooze. */
    fun snoozeDelayMs(kind: NotificationKind, later: Boolean): Long? = when (kind) {
        NotificationKind.TASK -> if (later) 60L * MINUTE_MS else 15L * MINUTE_MS
        NotificationKind.MEETING -> if (later) 15L * MINUTE_MS else 5L * MINUTE_MS
        else -> null
    }

    fun parseTimeToMinutes(value: String?): Int? {
        val head = value?.trim()?.take(5) ?: return null
        val match = TIME_RE.matchEntire(head) ?: return null
        val hour = match.groupValues[1].toIntOrNull() ?: return null
        val minute = match.groupValues[2].toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null
        return hour * 60 + minute
    }

    fun clockLabel(minutesOfDay: Int): String {
        val clamped = ((Math.round(minutesOfDay.toDouble()).toInt() % 1440) + 1440) % 1440
        val hour = clamped / 60
        val minute = clamped % 60
        val suffix = if (hour >= 12) "p" else "a"
        val hour12 = if (hour % 12 == 0) 12 else hour % 12
        return if (minute == 0) "$hour12$suffix" else "$hour12:${String.format(Locale.US, "%02d", minute)}$suffix"
    }

    fun localDateString(ms: Long, zone: ZoneId = ZoneId.systemDefault()): String =
        Instant.ofEpochMilli(ms).atZone(zone).toLocalDate().toString()

    fun localMinutes(ms: Long, zone: ZoneId = ZoneId.systemDefault()): Int {
        val time = Instant.ofEpochMilli(ms).atZone(zone)
        return time.hour * 60 + time.minute
    }

    fun dateAtLocalTime(dateStr: String, minutesOfDay: Int, zone: ZoneId = ZoneId.systemDefault()): Long? {
        if (!DATE_RE.matches(dateStr)) return null
        return runCatching {
            LocalDate.parse(dateStr).atStartOfDay(zone).plusMinutes(minutesOfDay.toLong()).toInstant().toEpochMilli()
        }.getOrNull()
    }

    fun shortDateLabel(dateStr: String): String {
        if (!DATE_RE.matches(dateStr)) return dateStr
        val date = runCatching { LocalDate.parse(dateStr) }.getOrNull() ?: return dateStr
        val weekday = date.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.US)
        val month = date.month.getDisplayName(TextStyle.SHORT, Locale.US)
        return "$weekday ${date.dayOfMonth} $month"
    }

    fun kindLabel(kind: String?): String = when (kind?.lowercase(Locale.US)) {
        "call" -> "Call"
        "appointment" -> "Appointment"
        "booking" -> "Booking"
        "inspection" -> "Inspection"
        "event" -> "Event"
        else -> "Meeting"
    }

    fun durationLabel(minutes: Long): String {
        val value = maxOf(0L, Math.round(minutes.toDouble()))
        if (value < 60) return "${value}m"
        val hours = value / 60
        val rest = value % 60
        return if (rest == 0L) "${hours}h" else "${hours}h ${rest}m"
    }

    fun isQuietAt(ms: Long, zone: ZoneId, settings: NotificationSettings): Boolean {
        if (!settings.quietHoursEnabled) return false
        val start = parseTimeToMinutes(settings.quietStart) ?: return false
        val end = parseTimeToMinutes(settings.quietEnd) ?: return false
        if (start == end) return false
        val t = localMinutes(ms, zone)
        return if (start < end) t >= start && t < end else t >= start || t < end
    }

    /**
     * If `ms` sits inside quiet hours, moves it to the first non-quiet moment
     * (quiet end). Otherwise returns `ms` unchanged.
     */
    fun quietAdjusted(ms: Long, zone: ZoneId, settings: NotificationSettings): Long {
        if (!settings.quietHoursEnabled) return ms
        val start = parseTimeToMinutes(settings.quietStart) ?: return ms
        val end = parseTimeToMinutes(settings.quietEnd) ?: return ms
        if (start == end) return ms
        val t = localMinutes(ms, zone)
        val inQuiet = if (start < end) t >= start && t < end else t >= start || t < end
        if (!inQuiet) return ms
        val today = Instant.ofEpochMilli(ms).atZone(zone).toLocalDate()
        val endDate = if (start > end && t >= start) today.plusDays(1) else today
        return endDate.atStartOfDay(zone).plusMinutes(end.toLong()).toInstant().toEpochMilli()
    }

    fun isQuietAt(ms: Long, settings: NotificationSettings, zone: ZoneId = ZoneId.systemDefault()): Boolean =
        isQuietAt(ms, zone, settings)

    fun quietAdjusted(ms: Long, settings: NotificationSettings, zone: ZoneId = ZoneId.systemDefault()): Long =
        quietAdjusted(ms, zone, settings)

    private fun normalizeDateOnly(value: String?): String? {
        val head = value?.trim()?.take(10).orEmpty()
        return if (DATE_RE.matches(head)) head else null
    }

    private fun isVisibleToday(task: NotificationTask, today: String): Boolean {
        val surface = normalizeDateOnly(task.surfaceDate) ?: return true
        return surface <= today
    }

    private fun isOpenMeeting(meeting: NotificationMeeting): Boolean {
        if (meeting.source == "outlook") return false
        val status = meeting.status
        return status == null || status in OPEN_MEETING_STATUSES
    }

    private fun hasFiredTaskToday(
        ledger: NotificationLedger,
        taskId: String,
        today: String,
        zone: ZoneId,
    ): Boolean {
        val prefix = "task:$taskId:"
        return ledger.fired.any { (key, at) ->
            key.startsWith(prefix) && localDateString(at, zone) == today
        }
    }

    private fun encodeComponent(value: String): String =
        java.net.URLEncoder.encode(value, "UTF-8").replace("+", "%20")

    private fun taskDestination(taskId: String): String =
        "/app?task=${encodeComponent(taskId)}&open=1"

    private data class Candidate(
        val key: String,
        val kind: NotificationKind,
        val entityId: String?,
        val title: String,
        val body: String,
        val destination: String,
        val actions: List<AlertAction>,
        val fireAt: Long,
        val expiresAt: Long,
        val taskId: String? = null,
    )

    private fun taskActions(): List<AlertAction> = listOf(
        AlertAction(ACTION_DONE, "Done"),
        AlertAction(ACTION_SNOOZE_SHORT, "Snooze 15m"),
        AlertAction(ACTION_SNOOZE_LATER, "Snooze 1h"),
    )

    private fun meetingActions(): List<AlertAction> = listOf(
        AlertAction(ACTION_DONE, "Done"),
        AlertAction(ACTION_SNOOZE_SHORT, "Snooze 5m"),
        AlertAction(ACTION_SNOOZE_LATER, "Snooze 15m"),
    )

    /**
     * Plans alerts due at `nowMillis` in the device's local time zone.
     *
     * Mirrors lib/notifications/planner.ts: one alert per task per local day,
     * one per meeting occurrence, one per incoming offer, one morning plan per
     * day. Quiet hours hold same-day deferrals and suppress overnight ones so
     * the night stays quiet.
     */
    fun plan(
        nowMillis: Long,
        zone: ZoneId,
        settings: NotificationSettings,
        tasks: List<NotificationTask>,
        meetings: List<NotificationMeeting>,
        ledger: NotificationLedger,
    ): PlanResult {
        val today = localDateString(nowMillis, zone)
        val candidates = mutableListOf<Candidate>()

        if (settings.dailyPlan) {
            val visibleTasks = tasks.filter { it.status != "done" && isVisibleToday(it, today) }
            val meetingsToday = meetings.filter { m ->
                if (!isOpenMeeting(m)) return@filter false
                val start = m.startAtMillis ?: return@filter false
                if (localDateString(start, zone) != today) return@filter false
                val end = start + maxOf(1, m.durationMins) * MINUTE_MS
                end > nowMillis
            }
            if (visibleTasks.isNotEmpty() || meetingsToday.isNotEmpty()) {
                val time = parseTimeToMinutes(settings.dailyPlanTime) ?: parseTimeToMinutes("08:00")!!
                val raw = dateAtLocalTime(today, time, zone)
                if (raw != null) {
                    val fireAt = quietAdjusted(raw, zone, settings)
                    if (localDateString(fireAt, zone) == today) {
                        val taskPart = if (visibleTasks.isNotEmpty()) {
                            "${visibleTasks.size} open task${if (visibleTasks.size == 1) "" else "s"} on today's list"
                        } else ""
                        var meetingPart = ""
                        if (meetingsToday.isNotEmpty()) {
                            val next = meetingsToday
                                .filter { (it.startAtMillis ?: 0L) > nowMillis }
                                .minWithOrNull(compareBy({ it.startAtMillis ?: Long.MAX_VALUE }, { it.id }))
                            meetingPart = if (next != null) {
                                val startLabel = clockLabel(localMinutes(next.startAtMillis!!, zone))
                                "Next: ${kindLabel(next.kind)} at $startLabel"
                            } else {
                                "${meetingsToday.size} meeting${if (meetingsToday.size == 1) "" else "s"} today"
                            }
                        }
                        val body = listOf(taskPart, meetingPart).filter { it.isNotEmpty() }.joinToString(" · ") + "."
                        candidates += Candidate(
                            key = "daily:$today",
                            kind = NotificationKind.DAILY_PLAN,
                            entityId = null,
                            title = "Your day, in short",
                            body = body,
                            destination = "/app",
                            actions = emptyList(),
                            fireAt = fireAt,
                            expiresAt = fireAt + DAILY_CATCH_UP_MS,
                        )
                    }
                }
            }
        }

        if (settings.tasks) {
            for (task in tasks) {
                if (task.status == "done") continue
                if (!isVisibleToday(task, today)) continue
                val dueDate = normalizeDateOnly(task.dueDate)
                val overdue = dueDate != null && dueDate < today
                val due = task.dueToday || dueDate == today
                val intended = parseTimeToMinutes(task.intendedTime)
                val defaultTime = parseTimeToMinutes(settings.taskReminderTime) ?: (9 * 60)

                val raw: Long
                val body: String
                if (overdue) {
                    raw = dateAtLocalTime(today, defaultTime, zone) ?: continue
                    body = "Still open — was due ${shortDateLabel(dueDate!!)}."
                } else if (due) {
                    val minutes = intended ?: defaultTime
                    raw = dateAtLocalTime(today, minutes, zone) ?: continue
                    body = if (intended != null) {
                        "Due today · planned for ${clockLabel(intended)}."
                    } else {
                        "Due today."
                    }
                } else if (intended != null && dueDate == null) {
                    raw = dateAtLocalTime(today, intended, zone) ?: continue
                    body = "Planned for ${clockLabel(intended)}."
                } else {
                    continue
                }

                val fireAt = quietAdjusted(raw, zone, settings)
                // Quiet hours run to the next morning; an evening alert pushed
                // past midnight is skipped so the night stays quiet (the next
                // morning's reminder covers a still-open task).
                if (localDateString(fireAt, zone) != today) continue
                candidates += Candidate(
                    key = "task:${task.id}:$today",
                    kind = NotificationKind.TASK,
                    entityId = task.id,
                    taskId = task.id,
                    title = task.text.ifBlank { "Task" },
                    body = body,
                    destination = taskDestination(task.id),
                    actions = taskActions(),
                    fireAt = fireAt,
                    expiresAt = fireAt + TASK_CATCH_UP_MS,
                )
            }
        }

        if (settings.meetings) {
            for (meeting in meetings) {
                if (!isOpenMeeting(meeting)) continue
                val start = meeting.startAtMillis ?: continue
                val end = start + maxOf(1, meeting.durationMins) * MINUTE_MS
                if (end <= nowMillis - DAY_MS) continue
                val lead = (if (settings.meetingReminderMins > 0) settings.meetingReminderMins else 15) * MINUTE_MS
                val raw = start - lead
                var fireAt = quietAdjusted(raw, zone, settings)
                if (fireAt >= start) continue
                val key = "meeting:${meeting.id}:$start"
                val snoozeUntil = ledger.snoozed[key]
                if (snoozeUntil != null) {
                    fireAt = quietAdjusted(snoozeUntil, zone, settings)
                    if (fireAt >= start) continue
                }
                val minutesUntil = ceil((start - nowMillis).toDouble() / MINUTE_MS.toDouble()).toLong()
                val startsIn = if (minutesUntil <= 1) "starts now" else "starts in ${durationLabel(minutesUntil)}"
                val startLabel = clockLabel(localMinutes(start, zone))
                candidates += Candidate(
                    key = key,
                    kind = NotificationKind.MEETING,
                    entityId = meeting.id,
                    title = meeting.text.ifBlank { "Meeting" },
                    body = "${kindLabel(meeting.kind)} · $startLabel · $startsIn",
                    destination = "/meetings/${meeting.id}",
                    actions = meetingActions(),
                    fireAt = fireAt,
                    expiresAt = start,
                )
            }
        }

        if (settings.incoming) {
            for (task in tasks) {
                if (task.status == "done") continue
                if (task.teamOfferId.isNullOrBlank() || task.teamOfferAcknowledged) continue
                val base = task.createdAtMillis ?: nowMillis
                val fireAt = quietAdjusted(base, zone, settings)
                candidates += Candidate(
                    key = "incoming:${task.id}",
                    kind = NotificationKind.INCOMING,
                    entityId = task.id,
                    title = task.text.ifBlank { "New work" },
                    body = "Shared with you — tap to review.",
                    destination = taskDestination(task.id),
                    actions = emptyList(),
                    fireAt = fireAt,
                    expiresAt = fireAt + INCOMING_CATCH_UP_MS,
                )
            }
        }

        val candidateKeys = candidates.map { it.key }.toSet()
        val cancelKeys = ledger.active.keys.filter { it !in candidateKeys }

        val alerts = mutableListOf<PlannedAlert>()
        for (candidate in candidates) {
            if (ledger.active.containsKey(candidate.key)) continue
            val snoozeUntil = ledger.snoozed[candidate.key]
            if (snoozeUntil == null) {
                if (ledger.fired.containsKey(candidate.key)) continue
                if (candidate.kind == NotificationKind.TASK && candidate.taskId != null &&
                    hasFiredTaskToday(ledger, candidate.taskId, today, zone)
                ) {
                    continue
                }
            }
            var fireAt = candidate.fireAt
            var expiresAt = candidate.expiresAt
            if (snoozeUntil != null && candidate.kind != NotificationKind.MEETING && candidate.kind != NotificationKind.INCOMING) {
                fireAt = quietAdjusted(snoozeUntil, zone, settings)
                if (localDateString(fireAt, zone) != today) continue
                val window = if (candidate.kind == NotificationKind.DAILY_PLAN) DAILY_CATCH_UP_MS else TASK_CATCH_UP_MS
                expiresAt = fireAt + window
            }
            if (nowMillis < fireAt) continue
            if (nowMillis >= expiresAt) continue
            alerts += PlannedAlert(
                key = candidate.key,
                kind = candidate.kind,
                entityId = candidate.entityId,
                title = candidate.title,
                body = candidate.body,
                destination = candidate.destination,
                actions = candidate.actions,
                atMillis = fireAt,
            )
        }
        alerts.sortWith(compareBy({ it.atMillis }, { it.key }))
        return PlanResult(alerts = alerts, cancelKeys = cancelKeys)
    }

    fun markShown(ledger: NotificationLedger, nowMillis: Long, alert: PlannedAlert): NotificationLedger =
        NotificationLedger(
            fired = ledger.fired + (alert.key to nowMillis),
            snoozed = ledger.snoozed - alert.key,
            active = ledger.active + (alert.key to nowMillis),
        )

    fun markCancelled(ledger: NotificationLedger, keys: List<String>): NotificationLedger {
        if (keys.isEmpty()) return ledger
        return ledger.copy(active = ledger.active - keys.toSet())
    }

    /** The app is open; mark due alerts as handled so they do not fire later. */
    fun markSeenInApp(ledger: NotificationLedger, nowMillis: Long, alerts: List<PlannedAlert>): NotificationLedger {
        if (alerts.isEmpty()) return ledger
        var fired = ledger.fired
        var snoozed = ledger.snoozed
        for (alert in alerts) {
            fired = fired + (alert.key to nowMillis)
            snoozed = snoozed - alert.key
        }
        return NotificationLedger(fired = fired, snoozed = snoozed, active = ledger.active)
    }

    fun snoozeKey(ledger: NotificationLedger, key: String, untilMillis: Long): NotificationLedger =
        NotificationLedger(
            fired = ledger.fired,
            snoozed = ledger.snoozed + (key to untilMillis),
            active = ledger.active - key,
        )

    fun pruneLedger(ledger: NotificationLedger, nowMillis: Long): NotificationLedger {
        val fired = ledger.fired.filterValues { nowMillis - it <= TASK_KEY_RETENTION_MS }
        val snoozed = ledger.snoozed.filterValues { it > nowMillis - 2 * DAY_MS }
        return NotificationLedger(fired = fired, snoozed = snoozed, active = ledger.active)
    }

    /** Keys of active reminders for one entity. */
    fun activeKeysForEntity(ledger: NotificationLedger, kind: NotificationKind, entityId: String): List<String> {
        val exact = "${kind.wire}:$entityId"
        val prefix = "$exact:"
        return ledger.active.keys.filter { it == exact || it.startsWith(prefix) }
    }

    /** Removes active and snoozed entries for an entity once it is handled. */
    fun dropEntity(ledger: NotificationLedger, kind: NotificationKind, entityId: String): Pair<NotificationLedger, List<String>> {
        val activeKeys = activeKeysForEntity(ledger, kind, entityId)
        val exact = "${kind.wire}:$entityId"
        val prefix = "$exact:"
        val snoozed = ledger.snoozed.filterKeys { it != exact && !it.startsWith(prefix) }
        return Pair(
            NotificationLedger(
                fired = ledger.fired,
                snoozed = snoozed,
                active = ledger.active - activeKeys.toSet(),
            ),
            activeKeys,
        )
    }
}
