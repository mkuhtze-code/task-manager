package com.dokkit.app.widgets

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * Encrypts the widget session JSON with an Android Keystore AES-GCM key.
 * The key never leaves the keystore; the stored value is base64(iv + cipher).
 * Any failure drops the session instead of writing plaintext tokens.
 */
private object SessionVault {
    private const val KEY_ALIAS = "dokkit_widget_session_key"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val IV_BYTES = 12
    private const val TAG_BITS = 128
    private const val ANDROID_KEYSTORE = "AndroidKeyStore"

    // Robolectric has no Android Keystore provider. JVM unit tests use a
    // process-local key with the same AES-GCM format; device builds always use
    // the Android Keystore key below.
    private val isRobolectric: Boolean =
        android.os.Build.FINGERPRINT.contains("robolectric", ignoreCase = true) ||
            android.os.Build.MANUFACTURER.contains("robolectric", ignoreCase = true)
    private val testKey: SecretKey by lazy {
        javax.crypto.spec.SecretKeySpec(ByteArray(32) { 0x5A }, "AES")
    }

    private fun key(): SecretKey? = runCatching {
        if (isRobolectric) return testKey
        val store = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        (store.getKey(KEY_ALIAS, null) as? SecretKey) ?: run {
            val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
            generator.init(
                KeyGenParameterSpec.Builder(
                    KEY_ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build()
            )
            generator.generateKey()
        }
    }.getOrNull()

    fun encrypt(plain: String): String? = runCatching {
        val secret = key() ?: return null
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, secret)
        val iv = cipher.iv
        val encrypted = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        Base64.encodeToString(iv + encrypted, Base64.NO_WRAP)
    }.getOrNull()

    fun decrypt(encoded: String): String? = runCatching {
        val secret = key() ?: return null
        val payload = Base64.decode(encoded, Base64.NO_WRAP)
        if (payload.size <= IV_BYTES) return null
        val iv = payload.copyOfRange(0, IV_BYTES)
        val encrypted = payload.copyOfRange(IV_BYTES, payload.size)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, secret, GCMParameterSpec(TAG_BITS, iv))
        String(cipher.doFinal(encrypted), Charsets.UTF_8)
    }.getOrNull()
}

/**
 * App-private widget storage. Holds the shared Supabase session (encrypted with
 * Android Keystore), the last remote cache and the offline queue. Nothing here
 * is ever copied into a widget view or a PendingIntent.
 */
class SharedPrefsWidgetStore(context: Context) : WidgetStateStore {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun session(): WidgetSession? {
        val raw = prefs.getString(KEY_SESSION, null) ?: return null
        val json = SessionVault.decrypt(raw)
        if (json == null) {
            prefs.edit().remove(KEY_SESSION).apply()
            return null
        }
        return WidgetSessions.fromJson(json)
    }

    override fun saveSession(session: WidgetSession?) {
        val editor = prefs.edit()
        if (session == null) {
            editor.remove(KEY_SESSION)
        } else {
            val encrypted = SessionVault.encrypt(session.toJson())
            if (encrypted == null) editor.remove(KEY_SESSION) else editor.putString(KEY_SESSION, encrypted)
        }
        editor.apply()
    }

    override fun webNeedsSeed(): Boolean = prefs.getBoolean(KEY_WEB_NEEDS_SEED, false)

    override fun setWebNeedsSeed(value: Boolean) {
        prefs.edit().putBoolean(KEY_WEB_NEEDS_SEED, value).apply()
    }

    override fun loadCache(): RemoteCache {
        val raw = prefs.getString(KEY_CACHE, null)
        if (raw.isNullOrBlank()) return RemoteCache()
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return RemoteCache()
        val tasks = mutableListOf<WidgetTask>()
        val taskArray = json.optJSONArray("tasks")
        if (taskArray != null) {
            for (index in 0 until taskArray.length()) {
                val item = taskArray.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                tasks += WidgetTask(
                    id = id,
                    text = item.optString("text"),
                    status = item.optString("status", "pending"),
                    estimateMins = item.optInt("estimate_mins", 0),
                    dueToday = item.optBoolean("due_today", false),
                    orderIndex = item.optInt("order_index", 0),
                    createdAt = item.optString("created_at"),
                    surfaceDate = item.optString("surface_date").takeIf { it.isNotEmpty() },
                    intendedTime = item.optString("intended_time").takeIf { it.isNotEmpty() },
                    loggedMins = item.optDouble("logged_mins", 0.0).let { if (it.isFinite()) it else 0.0 },
                    startedAt = item.optString("started_at").takeIf { it.isNotEmpty() && it != "null" },
                    timeRole = item.optString("time_role").takeIf { it.isNotEmpty() && it != "null" },
                    dependsOnTaskId = item.optString("depends_on_task_id").takeIf { it.isNotEmpty() && it != "null" },
                    dueDate = item.optString("due_date").takeIf { it.isNotEmpty() },
                    teamOfferId = item.optString("team_offer_id").takeIf { it.isNotEmpty() },
                    teamOfferAcknowledged = item.optBoolean("team_offer_acknowledged", false),
                )
            }
        }
        val meetings = mutableListOf<WidgetMeeting>()
        val meetingArray = json.optJSONArray("meetings")
        if (meetingArray != null) {
            for (index in 0 until meetingArray.length()) {
                val item = meetingArray.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                meetings += WidgetMeeting(
                    id = id,
                    text = item.optString("text"),
                    startAtMillis = if (item.has("start_at")) item.optLong("start_at") else null,
                    durationMins = item.optInt("duration_mins", 0),
                    kind = item.optString("kind").takeIf { it.isNotEmpty() },
                    status = item.optString("status").takeIf { it.isNotEmpty() },
                    plannedDate = item.optString("planned_date").takeIf { it.isNotEmpty() },
                    source = item.optString("source").takeIf { it.isNotEmpty() },
                )
            }
        }
        val events = mutableListOf<WidgetCalendarEvent>()
        val eventArray = json.optJSONArray("events")
        if (eventArray != null) {
            for (index in 0 until eventArray.length()) {
                val item = eventArray.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                val start = item.optLong("start_at", 0L)
                val end = item.optLong("end_at", 0L)
                if (id.isEmpty() || end <= start) continue
                events += WidgetCalendarEvent(
                    id = id,
                    title = item.optString("title"),
                    startAtMillis = start,
                    endAtMillis = end,
                    allDay = item.optBoolean("all_day", false),
                    status = item.optString("status", "confirmed"),
                )
            }
        }
        val workSettings = json.optJSONObject("work_settings")?.let { item ->
            val days = mutableListOf<Int>()
            val dayArray = item.optJSONArray("work_days")
            if (dayArray != null) {
                for (index in 0 until dayArray.length()) {
                    val day = dayArray.optInt(index, -1)
                    if (day in 0..6) days += day
                }
            }
            WidgetWorkSettings(
                workStart = item.optString("work_start", "08:00").takeIf { it.isNotBlank() } ?: "08:00",
                workEnd = item.optString("work_end", "16:00").takeIf { it.isNotBlank() } ?: "16:00",
                workDays = days.ifEmpty { listOf(1, 2, 3, 4, 5) },
            )
        }
        return RemoteCache(
            tasks = tasks,
            meetings = meetings,
            fetchedAtMillis = json.optLong("fetched_at", 0L),
            maxOrderIndex = json.optInt("max_order", 0),
            calendarEvents = events,
            workSettings = workSettings,
        )
    }

    override fun saveCache(cache: RemoteCache) {
        val json = JSONObject().apply {
            put("fetched_at", cache.fetchedAtMillis)
            put("max_order", cache.maxOrderIndex)
            put("tasks", org.json.JSONArray().apply {
                cache.tasks.forEach { task ->
                    put(JSONObject().apply {
                        put("id", task.id)
                        put("text", task.text)
                        put("status", task.status)
                        put("estimate_mins", task.estimateMins)
                        put("due_today", task.dueToday)
                        put("order_index", task.orderIndex)
                        put("created_at", task.createdAt)
                        task.surfaceDate?.let { put("surface_date", it) }
                        task.intendedTime?.let { put("intended_time", it) }
                        if (task.loggedMins > 0.0) put("logged_mins", task.loggedMins)
                        task.startedAt?.let { put("started_at", it) }
                        task.timeRole?.let { put("time_role", it) }
                        task.dependsOnTaskId?.let { put("depends_on_task_id", it) }
                        task.dueDate?.let { put("due_date", it) }
                        task.teamOfferId?.let { put("team_offer_id", it) }
                        if (task.teamOfferAcknowledged) put("team_offer_acknowledged", true)
                    })
                }
            })
            put("meetings", org.json.JSONArray().apply {
                cache.meetings.forEach { meeting ->
                    put(JSONObject().apply {
                        put("id", meeting.id)
                        put("text", meeting.text)
                        meeting.startAtMillis?.let { put("start_at", it) }
                        put("duration_mins", meeting.durationMins)
                        meeting.kind?.let { put("kind", it) }
                        meeting.status?.let { put("status", it) }
                        meeting.plannedDate?.let { put("planned_date", it) }
                        meeting.source?.let { put("source", it) }
                    })
                }
            })
            put("events", org.json.JSONArray().apply {
                cache.calendarEvents.forEach { event ->
                    put(JSONObject().apply {
                        put("id", event.id)
                        put("title", event.title)
                        put("start_at", event.startAtMillis)
                        put("end_at", event.endAtMillis)
                        put("all_day", event.allDay)
                        put("status", event.status)
                    })
                }
            })
            cache.workSettings?.let { settings ->
                put("work_settings", JSONObject().apply {
                    put("work_start", settings.workStart)
                    put("work_end", settings.workEnd)
                    put("work_days", org.json.JSONArray().apply {
                        settings.workDays.forEach { put(it) }
                    })
                })
            }
        }
        prefs.edit().putString(KEY_CACHE, json.toString()).apply()
    }

    override fun queue(): WidgetQueue = WidgetQueueCodec.decode(prefs.getString(KEY_QUEUE, null))

    override fun saveQueue(queue: WidgetQueue) {
        prefs.edit().putString(KEY_QUEUE, WidgetQueueCodec.encode(queue)).apply()
    }

    override fun staleOffline(): Boolean = prefs.getBoolean(KEY_STALE, false)

    override fun setStaleOffline(value: Boolean) {
        prefs.edit().putBoolean(KEY_STALE, value).apply()
    }

    override fun confirmation(): WidgetConfirmation? {
        val text = prefs.getString(KEY_CONFIRM_TEXT, null) ?: return null
        val at = prefs.getLong(KEY_CONFIRM_AT, 0L)
        if (text.isBlank() || at <= 0L) return null
        return WidgetConfirmation(text, at)
    }

    override fun saveConfirmation(confirmation: WidgetConfirmation?) {
        val editor = prefs.edit()
        if (confirmation == null) {
            editor.remove(KEY_CONFIRM_TEXT).remove(KEY_CONFIRM_AT)
        } else {
            editor.putString(KEY_CONFIRM_TEXT, confirmation.text)
                .putLong(KEY_CONFIRM_AT, confirmation.atMillis)
        }
        editor.apply()
    }

    companion object {
        private const val PREFS_NAME = "dokkit_widgets"
        private const val KEY_SESSION = "session"
        private const val KEY_WEB_NEEDS_SEED = "web_needs_seed"
        private const val KEY_CACHE = "cache"
        private const val KEY_QUEUE = "queue"
        private const val KEY_STALE = "stale_offline"
        private const val KEY_CONFIRM_TEXT = "confirm_text"
        private const val KEY_CONFIRM_AT = "confirm_at"
    }
}
