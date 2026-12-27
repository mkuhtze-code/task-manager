package com.dokkit.app.widgets

import java.time.ZoneId

/**
 * Pure presentation model for the widget RemoteViews. Keeping the wording and
 * row selection here makes the widget render logic unit-testable on the JVM.
 */
data class WidgetTaskRow(
    val id: String,
    val text: String,
    val meta: String,
    val pending: Boolean,
)

data class WidgetMeetingRow(
    val title: String,
    val text: String,
    val live: Boolean,
)

data class TodayWidgetModel(
    val signedIn: Boolean,
    val title: String,
    val dateLabel: String,
    val countLabel: String,
    val tasks: List<WidgetTaskRow>,
    val meeting: WidgetMeetingRow?,
    val footer: String?,
    val updatedLabel: String?,
    val signInPrompt: Boolean,
    val empty: Boolean,
    val emptyHint: String?,
)

data class QuickCaptureWidgetModel(
    val signedIn: Boolean,
    val confirming: Boolean,
    val title: String,
    val detail: String?,
    val hint: String?,
)

data class DayRingWidgetModel(
    val signedIn: Boolean,
    val signInPrompt: Boolean,
    val state: DayDialState,
    val headline: String,
    val stateLabel: String,
    val percent: Int,
    val fillFraction: Float,
    val nextLine: String?,
    val footer: String?,
    val updatedLabel: String?,
    val footerLine: String?,
)

object WidgetRenderModelBuilder {

    fun buildToday(
        snapshot: TodaySnapshot,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
        maxRows: Int,
    ): TodayWidgetModel {
        val dateLabel = TodayClock.dateLabel(nowMillis, zone)
        if (!snapshot.signedIn) {
            return TodayWidgetModel(
                signedIn = false,
                title = "Today",
                dateLabel = dateLabel,
                countLabel = "",
                tasks = emptyList(),
                meeting = null,
                footer = null,
                updatedLabel = null,
                signInPrompt = true,
                empty = false,
                emptyHint = "Sign in to see your day.",
            )
        }
        val allRows = snapshot.tasks.map { task ->
            val parts = mutableListOf<String>()
            if (task.estimateMins > 0) parts += "${task.estimateMins}m"
            val clock = TodayClock.clockLabel(task.intendedTime)
            if (clock.isNotEmpty()) parts += clock
            if (task.pending) parts += "Saving…"
            WidgetTaskRow(
                id = task.id,
                text = task.text,
                meta = parts.joinToString(" · "),
                pending = task.pending,
            )
        }
        val rows = allRows.take(maxRows.coerceAtLeast(1))
        val count = snapshot.totalOpenCount.coerceAtLeast(allRows.size)
        val countLabel = when (count) {
            0 -> "All clear"
            1 -> "1 open"
            else -> "$count open"
        }
        val meeting = snapshot.nextMeeting?.let { item ->
            val label = "${MeetingRules.kindLabel(item.kind)} · ${
                MeetingRules.timeLabel(item, nowMillis, zone)
            }"
            WidgetMeetingRow(
                title = label,
                text = item.text,
                live = MeetingRules.timeState(item, nowMillis) == MeetingTimeState.NOW,
            )
        }
        return TodayWidgetModel(
            signedIn = true,
            title = "Today",
            dateLabel = dateLabel,
            countLabel = countLabel,
            tasks = rows,
            meeting = meeting,
            footer = footerLabel(snapshot, nowMillis, zone),
            updatedLabel = if (snapshot.fetchedAtMillis > 0L) {
                "Updated ${TodayClock.shortTime(snapshot.fetchedAtMillis, zone)}"
            } else {
                null
            },
            signInPrompt = false,
            empty = allRows.isEmpty(),
            emptyHint = when {
                !allRows.isEmpty() -> null
                snapshot.fetchedAtMillis == 0L -> "Updating…"
                else -> "Your day is clear."
            },
        )
    }

    fun footerLabel(
        snapshot: TodaySnapshot,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
    ): String? {
        val queued = snapshot.queuedCount
        val updated = if (snapshot.fetchedAtMillis > 0L) {
            TodayClock.shortTime(snapshot.fetchedAtMillis, zone)
        } else {
            null
        }
        return when {
            snapshot.staleOffline && queued > 0 -> "$queued waiting · offline"
            snapshot.staleOffline -> if (updated != null) "Offline · updated $updated" else "Offline"
            queued > 0 -> "$queued waiting to sync"
            else -> null
        }
    }

    fun buildQuickCapture(
        signedIn: Boolean,
        queuedCount: Int,
        confirmation: WidgetConfirmation?,
        nowMillis: Long,
    ): QuickCaptureWidgetModel {
        if (!signedIn) {
            return QuickCaptureWidgetModel(
                signedIn = false,
                confirming = false,
                title = "Sign in to capture",
                detail = null,
                hint = "Tap to open Dokkit",
            )
        }
        val fresh = confirmation != null && nowMillis - confirmation.atMillis in 0 until CONFIRMATION_MS
        if (fresh && confirmation != null) {
            return QuickCaptureWidgetModel(
                signedIn = true,
                confirming = true,
                title = "Added to Today",
                detail = confirmation.text,
                hint = if (queuedCount > 0) "Sending when online" else null,
            )
        }
        return QuickCaptureWidgetModel(
            signedIn = true,
            confirming = false,
            title = "Add to Today",
            detail = null,
            hint = if (queuedCount > 0) "$queuedCount waiting to sync" else "Tap to type a task or note",
        )
    }

    fun buildDayRing(
        snapshot: TodaySnapshot,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
    ): DayRingWidgetModel {
        if (!snapshot.signedIn) {
            return DayRingWidgetModel(
                signedIn = false,
                signInPrompt = true,
                state = DayDialState.OUTSIDE,
                headline = "",
                stateLabel = "Sign in to see your day.",
                percent = 0,
                fillFraction = 0f,
                nextLine = null,
                footer = null,
                updatedLabel = null,
                footerLine = null,
            )
        }
        val dial = DayDialMath.derive(
            committedMins = snapshot.committedMins,
            workdayLeftMins = snapshot.workdayLeftMins,
            isWorkDay = snapshot.isWorkDay,
        )
        val headline = when (dial.state) {
            DayDialState.AVAILABLE -> "${dial.percent}%"
            DayDialState.CLEAR -> "0%"
            DayDialState.FULL -> "100%"
            DayDialState.OVER -> "${dial.percent}%"
            DayDialState.ENDED -> "Done"
            DayDialState.OUTSIDE -> "Off"
        }
        val stateLabel = when (dial.state) {
            DayDialState.CLEAR -> "Day clear"
            DayDialState.AVAILABLE -> "${fmtMinutes(dial.roomMins)} room"
            DayDialState.FULL -> "Full"
            DayDialState.OVER -> "${fmtMinutes(dial.overMins)} over"
            DayDialState.ENDED -> "Day done"
            DayDialState.OUTSIDE -> "Not a work day"
        }
        val nextLine = when {
            snapshot.nextFixedTitle != null && snapshot.nextFixedStartMillis != null ->
                "Next: ${snapshot.nextFixedTitle} ${TodayClock.shortTime(snapshot.nextFixedStartMillis, zone)}"
            snapshot.tasks.isNotEmpty() -> snapshot.tasks.first().text
            else -> null
        }
        val footer = footerLabel(snapshot, nowMillis, zone)
        val updated = if (snapshot.fetchedAtMillis > 0L) {
            "Updated ${TodayClock.shortTime(snapshot.fetchedAtMillis, zone)}"
        } else {
            null
        }
        return DayRingWidgetModel(
            signedIn = true,
            signInPrompt = false,
            state = dial.state,
            headline = headline,
            stateLabel = stateLabel,
            percent = dial.percent,
            fillFraction = dial.ratio.toFloat(),
            nextLine = nextLine,
            footer = footer,
            updatedLabel = updated,
            footerLine = footer ?: updated,
        )
    }

    /** Same output as fmtMins in lib/timeFormat.ts. */
    fun fmtMinutes(mins: Int): String {
        val value = Math.round(mins.toDouble()).toInt()
        if (value < 60) return "${value}m"
        val hours = value / 60
        val rest = value % 60
        return if (rest == 0) "${hours}h" else "${hours}h ${rest}m"
    }

    const val CONFIRMATION_MS = 6_000L
}

data class WidgetConfirmation(
    val text: String,
    val atMillis: Long,
)
