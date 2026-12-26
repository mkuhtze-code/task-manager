package com.dokkit.app.notifications

import org.json.JSONObject

/** JSON codecs for notification settings and the delivery ledger. */
object NotificationCodec {

    fun encodeSettings(settings: NotificationSettings): String = JSONObject().apply {
        put("notification_style", settings.notificationStyle)
        put("notify_tasks", settings.tasks)
        put("notify_meetings", settings.meetings)
        put("notify_incoming", settings.incoming)
        put("notify_daily_plan", settings.dailyPlan)
        put("quiet_hours_enabled", settings.quietHoursEnabled)
        put("quiet_start", settings.quietStart)
        put("quiet_end", settings.quietEnd)
        put("daily_plan_time", settings.dailyPlanTime)
        put("task_reminder_time", settings.taskReminderTime)
        put("meeting_reminder_mins", settings.meetingReminderMins)
    }.toString()

    fun decodeSettings(raw: String?): NotificationSettings {
        if (raw.isNullOrBlank()) return NotificationSettings()
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return NotificationSettings()
        val defaults = NotificationSettings()
        val lead = json.optInt("meeting_reminder_mins", defaults.meetingReminderMins)
        return NotificationSettings(
            notificationStyle = if (json.optString("notification_style") == "silent") "silent" else "default",
            tasks = json.optBoolean("notify_tasks", defaults.tasks),
            meetings = json.optBoolean("notify_meetings", defaults.meetings),
            incoming = json.optBoolean("notify_incoming", defaults.incoming),
            dailyPlan = json.optBoolean("notify_daily_plan", defaults.dailyPlan),
            quietHoursEnabled = json.optBoolean("quiet_hours_enabled", defaults.quietHoursEnabled),
            quietStart = NotificationSettings.normalizeTime(json.optString("quiet_start"))
                ?: defaults.quietStart,
            quietEnd = NotificationSettings.normalizeTime(json.optString("quiet_end"))
                ?: defaults.quietEnd,
            dailyPlanTime = NotificationSettings.normalizeTime(json.optString("daily_plan_time"))
                ?: defaults.dailyPlanTime,
            taskReminderTime = NotificationSettings.normalizeTime(json.optString("task_reminder_time"))
                ?: defaults.taskReminderTime,
            meetingReminderMins = if (lead in NotificationSettings.ALLOWED_LEADS) lead else defaults.meetingReminderMins,
        )
    }

    /** Builds settings from a Supabase user_settings row; missing fields keep defaults. */
    fun settingsFromRow(item: JSONObject): NotificationSettings {
        val defaults = NotificationSettings()
        val lead = item.optInt("meeting_reminder_mins", defaults.meetingReminderMins)
        return NotificationSettings(
            notificationStyle = if (item.optString("notification_style") == "silent") "silent" else "default",
            tasks = item.optBoolean("notify_tasks", defaults.tasks),
            meetings = item.optBoolean("notify_meetings", defaults.meetings),
            incoming = item.optBoolean("notify_incoming", defaults.incoming),
            dailyPlan = item.optBoolean("notify_daily_plan", defaults.dailyPlan),
            quietHoursEnabled = item.optBoolean("quiet_hours_enabled", defaults.quietHoursEnabled),
            quietStart = NotificationSettings.normalizeTime(item.optString("quiet_start"))
                ?: defaults.quietStart,
            quietEnd = NotificationSettings.normalizeTime(item.optString("quiet_end"))
                ?: defaults.quietEnd,
            dailyPlanTime = NotificationSettings.normalizeTime(item.optString("daily_plan_time"))
                ?: defaults.dailyPlanTime,
            taskReminderTime = NotificationSettings.normalizeTime(item.optString("task_reminder_time"))
                ?: defaults.taskReminderTime,
            meetingReminderMins = if (lead in NotificationSettings.ALLOWED_LEADS) lead else defaults.meetingReminderMins,
        )
    }

    fun encodeLedger(ledger: NotificationLedger): String = JSONObject().apply {
        put("fired", JSONObject().apply { ledger.fired.forEach { (k, v) -> put(k, v) } })
        put("snoozed", JSONObject().apply { ledger.snoozed.forEach { (k, v) -> put(k, v) } })
        put("active", JSONObject().apply { ledger.active.forEach { (k, v) -> put(k, v) } })
    }.toString()

    fun decodeLedger(raw: String?): NotificationLedger {
        if (raw.isNullOrBlank()) return NotificationLedger()
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return NotificationLedger()
        return NotificationLedger(
            fired = readMap(json.optJSONObject("fired")),
            snoozed = readMap(json.optJSONObject("snoozed")),
            active = readMap(json.optJSONObject("active")),
        )
    }

    private fun readMap(obj: JSONObject?): Map<String, Long> {
        if (obj == null) return emptyMap()
        val result = linkedMapOf<String, Long>()
        val keys = obj.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            result[key] = obj.optLong(key, 0L)
        }
        return result
    }
}
