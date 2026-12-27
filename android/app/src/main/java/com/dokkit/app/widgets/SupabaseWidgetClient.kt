package com.dokkit.app.widgets

import com.dokkit.app.BuildConfig
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import org.json.JSONArray
import org.json.JSONObject

/**
 * Small Supabase REST/GoTrue client for the widgets. Uses the user's own
 * session token and the public publishable key; never the service-role key.
 */
class SupabaseWidgetClient(
    private val baseUrl: String = BuildConfig.SUPABASE_URL,
    private val anonKey: String = BuildConfig.SUPABASE_ANON_KEY,
) : WidgetRemote {

    private class Response(val code: Int, val body: String)

    private fun request(
        path: String,
        method: String,
        accessToken: String? = null,
        body: String? = null,
        prefer: String? = null,
    ): Response {
        val connection = (URL(baseUrl.trimEnd('/') + path).openConnection() as HttpURLConnection)
        try {
            connection.requestMethod = method
            connection.connectTimeout = 8_000
            connection.readTimeout = 12_000
            connection.setRequestProperty("apikey", anonKey)
            connection.setRequestProperty("Accept", "application/json")
            if (accessToken != null) {
                connection.setRequestProperty("Authorization", "Bearer $accessToken")
            }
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

    override fun refresh(session: WidgetSession, nowSeconds: Long): RefreshOutcome {
        return try {
            val body = JSONObject().put("refresh_token", session.refreshToken).toString()
            val response = request(
                path = "/auth/v1/token?grant_type=refresh_token",
                method = "POST",
                body = body,
            )
            when (response.code) {
                200 -> {
                    val next = WidgetSessions.fromRefreshResponse(response.body, session, nowSeconds)
                    if (next != null) RefreshOutcome.Success(next) else RefreshOutcome.Unavailable
                }
                400, 401, 403 -> RefreshOutcome.Revoked
                else -> RefreshOutcome.Unavailable
            }
        } catch (_: IOException) {
            RefreshOutcome.Unavailable
        } catch (_: Exception) {
            RefreshOutcome.Unavailable
        }
    }

    override fun fetchTasks(session: WidgetSession): RemoteResult<List<WidgetTask>> {
        val columns = "id,text,status,estimate_mins,logged_mins,started_at,due_today,due_date,order_index,created_at,surface_date,intended_time,time_role,depends_on_task_id,team_offer_id,team_offer_acknowledged_at"
        val path = "/rest/v1/tasks?select=${enc(columns)}" +
            "&user_id=eq.${enc(session.userId)}" +
            "&status=neq.done" +
            "&order=order_index.asc,created_at.asc" +
            "&limit=500"
        return readList(path, session.accessToken) { array ->
            val tasks = mutableListOf<WidgetTask>()
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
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
                    surfaceDate = item.optString("surface_date").takeIf { it.isNotEmpty() && it != "null" },
                    intendedTime = item.optString("intended_time").takeIf { it.isNotEmpty() && it != "null" },
                    loggedMins = item.optDouble("logged_mins", 0.0).let { if (it.isFinite()) it else 0.0 },
                    startedAt = item.optString("started_at").takeIf { it.isNotEmpty() && it != "null" },
                    timeRole = item.optString("time_role").takeIf { it.isNotEmpty() && it != "null" },
                    dependsOnTaskId = item.optString("depends_on_task_id").takeIf { it.isNotEmpty() && it != "null" },
                    dueDate = item.optString("due_date").takeIf { it.isNotEmpty() && it != "null" },
                    teamOfferId = item.optString("team_offer_id").takeIf { it.isNotEmpty() && it != "null" },
                    teamOfferAcknowledged = item.optString("team_offer_acknowledged_at")
                        .let { it.isNotEmpty() && it != "null" },
                )
            }
            tasks
        }
    }

    override fun fetchMeetings(session: WidgetSession): RemoteResult<List<WidgetMeeting>> {
        val zone = ZoneId.systemDefault()
        val now = Instant.now()
        val today = LocalDate.now(zone).toString()
        val inSevenDays = LocalDate.now(zone).plusDays(7).toString()
        val since = now.minusSeconds(6 * 3600L).toString()
        val columns = "id,text,start_time,duration_mins,kind,status,planned_date,source"
        val filter = "or=(start_time.gte.${enc(since)},and(start_time.is.null,planned_date.gte.${enc(today)},planned_date.lte.${enc(inSevenDays)}))"
        val path = "/rest/v1/meetings?select=${enc(columns)}" +
            "&user_id=eq.${enc(session.userId)}" +
            "&status=in.(scheduled,tentative)" +
            "&source=neq.outlook" +
            "&$filter" +
            "&order=start_time.asc.nullslast" +
            "&limit=100"
        return readList(path, session.accessToken) { array ->
            val meetings = mutableListOf<WidgetMeeting>()
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                val start = item.optString("start_time").takeIf { it.isNotEmpty() && it != "null" }
                meetings += WidgetMeeting(
                    id = id,
                    text = item.optString("text"),
                    startAtMillis = start?.let { parseTimestamp(it) },
                    durationMins = item.optInt("duration_mins", 0),
                    kind = item.optString("kind").takeIf { it.isNotEmpty() && it != "null" },
                    status = item.optString("status").takeIf { it.isNotEmpty() && it != "null" },
                    plannedDate = item.optString("planned_date").takeIf { it.isNotEmpty() && it != "null" },
                    source = item.optString("source").takeIf { it.isNotEmpty() && it != "null" },
                )
            }
            meetings
        }
    }

    override fun fetchCalendarEvents(session: WidgetSession): RemoteResult<List<WidgetCalendarEvent>> {
        val zone = ZoneId.systemDefault()
        val dayStart = LocalDate.now(zone).atStartOfDay(zone).toInstant().toString()
        val dayEnd = LocalDate.now(zone).plusDays(1).atStartOfDay(zone).toInstant().toString()
        val columns = "id,title,start_at,end_at,all_day,status"
        val path = "/rest/v1/calendar_events?select=${enc(columns)}" +
            "&user_id=eq.${enc(session.userId)}" +
            "&status=neq.cancelled" +
            "&start_at=gte.${enc(dayStart)}" +
            "&start_at=lte.${enc(dayEnd)}" +
            "&order=start_at.asc" +
            "&limit=100"
        return readList(path, session.accessToken) { array ->
            val events = mutableListOf<WidgetCalendarEvent>()
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                if (id.isEmpty()) continue
                val start = parseTimestamp(item.optString("start_at")) ?: continue
                val end = parseTimestamp(item.optString("end_at")) ?: continue
                if (end <= start) continue
                events += WidgetCalendarEvent(
                    id = id,
                    title = item.optString("title"),
                    startAtMillis = start,
                    endAtMillis = end,
                    allDay = item.optBoolean("all_day", false),
                    status = item.optString("status", "confirmed"),
                )
            }
            events
        }
    }

    override fun fetchSettings(session: WidgetSession): RemoteResult<WidgetWorkSettings?> {
        val columns = "work_start,work_end,work_days"
        val path = "/rest/v1/user_settings?select=${enc(columns)}" +
            "&user_id=eq.${enc(session.userId)}" +
            "&limit=1"
        val result = readList(path, session.accessToken) { array ->
            val items = mutableListOf<WidgetWorkSettings>()
            val item = array.optJSONObject(0) ?: return@readList items
            val days = mutableListOf<Int>()
            val dayArray = item.optJSONArray("work_days")
            if (dayArray != null) {
                for (index in 0 until dayArray.length()) {
                    val day = dayArray.optInt(index, -1)
                    if (day in 0..6) days += day
                }
            }
            items += WidgetWorkSettings(
                workStart = item.optString("work_start").takeIf { it.isNotBlank() && it != "null" } ?: "08:00",
                workEnd = item.optString("work_end").takeIf { it.isNotBlank() && it != "null" } ?: "16:00",
                workDays = days.ifEmpty { listOf(1, 2, 3, 4, 5) },
            )
            items
        }
        return when (result) {
            is RemoteResult.Success -> RemoteResult.Success(result.value.firstOrNull())
            RemoteResult.Unauthorized -> RemoteResult.Unauthorized
            RemoteResult.Retry -> RemoteResult.Retry
        }
    }

    private fun <T> readList(path: String, accessToken: String, parse: (JSONArray) -> List<T>): RemoteResult<List<T>> {
        return try {
            val response = request(path, "GET", accessToken)
            when (response.code) {
                200 -> {
                    val array = runCatching { JSONArray(response.body) }.getOrNull()
                    if (array != null) RemoteResult.Success(parse(array)) else RemoteResult.Retry
                }
                401, 403 -> RemoteResult.Unauthorized
                else -> RemoteResult.Retry
            }
        } catch (_: IOException) {
            RemoteResult.Retry
        } catch (_: Exception) {
            RemoteResult.Retry
        }
    }

    override fun insertCapture(session: WidgetSession, capture: QueuedCapture, today: String): PushOutcome {
        val body = JSONObject().apply {
            put("id", capture.id)
            put("user_id", session.userId)
            put("text", capture.text)
            put("status", "pending")
            put("source", "came_up")
            put("estimate_mins", 0)
            put("due_today", false)
            put("order_index", capture.orderIndex)
            put("surface_date", today)
            put("original_input", capture.text)
            put("info", "")
        }.toString()
        return try {
            val response = request(
                path = "/rest/v1/tasks",
                method = "POST",
                accessToken = session.accessToken,
                body = body,
                prefer = "return=minimal,resolution=ignore-duplicates",
            )
            when (response.code) {
                200, 201, 204 -> PushOutcome.OK
                409 -> PushOutcome.OK
                401, 403 -> PushOutcome.UNAUTHORIZED
                else -> PushOutcome.RETRY
            }
        } catch (_: IOException) {
            PushOutcome.RETRY
        } catch (_: Exception) {
            PushOutcome.RETRY
        }
    }

    override fun completeTask(session: WidgetSession, completion: QueuedCompletion): PushOutcome {
        val body = JSONObject().apply {
            put("status", "done")
            put("started_at", JSONObject.NULL)
            put("completed_at", Instant.ofEpochMilli(completion.completedAtMillis).toString())
        }.toString()
        val path = "/rest/v1/tasks?id=eq.${enc(completion.taskId)}&user_id=eq.${enc(session.userId)}"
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

    private fun parseTimestamp(value: String): Long? {
        return runCatching { OffsetDateTime.parse(value).toInstant().toEpochMilli() }
            .recoverCatching { Instant.parse(value).toEpochMilli() }
            .getOrNull()
    }
}
