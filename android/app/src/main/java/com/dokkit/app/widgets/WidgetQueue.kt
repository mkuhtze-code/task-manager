package com.dokkit.app.widgets

import org.json.JSONArray
import org.json.JSONObject

/** A capture typed in the Quick capture widget and not yet synced. */
data class QueuedCapture(
    val id: String,
    val text: String,
    val createdAtMillis: Long,
    val orderIndex: Int,
)

/** A task checked off in the Today widget and not yet synced. */
data class QueuedCompletion(
    val taskId: String,
    val completedAtMillis: Long,
)

data class WidgetQueue(
    val captures: List<QueuedCapture> = emptyList(),
    val completions: List<QueuedCompletion> = emptyList(),
) {
    val size: Int get() = captures.size + completions.size
    fun isEmpty(): Boolean = captures.isEmpty() && completions.isEmpty()
}

/**
 * Capture never blocks and never asks questions: the typed words are saved,
 * tidied quietly into one clean line, and nothing is rejected except empty
 * input.
 */
object CaptureText {
    const val MAX_LENGTH = 500

    fun tidy(raw: String?): String? {
        if (raw == null) return null
        val cleaned = raw.replace(Regex("\\s+"), " ").trim()
        if (cleaned.isEmpty()) return null
        return if (cleaned.length > MAX_LENGTH) cleaned.take(MAX_LENGTH).trimEnd() else cleaned
    }
}

object WidgetQueueCodec {

    fun encode(queue: WidgetQueue): String = JSONObject().apply {
        put("captures", JSONArray().apply {
            queue.captures.forEach { capture ->
                put(JSONObject().apply {
                    put("id", capture.id)
                    put("text", capture.text)
                    put("created_at", capture.createdAtMillis)
                    put("order_index", capture.orderIndex)
                })
            }
        })
        put("completions", JSONArray().apply {
            queue.completions.forEach { done ->
                put(JSONObject().apply {
                    put("task_id", done.taskId)
                    put("completed_at", done.completedAtMillis)
                })
            }
        })
    }.toString()

    fun decode(raw: String?): WidgetQueue {
        if (raw.isNullOrBlank()) return WidgetQueue()
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return WidgetQueue()
        val captures = mutableListOf<QueuedCapture>()
        val captureArray = json.optJSONArray("captures")
        if (captureArray != null) {
            for (index in 0 until captureArray.length()) {
                val item = captureArray.optJSONObject(index) ?: continue
                val id = item.optString("id").trim()
                val text = item.optString("text").trim()
                if (id.isEmpty() || text.isEmpty()) continue
                captures += QueuedCapture(
                    id = id,
                    text = text,
                    createdAtMillis = item.optLong("created_at", 0L),
                    orderIndex = item.optInt("order_index", 0),
                )
            }
        }
        val completions = mutableListOf<QueuedCompletion>()
        val completionArray = json.optJSONArray("completions")
        if (completionArray != null) {
            for (index in 0 until completionArray.length()) {
                val item = completionArray.optJSONObject(index) ?: continue
                val taskId = item.optString("task_id").trim()
                if (taskId.isEmpty()) continue
                completions += QueuedCompletion(
                    taskId = taskId,
                    completedAtMillis = item.optLong("completed_at", 0L),
                )
            }
        }
        return WidgetQueue(captures.distinctBy { it.id }, completions.distinctBy { it.taskId })
    }
}

object SnapshotCodec {

    fun encode(snapshot: TodaySnapshot): String = JSONObject().apply {
        put("signed_in", snapshot.signedIn)
        put("fetched_at", snapshot.fetchedAtMillis)
        put("total_open", snapshot.totalOpenCount)
        put("max_order", snapshot.maxOrderIndex)
        put("queued", snapshot.queuedCount)
        put("stale_offline", snapshot.staleOffline)
        put("tasks", JSONArray().apply {
            snapshot.tasks.forEach { task ->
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
                    if (task.pending) put("pending", true)
                })
            }
        })
        snapshot.nextMeeting?.let { meeting ->
            put("next_meeting", JSONObject().apply {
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
    }.toString()

    fun decode(raw: String?): TodaySnapshot? {
        if (raw.isNullOrBlank()) return null
        val json = runCatching { JSONObject(raw) }.getOrNull() ?: return null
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
                    pending = item.optBoolean("pending", false),
                )
            }
        }
        val meetingJson = json.optJSONObject("next_meeting")
        val meeting = meetingJson?.let {
            val id = it.optString("id").trim()
            if (id.isEmpty()) null else WidgetMeeting(
                id = id,
                text = it.optString("text"),
                startAtMillis = if (it.has("start_at")) it.optLong("start_at") else null,
                durationMins = it.optInt("duration_mins", 0),
                kind = it.optString("kind").takeIf { value -> value.isNotEmpty() },
                status = it.optString("status").takeIf { value -> value.isNotEmpty() },
                plannedDate = it.optString("planned_date").takeIf { value -> value.isNotEmpty() },
                source = it.optString("source").takeIf { value -> value.isNotEmpty() },
            )
        }
        return TodaySnapshot(
            signedIn = json.optBoolean("signed_in", false),
            fetchedAtMillis = json.optLong("fetched_at", 0L),
            tasks = tasks,
            totalOpenCount = json.optInt("total_open", tasks.size),
            nextMeeting = meeting,
            maxOrderIndex = json.optInt("max_order", 0),
            queuedCount = json.optInt("queued", 0),
            staleOffline = json.optBoolean("stale_offline", false),
        )
    }
}
