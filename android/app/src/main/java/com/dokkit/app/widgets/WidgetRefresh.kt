package com.dokkit.app.widgets

import java.time.Instant
import java.time.ZoneId

/**
 * Chooses the next quiet wake-up for the widgets: at most 15 minutes, at
 * midnight for the new day, at the next meeting's start or end, and when a
 * capture confirmation returns to the normal state.
 */
object WidgetRefresh {
    private const val MAX_WAIT_MS = 15L * 60L * 1000L
    private const val DAY_MS = 24L * 60L * 60L * 1000L

    fun nextAt(
        snapshot: TodaySnapshot,
        nowMillis: Long,
        zone: ZoneId = ZoneId.systemDefault(),
        confirmation: WidgetConfirmation? = null,
    ): Long {
        val candidates = mutableListOf<Long>()
        candidates += nowMillis + MAX_WAIT_MS
        val tomorrow = Instant.ofEpochMilli(nowMillis).atZone(zone)
            .toLocalDate().plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        candidates += tomorrow
        snapshot.nextMeeting?.let { meeting ->
            val start = meeting.startAtMillis
            if (start != null && start > nowMillis && start <= nowMillis + DAY_MS) {
                candidates += start
            }
            val end = MeetingRules.endMillis(meeting)
            if (end != null && end > nowMillis && end <= nowMillis + DAY_MS) {
                candidates += end
            }
        }
        snapshot.nextFixedStartMillis?.let { start ->
            if (start > nowMillis && start <= nowMillis + DAY_MS) candidates += start
        }
        if (confirmation != null) {
            val expiry = confirmation.atMillis + WidgetRenderModelBuilder.CONFIRMATION_MS
            if (expiry > nowMillis) candidates += expiry
        }
        return candidates.filter { it > nowMillis + 1_000L }.minOrNull() ?: (nowMillis + MAX_WAIT_MS)
    }
}
