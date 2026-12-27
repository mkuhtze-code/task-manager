package com.dokkit.app.widgets

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class DayRingBitmapTest {
    private val track = Color.rgb(0, 0, 255)
    private val arc = Color.rgb(255, 0, 0)
    private val over = Color.rgb(0, 255, 0)
    private val size = 200f

    private fun draw(state: DayDialState, fraction: Float): Bitmap {
        val bitmap = Bitmap.createBitmap(size.toInt(), size.toInt(), Bitmap.Config.ARGB_8888)
        val canvas = Canvas(bitmap)
        DayRingBitmap.drawRing(canvas, size, state, fraction, track, arc, over)
        return bitmap
    }

    @Test
    fun sweepMatchesDialStates() {
        assertEquals(0f, DayRingBitmap.sweepDegrees(0.5f, DayDialState.OUTSIDE), 0.001f)
        assertEquals(0f, DayRingBitmap.sweepDegrees(0.5f, DayDialState.ENDED), 0.001f)
        assertEquals(180f, DayRingBitmap.sweepDegrees(0.5f, DayDialState.AVAILABLE), 0.001f)
        assertEquals(360f, DayRingBitmap.sweepDegrees(1f, DayDialState.FULL), 0.001f)
        assertEquals(360f, DayRingBitmap.sweepDegrees(1f, DayDialState.OVER), 0.001f)
    }

    @Test
    fun ringDrawsWithoutThrowingForEveryState() {
        for (state in DayDialState.values()) {
            val bitmap = draw(state, 0.5f)
            assertEquals(size.toInt(), bitmap.width)
            assertEquals(size.toInt(), bitmap.height)
        }
    }

    @Test
    fun availableRingFillsHalfTheCircle() {
        val bitmap = draw(DayDialState.AVAILABLE, 0.5f)
        // Start at the top and sweep clockwise: right (25%) is arc, bottom (50%) is cap.
        assertEquals(arc, bitmap.getPixel(180, 100))
        assertEquals(arc, bitmap.getPixel(100, 180))
        // Left (75%) is still the track for a 50% fill.
        assertEquals(track, bitmap.getPixel(20, 100))
    }

    @Test
    fun quarterRingDoesNotPaintTheBottomOrLeft() {
        val bitmap = draw(DayDialState.AVAILABLE, 0.25f)
        assertEquals(arc, bitmap.getPixel(180, 100))
        assertEquals(track, bitmap.getPixel(100, 180))
        assertEquals(track, bitmap.getPixel(20, 100))
    }

    @Test
    fun fullAndOverRingsPaintTheWholeCircle() {
        val full = draw(DayDialState.FULL, 1f)
        for (point in listOf(180 to 100, 100 to 180, 20 to 100, 100 to 20)) {
            assertEquals(Color.rgb(255, 0, 0), full.getPixel(point.first, point.second))
        }
        val overBitmap = draw(DayDialState.OVER, 1f)
        assertEquals(over, overBitmap.getPixel(180, 100))
        // The warm outer rim sits just outside the ring.
        val rimPixel = overBitmap.getPixel(190, 100)
        assertTrue(Color.alpha(rimPixel) > 0)
    }

    @Test
    fun endedAndOutsideRingsShowOnlyTheTrack() {
        for (state in listOf(DayDialState.ENDED, DayDialState.OUTSIDE)) {
            val bitmap = draw(state, 0.5f)
            assertEquals(track, bitmap.getPixel(180, 100))
            assertEquals(track, bitmap.getPixel(20, 100))
            assertEquals(track, bitmap.getPixel(100, 180))
            assertEquals(track, bitmap.getPixel(100, 20))
        }
    }

    @Test
    fun clearRingShowsOnlyTheTrack() {
        val bitmap = draw(DayDialState.CLEAR, 0f)
        assertEquals(track, bitmap.getPixel(180, 100))
        assertEquals(track, bitmap.getPixel(100, 20))
    }
}
