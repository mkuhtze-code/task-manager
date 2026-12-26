package com.dokkit.app

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.TextView
import com.dokkit.app.widgets.WidgetController

/**
 * Small native capture sheet launched from the Quick capture widget. It never
 * opens the WebView and never asks a question: pressing Add saves the typed
 * words to the queue immediately (tidy quietly), shows a short confirmation,
 * and closes.
 */
class QuickCaptureActivity : Activity() {

    private lateinit var input: EditText
    private lateinit var form: View
    private lateinit var confirm: View
    private lateinit var confirmText: TextView
    private var submitted = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!WidgetController.isSignedIn(this)) {
            openToday()
            return
        }
        setContentView(R.layout.activity_quick_capture)
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        input = findViewById(R.id.capture_input)
        form = findViewById(R.id.capture_form)
        confirm = findViewById(R.id.capture_confirm)
        confirmText = findViewById(R.id.capture_confirm_text)

        findViewById<View>(R.id.capture_scrim).setOnClickListener { finish() }
        findViewById<View>(R.id.capture_send).setOnClickListener { submit() }
        input.setOnEditorActionListener { _, actionId, event ->
            val isEnter = event != null && event.keyCode == KeyEvent.KEYCODE_ENTER &&
                event.action == KeyEvent.ACTION_DOWN
            if (actionId == EditorInfo.IME_ACTION_DONE || actionId == EditorInfo.IME_ACTION_GO || isEnter) {
                submit()
                true
            } else {
                false
            }
        }
        input.requestFocus()
        input.postDelayed({
            val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
            imm?.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)
        }, 120)
    }

    private fun submit() {
        if (submitted) return
        submitted = true
        val confirmation = WidgetController.capture(this, input.text?.toString())
        if (confirmation == null) {
            finish()
            return
        }
        val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.hideSoftInputFromWindow(input.windowToken, 0)
        form.visibility = View.GONE
        confirm.visibility = View.VISIBLE
        confirmText.text = confirmation.text
        confirm.alpha = 0f
        confirm.translationY = resources.displayMetrics.density * 8f
        confirm.animate()
            .alpha(1f)
            .translationY(0f)
            .setDuration(180)
            .start()
        input.postDelayed({
            if (!isFinishing) finish()
        }, 700)
    }

    private fun openToday() {
        val intent = Intent(this, MainActivity::class.java).apply {
            putExtra(com.dokkit.app.widgets.WidgetIntents.EXTRA_OPEN_TODAY, true)
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        startActivity(intent)
        finish()
    }
}
