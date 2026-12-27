package com.dokkit.app.widgets

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import com.dokkit.app.R
import java.time.ZoneId

/**
 * Builds the RemoteViews for the three widget surfaces from the pure render
 * model. Static structure lives in layouts; only text, visibility, colours
 * and click targets change at runtime.
 */
class WidgetRenderer(private val context: Context) {

    enum class TodaySize(val layoutId: Int, val rows: Int) {
        COMPACT(R.layout.widget_today_compact, 2),
        LIST(R.layout.widget_today_list, 4),
    }

    fun renderToday(snapshot: TodaySnapshot, size: TodaySize, nowMillis: Long = System.currentTimeMillis()): RemoteViews {
        val zone = ZoneId.systemDefault()
        val model = WidgetRenderModelBuilder.buildToday(snapshot, nowMillis, zone, size.rows)
        val views = RemoteViews(context.packageName, size.layoutId)
        val openToday = WidgetIntents.openToday(context)

        views.setOnClickPendingIntent(R.id.widget_root, openToday)
        views.setTextViewText(R.id.widget_title, model.title)

        if (size == TodaySize.LIST) {
            views.setTextViewText(R.id.widget_date, model.dateLabel)
        }

        if (model.signInPrompt) {
            views.setViewVisibility(R.id.widget_count, View.GONE)
            views.setViewVisibility(R.id.widget_tasks, View.GONE)
            views.setViewVisibility(R.id.widget_empty, View.GONE)
            views.setViewVisibility(R.id.widget_meeting, View.GONE)
            if (size == TodaySize.LIST) views.setViewVisibility(R.id.widget_footer_row, View.GONE)
            else views.setViewVisibility(R.id.widget_footer, View.GONE)
            views.setViewVisibility(R.id.widget_signin, View.VISIBLE)
            views.setTextViewText(R.id.widget_signin_title, "Sign in to see your day.")
            views.setTextViewText(R.id.widget_signin_hint, "Tap to open Dokkit")
            return views
        }

        views.setViewVisibility(R.id.widget_signin, View.GONE)

        if (model.countLabel.isBlank()) {
            views.setViewVisibility(R.id.widget_count, View.GONE)
        } else {
            views.setViewVisibility(R.id.widget_count, View.VISIBLE)
            views.setTextViewText(R.id.widget_count, model.countLabel)
        }

        val rowIds = intArrayOf(
            R.id.widget_task_row_1,
            R.id.widget_task_row_2,
            R.id.widget_task_row_3,
            R.id.widget_task_row_4,
        )
        val checkIds = intArrayOf(
            R.id.widget_task_check_1,
            R.id.widget_task_check_2,
            R.id.widget_task_check_3,
            R.id.widget_task_check_4,
        )
        val textIds = intArrayOf(
            R.id.widget_task_text_1,
            R.id.widget_task_text_2,
            R.id.widget_task_text_3,
            R.id.widget_task_text_4,
        )
        val metaIds = intArrayOf(
            R.id.widget_task_meta_1,
            R.id.widget_task_meta_2,
            R.id.widget_task_meta_3,
            R.id.widget_task_meta_4,
        )
        val ink = ContextCompat.getColor(context, R.color.widget_ink)
        val muted = ContextCompat.getColor(context, R.color.widget_muted)
        for (index in 0 until size.rows) {
            val row = model.tasks.getOrNull(index)
            if (row == null) {
                views.setViewVisibility(rowIds[index], View.GONE)
                continue
            }
            views.setViewVisibility(rowIds[index], View.VISIBLE)
            views.setTextViewText(textIds[index], row.text)
            views.setTextColor(textIds[index], if (row.pending) muted else ink)
            if (row.meta.isBlank()) {
                views.setViewVisibility(metaIds[index], View.GONE)
            } else {
                views.setViewVisibility(metaIds[index], View.VISIBLE)
                views.setTextViewText(metaIds[index], row.meta)
            }
            views.setImageViewResource(checkIds[index], R.drawable.widget_check_ring)
            if (row.pending || !WidgetIntents.isTaskId(row.id)) {
                views.setOnClickPendingIntent(rowIds[index], openToday)
                views.setOnClickPendingIntent(checkIds[index], openToday)
            } else {
                views.setOnClickPendingIntent(rowIds[index], openToday)
                views.setOnClickPendingIntent(checkIds[index], WidgetIntents.toggleTask(context, row.id))
            }
        }
        views.setViewVisibility(R.id.widget_tasks, if (model.tasks.isEmpty()) View.GONE else View.VISIBLE)

        if (model.empty) {
            views.setViewVisibility(R.id.widget_empty, View.VISIBLE)
            views.setTextViewText(
                R.id.widget_empty_title,
                model.emptyHint ?: if (snapshot.fetchedAtMillis == 0L) "Updating…" else "Your day is clear.",
            )
            views.setTextViewText(R.id.widget_empty_hint, "Tap to open Today")
        } else {
            views.setViewVisibility(R.id.widget_empty, View.GONE)
        }

        val meeting = model.meeting
        if (meeting == null) {
            views.setViewVisibility(R.id.widget_meeting, View.GONE)
        } else {
            views.setViewVisibility(R.id.widget_meeting, View.VISIBLE)
            if (size == TodaySize.LIST) {
                views.setTextViewText(R.id.widget_meeting_title, meeting.title)
                if (meeting.text.isBlank()) {
                    views.setViewVisibility(R.id.widget_meeting_text, View.GONE)
                } else {
                    views.setViewVisibility(R.id.widget_meeting_text, View.VISIBLE)
                    views.setTextViewText(R.id.widget_meeting_text, meeting.text)
                }
            } else {
                val line = if (meeting.text.isBlank()) meeting.title else "${meeting.title} · ${meeting.text}"
                views.setTextViewText(R.id.widget_meeting_line, line)
            }
        }

        if (size == TodaySize.LIST) {
            val showFooter = model.footer != null || model.updatedLabel != null
            views.setViewVisibility(R.id.widget_footer_row, if (showFooter) View.VISIBLE else View.GONE)
            views.setTextViewText(R.id.widget_footer, model.footer.orEmpty())
            if (model.updatedLabel == null) {
                views.setViewVisibility(R.id.widget_updated, View.GONE)
            } else {
                views.setViewVisibility(R.id.widget_updated, View.VISIBLE)
                views.setTextViewText(R.id.widget_updated, model.updatedLabel)
            }
        } else {
            val footer = model.footer
            if (footer == null) {
                views.setViewVisibility(R.id.widget_footer, View.GONE)
            } else {
                views.setViewVisibility(R.id.widget_footer, View.VISIBLE)
                views.setTextViewText(R.id.widget_footer, footer)
            }
        }
        return views
    }

    fun renderDayRing(snapshot: TodaySnapshot, nowMillis: Long = System.currentTimeMillis()): RemoteViews {
        val zone = ZoneId.systemDefault()
        val model = WidgetRenderModelBuilder.buildDayRing(snapshot, nowMillis, zone)
        val views = RemoteViews(context.packageName, R.layout.widget_day_ring)
        val openToday = WidgetIntents.openToday(context)
        views.setOnClickPendingIntent(R.id.widget_root, openToday)
        views.setOnClickPendingIntent(R.id.widget_ring_image, openToday)
        views.setOnClickPendingIntent(R.id.widget_ring_centre, openToday)

        if (model.signInPrompt) {
            views.setViewVisibility(R.id.widget_ring_stage, View.GONE)
            views.setViewVisibility(R.id.widget_ring_next, View.GONE)
            views.setViewVisibility(R.id.widget_ring_footer, View.GONE)
            views.setViewVisibility(R.id.widget_ring_signin, View.VISIBLE)
            views.setTextViewText(R.id.widget_ring_signin_title, "Sign in to see your day.")
            views.setTextViewText(R.id.widget_ring_signin_hint, "Tap to open Dokkit")
            return views
        }

        views.setViewVisibility(R.id.widget_ring_signin, View.GONE)
        views.setViewVisibility(R.id.widget_ring_stage, View.VISIBLE)

        val track = ContextCompat.getColor(context, R.color.widget_ring_track)
        val arc = ContextCompat.getColor(context, R.color.widget_ring_arc)
        val over = ContextCompat.getColor(context, R.color.widget_ring_over)
        val bitmap = Bitmap.createBitmap(DayRingBitmap.SIZE_PX, DayRingBitmap.SIZE_PX, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        DayRingBitmap.drawRing(
            canvas = canvas,
            sizePx = DayRingBitmap.SIZE_PX.toFloat(),
            state = model.state,
            fillFraction = model.fillFraction,
            trackColor = track,
            arcColor = arc,
            overColor = over,
        )
        views.setImageViewBitmap(R.id.widget_ring_image, bitmap)

        views.setTextViewText(R.id.widget_ring_percent, model.headline)
        views.setTextColor(
            R.id.widget_ring_percent,
            if (model.state == DayDialState.OVER) over else ContextCompat.getColor(context, R.color.widget_ink),
        )
        views.setTextViewText(R.id.widget_ring_state, model.stateLabel)

        val next = model.nextLine
        if (next.isNullOrBlank()) {
            views.setViewVisibility(R.id.widget_ring_next, View.GONE)
        } else {
            views.setViewVisibility(R.id.widget_ring_next, View.VISIBLE)
            views.setTextViewText(R.id.widget_ring_next, next)
        }

        val footer = model.footerLine
        if (footer.isNullOrBlank()) {
            views.setViewVisibility(R.id.widget_ring_footer, View.GONE)
        } else {
            views.setViewVisibility(R.id.widget_ring_footer, View.VISIBLE)
            views.setTextViewText(R.id.widget_ring_footer, footer)
        }
        return views
    }

    fun renderQuickCapture(
        signedIn: Boolean,
        queuedCount: Int,
        confirmation: WidgetConfirmation?,
        nowMillis: Long = System.currentTimeMillis(),
    ): RemoteViews {
        val model = WidgetRenderModelBuilder.buildQuickCapture(signedIn, queuedCount, confirmation, nowMillis)
        val views = RemoteViews(context.packageName, R.layout.widget_quick_capture)
        views.setTextViewText(R.id.widget_capture_title, model.title)
        if (model.hint.isNullOrBlank()) {
            views.setViewVisibility(R.id.widget_capture_hint, View.GONE)
        } else {
            views.setViewVisibility(R.id.widget_capture_hint, View.VISIBLE)
            views.setTextViewText(R.id.widget_capture_hint, model.hint)
        }
        if (model.confirming) {
            views.setInt(R.id.widget_capture_icon, "setBackgroundResource", R.drawable.widget_capture_confirm_bg)
            views.setImageViewResource(R.id.widget_capture_icon, R.drawable.ic_widget_check)
            views.setViewVisibility(R.id.widget_capture_arrow, View.GONE)
        } else {
            views.setInt(R.id.widget_capture_icon, "setBackgroundResource", R.drawable.widget_capture_icon_bg)
            views.setImageViewResource(R.id.widget_capture_icon, R.drawable.ic_widget_plus)
            views.setViewVisibility(R.id.widget_capture_arrow, View.VISIBLE)
        }
        val target = if (model.signedIn) {
            WidgetIntents.openCapture(context)
        } else {
            WidgetIntents.openToday(context)
        }
        views.setOnClickPendingIntent(R.id.widget_root, target)
        return views
    }
}
