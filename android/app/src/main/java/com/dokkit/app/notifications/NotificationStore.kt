package com.dokkit.app.notifications

import android.content.Context
import android.content.SharedPreferences

/**
 * App-private notification storage: cached settings fetched from the user's
 * account, the delivery ledger (fired / snoozed / active), and meeting
 * completions still waiting to reach the server. Nothing here goes into a
 * notification view or a PendingIntent.
 */
class NotificationStore(context: Context) {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun settings(): NotificationSettings =
        NotificationCodec.decodeSettings(prefs.getString(KEY_SETTINGS, null))

    fun saveSettings(settings: NotificationSettings) {
        prefs.edit().putString(KEY_SETTINGS, NotificationCodec.encodeSettings(settings)).apply()
    }

    fun settingsFetchedAt(): Long = prefs.getLong(KEY_SETTINGS_FETCHED_AT, 0L)

    fun setSettingsFetchedAt(atMillis: Long) {
        prefs.edit().putLong(KEY_SETTINGS_FETCHED_AT, atMillis).apply()
    }

    fun ledger(): NotificationLedger =
        NotificationCodec.decodeLedger(prefs.getString(KEY_LEDGER, null))

    fun saveLedger(ledger: NotificationLedger) {
        prefs.edit().putString(KEY_LEDGER, NotificationCodec.encodeLedger(ledger)).apply()
    }

    fun pendingMeetingIds(): Set<String> =
        prefs.getStringSet(KEY_PENDING_MEETINGS, emptySet())?.toSet() ?: emptySet()

    fun addPendingMeeting(meetingId: String) {
        val next = pendingMeetingIds() + meetingId
        prefs.edit().putStringSet(KEY_PENDING_MEETINGS, next).apply()
    }

    fun removePendingMeeting(meetingId: String) {
        val next = pendingMeetingIds() - meetingId
        prefs.edit().putStringSet(KEY_PENDING_MEETINGS, next).apply()
    }

    fun clearPendingMeetings() {
        prefs.edit().remove(KEY_PENDING_MEETINGS).apply()
    }

    companion object {
        private const val PREFS_NAME = "dokkit_notifications"
        private const val KEY_SETTINGS = "settings"
        private const val KEY_SETTINGS_FETCHED_AT = "settings_fetched_at"
        private const val KEY_LEDGER = "ledger"
        private const val KEY_PENDING_MEETINGS = "pending_meetings"
    }
}
