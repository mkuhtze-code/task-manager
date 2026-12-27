package com.dokkit.app

import android.content.Context
import android.graphics.Color
import android.view.View
import android.widget.EditText
import android.widget.TextView
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.dokkit.app.widgets.WidgetController
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class QuickCaptureActivityTest {

    private val app: Context
        get() = RuntimeEnvironment.getApplication()

    @Before
    fun clearStore() {
        app.getSharedPreferences("dokkit_widgets", Context.MODE_PRIVATE)
            .edit()
            .clear()
            .commit()
    }

    @Test
    fun captureScreenHasVisibleFocusedInputAndClearActions() {
        signIn()
        val activity = Robolectric.buildActivity(QuickCaptureActivity::class.java).setup().get()

        val sheet = activity.findViewById<View>(R.id.capture_sheet)
        val input = activity.findViewById<EditText>(R.id.capture_input)
        val send = activity.findViewById<View>(R.id.capture_send)
        val cancel = activity.findViewById<View>(R.id.capture_cancel)
        val form = activity.findViewById<View>(R.id.capture_form)
        val confirm = activity.findViewById<View>(R.id.capture_confirm)

        assertEquals(View.VISIBLE, sheet.visibility)
        assertTrue(sheet.isShown)
        assertEquals(View.VISIBLE, input.visibility)
        assertTrue(input.isShown)
        assertTrue(input.hasFocus())
        assertNotNull(input.background)
        assertEquals(activity.getColor(R.color.widget_ink), input.currentTextColor)
        assertEquals(activity.getColor(R.color.widget_muted), input.currentHintTextColor)
        assertEquals(View.VISIBLE, send.visibility)
        assertTrue(send.isShown)
        assertEquals(View.VISIBLE, cancel.visibility)
        assertTrue(cancel.isShown)
        assertEquals(View.VISIBLE, form.visibility)
        assertEquals(View.GONE, confirm.visibility)
    }

    @Test
    fun captureScreenLiftsTheSheetAboveTheKeyboard() {
        signIn()
        val activity = Robolectric.buildActivity(QuickCaptureActivity::class.java).setup().get()
        val sheet = activity.findViewById<View>(R.id.capture_sheet)

        val basePadding = sheet.paddingBottom
        val insets = WindowInsetsCompat.Builder()
            .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.of(0, 72, 0, 48))
            .setInsets(WindowInsetsCompat.Type.ime(), Insets.of(0, 0, 0, 640))
            .build()
        ViewCompat.dispatchApplyWindowInsets(sheet, insets)

        assertEquals(basePadding + 640, sheet.paddingBottom)
    }

    @Test
    @Config(sdk = [35], qualifiers = "night")
    fun captureScreenUsesReadableDarkModeText() {
        signIn()
        val activity = Robolectric.buildActivity(QuickCaptureActivity::class.java).setup().get()
        val input = activity.findViewById<EditText>(R.id.capture_input)

        assertEquals(Color.parseColor("#EDF1F3"), input.currentTextColor)
        assertNotNull(input.background)
        assertTrue(input.isShown)
    }

    @Test
    fun sendSavesTheTypedCaptureAndShowsConfirmation() {
        signIn()
        val activity = Robolectric.buildActivity(QuickCaptureActivity::class.java).setup().get()
        val input = activity.findViewById<EditText>(R.id.capture_input)
        val send = activity.findViewById<View>(R.id.capture_send)
        val form = activity.findViewById<View>(R.id.capture_form)
        val confirm = activity.findViewById<View>(R.id.capture_confirm)
        val confirmText = activity.findViewById<TextView>(R.id.capture_confirm_text)

        input.setText("  Call   the glazier  ")
        send.performClick()

        val queue = WidgetController.store(activity).queue()
        assertEquals(listOf("Call the glazier"), queue.captures.map { it.text })
        assertEquals("Call the glazier", WidgetController.store(activity).confirmation()?.text)
        assertEquals(View.GONE, form.visibility)
        assertEquals(View.VISIBLE, confirm.visibility)
        assertEquals("Call the glazier", confirmText.text.toString())
    }

    @Test
    fun cancelClosesWithoutSaving() {
        signIn()
        val activity = Robolectric.buildActivity(QuickCaptureActivity::class.java).setup().get()
        val input = activity.findViewById<EditText>(R.id.capture_input)
        val cancel = activity.findViewById<View>(R.id.capture_cancel)

        input.setText("Leave this alone")
        cancel.performClick()

        assertTrue(activity.isFinishing)
        assertTrue(WidgetController.store(activity).queue().captures.isEmpty())
    }

    private fun signIn() {
        val session = """{"access_token":"${jwt("user-1")}","refresh_token":"refresh-1","expires_at":9999999999,"user_id":""}"""
        assertTrue(WidgetController.publishSession(app, session))
    }

    private fun jwt(subject: String): String {
        val header = Base64.getUrlEncoder().withoutPadding().encodeToString("{\"alg\":\"HS256\"}".toByteArray())
        val payload = Base64.getUrlEncoder().withoutPadding()
            .encodeToString("{\"sub\":\"$subject\",\"exp\":9999999999}".toByteArray())
        return "$header.$payload.signature"
    }
}
