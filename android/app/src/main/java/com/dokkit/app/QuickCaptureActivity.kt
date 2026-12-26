package com.dokkit.app

import android.app.Activity
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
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
        setupWindow()
        window.setSoftInputMode(
            WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE or
                WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE,
        )
        input = findViewById(R.id.capture_input)
        form = findViewById(R.id.capture_form)
        confirm = findViewById(R.id.capture_confirm)
        confirmText = findViewById(R.id.capture_confirm_text)

        applySheetInsets(findViewById(R.id.capture_sheet))

        findViewById<View>(R.id.capture_scrim).setOnClickListener { finish() }
        findViewById<View>(R.id.capture_cancel).setOnClickListener { finish() }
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
        input.post { showKeyboard() }
        input.postDelayed({ showKeyboard() }, 150)
    }

    @Suppress("DEPRECATION")
    private fun setupWindow() {
        // Android 15+ draws edge-to-edge and no longer resizes the window for
        // the keyboard. Handle the system bar and IME insets ourselves so the
        // sheet always sits above the keyboard, on every supported version.
        WindowCompat.setDecorFitsSystemWindows(window, false)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
        val night = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
            Configuration.UI_MODE_NIGHT_YES
        val controller = WindowCompat.getInsetsController(window, window.decorView)
        controller.isAppearanceLightStatusBars = false
        controller.isAppearanceLightNavigationBars = !night
    }

    private fun applySheetInsets(sheet: View) {
        val baseLeft = sheet.paddingLeft
        val baseTop = sheet.paddingTop
        val baseRight = sheet.paddingRight
        val baseBottom = sheet.paddingBottom
        ViewCompat.setOnApplyWindowInsetsListener(sheet) { view, insets ->
            val bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout(),
            )
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            view.setPadding(
                baseLeft + bars.left,
                baseTop,
                baseRight + bars.right,
                baseBottom + maxOf(bars.bottom, ime.bottom),
            )
            insets
        }
        ViewCompat.requestApplyInsets(sheet)
    }

    private fun showKeyboard() {
        if (isFinishing) return
        val imm = getSystemService(INPUT_METHOD_SERVICE) as? InputMethodManager
        imm?.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)
        runCatching {
            WindowCompat.getInsetsController(window, input)
                .show(WindowInsetsCompat.Type.ime())
        }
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
