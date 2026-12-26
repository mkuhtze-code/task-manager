package com.dokkit.app.notifications

import com.dokkit.app.BuildConfig
import com.dokkit.app.widgets.PushOutcome
import com.dokkit.app.widgets.WidgetSession
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import org.json.JSONArray
import org.json.JSONObject

/**
 * Small Supabase REST client for notification settings and meeting
 * completion. Uses the signed-in user's own session token and the public
 * publishable key; never the service-role key.
 */
class SupabaseNotificationClient(
    private val baseUrl: String = BuildConfig.SUPABASE_URL,
    private val anonKey: String = BuildConfig.SUPABASE_ANON_KEY,
) {
    private class Response(val code: Int, val body: String)

    private fun request(
        path: String,
        method: String,
        accessToken: String,
        body: String? = null,
        prefer: String? = null,
    ): Response {
        val connection = URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection
        try {
            connection.requestMethod = method
            connection.connectTimeout = 8_000
            connection.readTimeout = 12_000
            connection.setRequestProperty("apikey", anonKey)
            connection.setRequestProperty("Authorization", "Bearer $accessToken")
            connection.setRequestProperty("Accept", "application/json")
            if (prefer != null) connection.setRequestProperty("Prefer", prefer)
            if (body != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { out -> out.write(body.toByteArray(Charsets.UTF_8)) }
            }
            val code = connection.responseCode
            val stream = if (code in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            return Response(code, text)
        } finally {
            connection.disconnect()
        }
    }

    /**
     * Reads the notification preferences from user_settings. Returns null when
     * the request fails or the notification columns are not migrated yet; the
     * caller then keeps its cached settings or defaults.
     */
    fun fetchSettings(session: WidgetSession): NotificationSettings? {
        val columns = "notification_style,notify_tasks,notify_meetings,notify_incoming," +
            "notify_daily_plan,quiet_hours_enabled,quiet_start,quiet_end," +
            "daily_plan_time,task_reminder_time,meeting_reminder_mins"
        val path = "/rest/v1/user_settings?select=${enc(columns)}" +
            "&user_id=eq.${enc(session.userId)}&limit=1"
        return try {
            val response = request(path, "GET", session.accessToken)
            if (response.code != 200) return null
            val array = JSONArray(response.body)
            val item = if (array.length() > 0) array.optJSONObject(0) else null
            item?.let { NotificationCodec.settingsFromRow(it) }
        } catch (_: IOException) {
            null
        } catch (_: Exception) {
            null
        }
    }

    /** Marks a meeting completed on the server. */
    fun completeMeeting(session: WidgetSession, meetingId: String): PushOutcome {
        val body = JSONObject().put("status", "completed").toString()
        val path = "/rest/v1/meetings?id=eq.${enc(meetingId)}&user_id=eq.${enc(session.userId)}"
        return try {
            val response = request(
                path = path,
                method = "PATCH",
                accessToken = session.accessToken,
                body = body,
                prefer = "return=minimal",
            )
            when (response.code) {
                200, 204 -> PushOutcome.OK
                401, 403 -> PushOutcome.UNAUTHORIZED
                else -> PushOutcome.RETRY
            }
        } catch (_: IOException) {
            PushOutcome.RETRY
        } catch (_: Exception) {
            PushOutcome.RETRY
        }
    }

    private fun enc(value: String): String = URLEncoder.encode(value, "UTF-8")
}
