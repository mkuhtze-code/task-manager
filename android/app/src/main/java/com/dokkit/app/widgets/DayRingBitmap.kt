package com.dokkit.app.widgets

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF

/**
 * Draws the Day Ring into a Canvas. RemoteViews cannot draw arcs, so the
 * renderer paints this into a Bitmap and sets it on an ImageView.
 *
 * The look mirrors components/today/DayDial.tsx: a round track, the rest-of-day
 * fill from the top clockwise, rounded caps, and a warm outer rim when over.
 */
object DayRingBitmap {
    const val SIZE_PX = 256

    /** Arc sweep in degrees for the dial state and clamped ratio. */
    fun sweepDegrees(fillFraction: Float, state: DayDialState): Float {
        if (state == DayDialState.OUTSIDE || state == DayDialState.ENDED) return 0f
        return 360f * fillFraction.coerceIn(0f, 1f)
    }

    fun radius(sizePx: Float): Float = sizePx * 0.40f

    fun strokeWidth(sizePx: Float): Float = maxOf(2f, sizePx * 0.055f)

    fun drawRing(
        canvas: Canvas,
        sizePx: Float,
        state: DayDialState,
        fillFraction: Float,
        trackColor: Int,
        arcColor: Int,
        overColor: Int,
    ) {
        val center = sizePx / 2f
        val radius = radius(sizePx)
        val stroke = strokeWidth(sizePx)
        val trackPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = stroke
            strokeCap = Paint.Cap.ROUND
            color = trackColor
        }
        canvas.drawCircle(center, center, radius, trackPaint)

        val sweep = sweepDegrees(fillFraction, state)
        if (sweep <= 0f) return

        val paint = Paint(trackPaint).apply {
            color = if (state == DayDialState.OVER) overColor else arcColor
        }
        if (state == DayDialState.OVER) {
            val rimPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
                style = Paint.Style.STROKE
                strokeWidth = maxOf(1.5f, sizePx * 0.016f)
                color = overColor
                alpha = 150
            }
            canvas.drawCircle(center, center, radius + stroke * 0.95f, rimPaint)
        }
        val rect = RectF(center - radius, center - radius, center + radius, center + radius)
        if (sweep >= 359.5f) {
            canvas.drawCircle(center, center, radius, paint)
        } else {
            canvas.drawArc(rect, -90f, sweep, false, paint)
        }
    }
}
