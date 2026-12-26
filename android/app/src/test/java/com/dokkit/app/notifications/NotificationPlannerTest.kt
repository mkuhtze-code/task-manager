package com.dokkit.app.notifications

import java.time.ZoneId
import java.time.ZonedDateTime
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationPlannerTest {
    private val zone = ZoneId.of("Pacific/Auckland")

    // December 2026 in Pacific/Auckland (NZDT, UTC+13).
    private fun moment(day: Int, hour: Int, minute: Int = 0): Long =
        ZonedDateTime.of(2026, 12, day, hour, minute, 0, 0, zone).toInstant().toEpochMilli()

    private fun settings(
        dailyPlan: Boolean = false,
        tasks: Boolean = true,
        meetings: Boolean = true,
        incoming: Boolean = true,
        quietHoursEnabled: Boolean = true,
        quietStart: String = "21:00",
        quietEnd: String = "07:00",
        dailyPlanTime: String = "08:00",
        taskReminderTime: String = "09:00",
        meetingReminderMins: Int = 15,
    ) = NotificationSettings(
        tasks = tasks,
        meetings = meetings,
        incoming = incoming,
        dailyPlan = dailyPlan,
        quietHoursEnabled = quietHoursEnabled,
        quietStart = quietStart,
        quietEnd = quietEnd,
        dailyPlanTime = dailyPlanTime,
        taskReminderTime = taskReminderTime,
        meetingReminderMins = meetingReminderMins,
    )

    private fun task(
        id: String = "task-1",
        text: String = "Send quote to Sam",
        status: String = "pending",
        dueToday: Boolean = false,
        dueDate: String? = null,
        surfaceDate: String? = null,
        intendedTime: String? = null,
        createdAtMillis: Long? = null,
        teamOfferId: String? = null,
        teamOfferAcknowledged: Boolean = false,
    ) = NotificationTask(
        id = id,
        text = text,
        status = status,
        dueToday = dueToday,
        dueDate = dueDate,
        surfaceDate = surfaceDate,
        intendedTime = intendedTime,
        createdAtMillis = createdAtMillis,
        teamOfferId = teamOfferId,
        teamOfferAcknowledged = teamOfferAcknowledged,
    )

    private fun meeting(
        id: String = "meeting-1",
        text: String = "Supplier review",
        startAtMillis: Long? = null,
        durationMins: Int = 30,
        kind: String? = "call",
        status: String? = "scheduled",
        source: String? = "manual",
    ) = NotificationMeeting(
        id = id,
        text = text,
        startAtMillis = startAtMillis,
        durationMins = durationMins,
        kind = kind,
        status = status,
        source = source,
    )

    @Test
    fun settingsCodecRoundTripsAndNormalizesInvalidValues() {
        val original = NotificationSettings(
            notificationStyle = "silent",
            tasks = false,
            meetings = false,
            incoming = false,
            dailyPlan = false,
            quietHoursEnabled = false,
            quietStart = "22:30",
            quietEnd = "06:45",
            dailyPlanTime = "07:15",
            taskReminderTime = "08:45",
            meetingReminderMins = 30,
        )
        assertEquals(original, NotificationCodec.decodeSettings(NotificationCodec.encodeSettings(original)))

        val decoded = NotificationCodec.decodeSettings(
            """{"notification_style":"weird","notify_tasks":false,"quiet_start":"bad","meeting_reminder_mins":7}"""
        )
        assertEquals("default", decoded.notificationStyle)
        assertEquals(false, decoded.tasks)
        assertEquals("21:00", decoded.quietStart)
        assertEquals(15, decoded.meetingReminderMins)
        assertEquals("07:15", NotificationSettings.normalizeTime("07:15:00"))
        assertEquals(null, NotificationSettings.normalizeTime("24:00"))
    }

    @Test
    fun ledgerCodecRoundTrips() {
        val ledger = NotificationLedger(
            fired = mapOf("task:t:2026-12-26" to 100L),
            snoozed = mapOf("meeting:m:1" to 200L),
            active = mapOf("incoming:i" to 300L),
        )
        assertEquals(ledger, NotificationCodec.decodeLedger(NotificationCodec.encodeLedger(ledger)))
        assertEquals(NotificationLedger(), NotificationCodec.decodeLedger(null))
    }

    @Test
    fun quietHoursOvernightAndSameDay() {
        val base = settings()
        assertTrue(NotificationPlanner.isQuietAt(moment(26, 22), zone, base))
        assertTrue(NotificationPlanner.isQuietAt(moment(27, 6, 30), zone, base))
        assertTrue(!NotificationPlanner.isQuietAt(moment(27, 7), zone, base))
        assertEquals(moment(27, 7), NotificationPlanner.quietAdjusted(moment(26, 22), zone, base))
        assertEquals(moment(27, 7), NotificationPlanner.quietAdjusted(moment(27, 6, 30), zone, base))
        assertEquals(moment(26, 14), NotificationPlanner.quietAdjusted(moment(26, 14), zone, base))

        val daytime = settings(quietStart = "13:00", quietEnd = "14:00")
        assertEquals(moment(26, 14), NotificationPlanner.quietAdjusted(moment(26, 13, 20), zone, daytime))

        val off = settings(quietHoursEnabled = false)
        assertEquals(moment(26, 22), NotificationPlanner.quietAdjusted(moment(26, 22), zone, off))
    }

    @Test
    fun taskPlannedForTimeFiresAtThatTimeWithActions() {
        val t = task(intendedTime = "14:30")
        val plan = NotificationPlanner.plan(
            moment(26, 14, 30), zone, settings(), listOf(t), emptyList(), NotificationLedger(),
        )
        assertEquals(1, plan.alerts.size)
        val alert = plan.alerts[0]
        assertEquals(NotificationKind.TASK, alert.kind)
        assertEquals("Send quote to Sam", alert.title)
        assertEquals("Planned for 2:30p.", alert.body)
        assertEquals("/app?task=task-1&open=1", alert.destination)
        assertEquals(listOf("done", "snooze-short", "snooze-later"), alert.actions.map { it.action })

        val early = NotificationPlanner.plan(
            moment(26, 14, 0), zone, settings(), listOf(t), emptyList(), NotificationLedger(),
        )
        assertTrue(early.alerts.isEmpty())
    }

    @Test
    fun dueTodayAndOverdueTaskRules() {
        val dueWithTime = NotificationPlanner.plan(
            moment(26, 16), zone, settings(),
            listOf(task(dueToday = true, intendedTime = "16:00")), emptyList(), NotificationLedger(),
        )
        assertEquals("Due today · planned for 4p.", dueWithTime.alerts[0].body)

        val dueNoTime = NotificationPlanner.plan(
            moment(26, 9), zone, settings(),
            listOf(task(dueDate = "2026-12-26")), emptyList(), NotificationLedger(),
        )
        assertEquals("Due today.", dueNoTime.alerts[0].body)

        val overdue = NotificationPlanner.plan(
            moment(26, 9), zone, settings(),
            listOf(task(dueDate = "2026-12-23", intendedTime = "15:00")), emptyList(), NotificationLedger(),
        )
        assertEquals("Still open — was due Wed 23 Dec.", overdue.alerts[0].body)

        val none = NotificationPlanner.plan(
            moment(26, 9), zone, settings(),
            listOf(
                task(id = "a", dueToday = true, status = "done"),
                task(id = "b", dueToday = true, surfaceDate = "2026-12-27"),
                task(id = "c", dueDate = "2026-12-28", intendedTime = "09:00"),
            ),
            emptyList(),
            NotificationLedger(),
        )
        assertTrue(none.alerts.isEmpty())
    }

    @Test
    fun sameTaskIsNotRemindedTwiceInOneDay() {
        val at = moment(26, 9)
        val t = task(dueToday = true)
        val first = NotificationPlanner.plan(at, zone, settings(), listOf(t), emptyList(), NotificationLedger())
        assertEquals(1, first.alerts.size)
        val ledger = NotificationPlanner.markShown(NotificationLedger(), at, first.alerts[0])

        val later = NotificationPlanner.plan(
            moment(26, 9, 30), zone, settings(), listOf(t), emptyList(), ledger,
        )
        assertTrue(later.alerts.isEmpty())

        // Even an earlier day's reminder for the same task fired today blocks a repeat.
        val carried = NotificationLedger(fired = mapOf("task:task-1:2026-12-25" to moment(26, 7)))
        val noRepeat = NotificationPlanner.plan(
            moment(26, 9), zone, settings(),
            listOf(task(dueDate = "2026-12-25")), emptyList(), carried,
        )
        assertTrue(noRepeat.alerts.isEmpty())

        // The next day a still-open task is reminded again.
        val tomorrow = NotificationPlanner.plan(
            moment(27, 9), zone, settings(),
            listOf(task(dueDate = "2026-12-26")), emptyList(), ledger,
        )
        assertEquals("task:task-1:2026-12-27", tomorrow.alerts[0].key)
    }

    @Test
    fun eveningTaskReminderInsideQuietHoursStaysQuietUntilNextMorning() {
        val eveningTask = task(id = "late", intendedTime = "22:00", dueToday = true)
        val quietTick = NotificationPlanner.plan(
            moment(26, 22, 5), zone, settings(), listOf(eveningTask), emptyList(), NotificationLedger(),
        )
        assertTrue(quietTick.alerts.isEmpty())

        val dawn = NotificationPlanner.plan(
            moment(27, 7), zone, settings(), listOf(eveningTask), emptyList(), NotificationLedger(),
        )
        assertTrue(dawn.alerts.isEmpty())

        val morning = NotificationPlanner.plan(
            moment(27, 9), zone, settings(),
            listOf(task(id = "late", dueDate = "2026-12-26")), emptyList(), NotificationLedger(),
        )
        assertEquals(1, morning.alerts.size)
        assertEquals("task:late:2026-12-27", morning.alerts[0].key)
        assertEquals("Still open — was due Sat 26 Dec.", morning.alerts[0].body)
    }

    @Test
    fun meetingReminderLeadTimeAndActions() {
        val m = meeting(startAtMillis = moment(26, 14, 30))
        val plan = NotificationPlanner.plan(
            moment(26, 14, 15), zone, settings(), emptyList(), listOf(m), NotificationLedger(),
        )
        assertEquals(1, plan.alerts.size)
        assertEquals("Call · 2:30p · starts in 15m", plan.alerts[0].body)
        assertEquals("/meetings/meeting-1", plan.alerts[0].destination)
        assertEquals(listOf("Done", "Snooze 5m", "Snooze 15m"), plan.alerts[0].actions.map { it.title })

        val early = NotificationPlanner.plan(
            moment(26, 14, 10), zone, settings(), emptyList(), listOf(m), NotificationLedger(),
        )
        assertTrue(early.alerts.isEmpty())

        val custom = NotificationPlanner.plan(
            moment(26, 9, 30), zone, settings(meetingReminderMins = 30),
            emptyList(), listOf(meeting(startAtMillis = moment(26, 10), kind = "appointment")),
            NotificationLedger(),
        )
        assertEquals("Appointment · 10a · starts in 30m", custom.alerts[0].body)

        val started = NotificationPlanner.plan(
            moment(26, 10), zone, settings(meetingReminderMins = 30),
            emptyList(), listOf(meeting(startAtMillis = moment(26, 10))), NotificationLedger(),
        )
        assertTrue(started.alerts.isEmpty())
    }

    @Test
    fun meetingMovedCancelledOrSwitchedOffCancelsActiveReminder() {
        val start = moment(26, 14, 30)
        val m = meeting(startAtMillis = start)
        val plan = NotificationPlanner.plan(
            moment(26, 14, 15), zone, settings(), emptyList(), listOf(m), NotificationLedger(),
        )
        val ledger = NotificationPlanner.markShown(NotificationLedger(), moment(26, 14, 15), plan.alerts[0])

        val same = NotificationPlanner.plan(
            moment(26, 14, 16), zone, settings(), emptyList(), listOf(m), ledger,
        )
        assertTrue(same.alerts.isEmpty())
        assertTrue(same.cancelKeys.isEmpty())

        val moved = NotificationPlanner.plan(
            moment(26, 14, 16), zone, settings(), emptyList(),
            listOf(meeting(startAtMillis = moment(26, 15))), ledger,
        )
        assertEquals(listOf("meeting:meeting-1:$start"), moved.cancelKeys)
        assertTrue(moved.alerts.isEmpty())

        val cancelled = NotificationPlanner.plan(
            moment(26, 14, 16), zone, settings(), emptyList(),
            listOf(meeting(startAtMillis = start, status = "cancelled")), ledger,
        )
        assertEquals(listOf("meeting:meeting-1:$start"), cancelled.cancelKeys)

        val off = NotificationPlanner.plan(
            moment(26, 14, 16), zone, settings(meetings = false), emptyList(), listOf(m), ledger,
        )
        assertEquals(listOf("meeting:meeting-1:$start"), off.cancelKeys)
    }

    @Test
    fun snoozedMeetingFiresLaterButNotAfterStart() {
        val m = meeting(startAtMillis = moment(26, 14, 30))
        val at = moment(26, 14, 15)
        val first = NotificationPlanner.plan(at, zone, settings(), emptyList(), listOf(m), NotificationLedger())
        val key = first.alerts[0].key
        var ledger = NotificationPlanner.markShown(NotificationLedger(), at, first.alerts[0])
        ledger = NotificationPlanner.snoozeKey(ledger, key, at + 5 * 60_000L)

        assertTrue(
            NotificationPlanner.plan(
                moment(26, 14, 19), zone, settings(), emptyList(), listOf(m), ledger,
            ).alerts.isEmpty()
        )
        val snoozed = NotificationPlanner.plan(
            moment(26, 14, 20), zone, settings(), emptyList(), listOf(m), ledger,
        )
        assertEquals(1, snoozed.alerts.size)
        assertEquals("Call · 2:30p · starts in 10m", snoozed.alerts[0].body)
        val after = NotificationPlanner.markShown(ledger, moment(26, 14, 20), snoozed.alerts[0])
        assertTrue(after.snoozed[key] == null)

        val lateSnooze = NotificationPlanner.snoozeKey(after, key, moment(26, 14, 40))
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 14, 45), zone, settings(), emptyList(), listOf(m), lateSnooze,
            ).alerts.isEmpty()
        )
    }

    @Test
    fun meetingReminderHeldForQuietEndBeforeStart() {
        val m = meeting(startAtMillis = moment(27, 7, 10))
        assertTrue(
            NotificationPlanner.plan(
                moment(27, 6, 55), zone, settings(), emptyList(), listOf(m), NotificationLedger(),
            ).alerts.isEmpty()
        )
        val atQuietEnd = NotificationPlanner.plan(
            moment(27, 7), zone, settings(), emptyList(), listOf(m), NotificationLedger(),
        )
        assertEquals(1, atQuietEnd.alerts.size)
        assertEquals("Call · 7:10a · starts in 10m", atQuietEnd.alerts[0].body)
    }

    @Test
    fun snoozedTaskOptionsAndQuietHandling() {
        val t = task(dueToday = true)
        val at = moment(26, 9)
        val first = NotificationPlanner.plan(at, zone, settings(), listOf(t), emptyList(), NotificationLedger())
        val key = first.alerts[0].key
        var ledger = NotificationPlanner.markShown(NotificationLedger(), at, first.alerts[0])
        ledger = NotificationPlanner.snoozeKey(ledger, key, at + 15 * 60_000L)

        assertTrue(
            NotificationPlanner.plan(
                moment(26, 9, 10), zone, settings(), listOf(t), emptyList(), ledger,
            ).alerts.isEmpty()
        )
        val due = NotificationPlanner.plan(
            moment(26, 9, 15), zone, settings(), listOf(t), emptyList(), ledger,
        )
        assertEquals(1, due.alerts.size)
        assertEquals(key, due.alerts[0].key)
        ledger = NotificationPlanner.markShown(ledger, moment(26, 9, 15), due.alerts[0])
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 9, 20), zone, settings(), listOf(t), emptyList(), ledger,
            ).alerts.isEmpty()
        )

        // A snooze into a same-day quiet window fires at quiet end.
        val daytime = settings(quietStart = "13:00", quietEnd = "14:00")
        val noonTask = task(id = "task-3", intendedTime = "12:50", dueToday = true)
        val noonAt = moment(26, 12, 50)
        val noonFirst = NotificationPlanner.plan(
            noonAt, zone, daytime, listOf(noonTask), emptyList(), NotificationLedger(),
        )
        var noonLedger = NotificationPlanner.markShown(NotificationLedger(), noonAt, noonFirst.alerts[0])
        noonLedger = NotificationPlanner.snoozeKey(noonLedger, noonFirst.alerts[0].key, noonAt + 15 * 60_000L)
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 13, 10), zone, daytime, listOf(noonTask), emptyList(), noonLedger,
            ).alerts.isEmpty()
        )
        assertEquals(
            1,
            NotificationPlanner.plan(
                moment(26, 14), zone, daytime, listOf(noonTask), emptyList(), noonLedger,
            ).alerts.size,
        )

        // A snooze that lands in overnight quiet hours waits for the next day's
        // normal task reminder instead of buzzing at night.
        val evening = task(id = "task-2", intendedTime = "20:50", dueToday = true)
        val eveningAt = moment(26, 20, 50)
        val eveningFirst = NotificationPlanner.plan(
            eveningAt, zone, settings(), listOf(evening), emptyList(), NotificationLedger(),
        )
        var eveningLedger = NotificationPlanner.markShown(NotificationLedger(), eveningAt, eveningFirst.alerts[0])
        eveningLedger = NotificationPlanner.snoozeKey(eveningLedger, eveningFirst.alerts[0].key, eveningAt + 60 * 60_000L)
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 22), zone, settings(), listOf(evening), emptyList(), eveningLedger,
            ).alerts.isEmpty()
        )
        val nextDay = NotificationPlanner.plan(
            moment(27, 9), zone, settings(),
            listOf(task(id = "task-2", dueDate = "2026-12-26")), emptyList(), eveningLedger,
        )
        assertEquals(1, nextDay.alerts.size)
        assertEquals("task:task-2:2026-12-27", nextDay.alerts[0].key)
    }

    @Test
    fun incomingOfferFiresOnceAndRespectsQuietHoursAndAcknowledgement() {
        val at = moment(26, 11)
        val offer = task(
            id = "offer-task-1",
            text = "Check the meter reading",
            teamOfferId = "offer-1",
            createdAtMillis = at,
        )
        val plan = NotificationPlanner.plan(at, zone, settings(), listOf(offer), emptyList(), NotificationLedger())
        assertEquals(1, plan.alerts.size)
        assertEquals(NotificationKind.INCOMING, plan.alerts[0].kind)
        assertEquals("Shared with you — tap to review.", plan.alerts[0].body)
        assertTrue(plan.alerts[0].actions.isEmpty())
        val ledger = NotificationPlanner.markShown(NotificationLedger(), at, plan.alerts[0])
        val again = NotificationPlanner.plan(
            moment(26, 12), zone, settings(), listOf(offer), emptyList(), ledger,
        )
        assertTrue(again.alerts.isEmpty())
        assertTrue(again.cancelKeys.isEmpty())

        val ignored = NotificationPlanner.plan(
            at, zone, settings(),
            listOf(
                offer.copy(teamOfferAcknowledged = true),
                task(id = "own-1", createdAtMillis = at),
                task(id = "old", teamOfferId = "offer-2", createdAtMillis = at - 25 * 60 * 60 * 1000L),
            ),
            emptyList(),
            NotificationLedger(),
        )
        assertTrue(ignored.alerts.isEmpty())

        val lateOffer = task(
            id = "late-offer",
            teamOfferId = "offer-3",
            createdAtMillis = moment(26, 23),
        )
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 23, 5), zone, settings(), listOf(lateOffer), emptyList(), NotificationLedger(),
            ).alerts.isEmpty()
        )
        val morning = NotificationPlanner.plan(
            moment(27, 7), zone, settings(), listOf(lateOffer), emptyList(), NotificationLedger(),
        )
        assertEquals("incoming:late-offer", morning.alerts[0].key)

        val acknowledged = NotificationPlanner.plan(
            moment(26, 11, 5), zone, settings(),
            listOf(offer.copy(teamOfferAcknowledged = true)), emptyList(), ledger,
        )
        assertEquals(listOf("incoming:offer-task-1"), acknowledged.cancelKeys)
    }

    @Test
    fun morningPlanSummarisesDayAndCancelsWhenAllDone() {
        val daily = settings(dailyPlan = true)
        val tasks = listOf(
            task(id = "a", dueToday = true),
            task(id = "b"),
            task(id = "c", status = "done"),
        )
        val meetings = listOf(meeting(startAtMillis = moment(26, 14, 30)))

        assertTrue(
            NotificationPlanner.plan(
                moment(26, 7, 59), zone, daily, tasks, meetings, NotificationLedger(),
            ).alerts.isEmpty()
        )
        val plan = NotificationPlanner.plan(
            moment(26, 8), zone, daily, tasks, meetings, NotificationLedger(),
        )
        val alert = plan.alerts.first { it.kind == NotificationKind.DAILY_PLAN }
        assertEquals("Your day, in short", alert.title)
        assertEquals("2 open tasks on today's list · Next: Call at 2:30p.", alert.body)
        assertEquals("/app", alert.destination)
        assertTrue(alert.actions.isEmpty())

        val ledger = NotificationPlanner.markShown(NotificationLedger(), moment(26, 8), alert)
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 8, 30), zone, daily, tasks, meetings, ledger,
            ).alerts.isEmpty()
        )

        val empty = NotificationPlanner.plan(
            moment(26, 8), zone, daily, emptyList(), emptyList(), NotificationLedger(),
        )
        assertTrue(empty.alerts.isEmpty())

        val allDone = NotificationPlanner.plan(
            moment(26, 10), zone, daily,
            listOf(task(id = "a", dueToday = true, status = "done")), emptyList(), ledger,
        )
        assertTrue(allDone.cancelKeys.contains("daily:2026-12-26"))

        val quietPlan = settings(dailyPlan = true, quietStart = "05:00", quietEnd = "08:30")
        assertTrue(
            NotificationPlanner.plan(
                moment(26, 8), zone, quietPlan, listOf(task(id = "a", dueToday = true)),
                emptyList(), NotificationLedger(),
            ).alerts.isEmpty()
        )
        val later = NotificationPlanner.plan(
            moment(26, 8, 30), zone, quietPlan, listOf(task(id = "a", dueToday = true)),
            emptyList(), NotificationLedger(),
        )
        assertEquals(moment(26, 8, 30), later.alerts[0].atMillis)
    }

    @Test
    fun ledgerHelpersCancelMarkSeenDropEntityAndPrune() {
        val at = moment(26, 9)
        val first = NotificationPlanner.plan(
            at, zone, settings(), listOf(task(id = "a", dueToday = true)), emptyList(), NotificationLedger(),
        )
        var ledger = NotificationPlanner.markShown(NotificationLedger(), at, first.alerts[0])
        assertEquals(listOf("task:a:2026-12-26"), NotificationPlanner.activeKeysForEntity(ledger, NotificationKind.TASK, "a"))
        ledger = NotificationPlanner.markCancelled(ledger, listOf("task:a:2026-12-26"))
        assertTrue(ledger.active.isEmpty())

        val (dropped, keys) = NotificationPlanner.dropEntity(
            NotificationLedger(
                snoozed = mapOf("task:a:2026-12-26" to at + 1000),
                active = mapOf("task:a:2026-12-26" to at),
            ),
            NotificationKind.TASK,
            "a",
        )
        assertEquals(listOf("task:a:2026-12-26"), keys)
        assertTrue(dropped.active.isEmpty())
        assertTrue(dropped.snoozed.isEmpty())

        // Seen in app marks fired and clears a snooze.
        val snoozed = NotificationPlanner.snoozeKey(NotificationLedger(), "task:a:2026-12-26", at + 10)
        val seen = NotificationPlanner.markSeenInApp(snoozed, at + 20, first.alerts)
        assertNotNull(seen.fired["task:a:2026-12-26"])
        assertTrue(seen.snoozed.isEmpty())

        val pruned = NotificationPlanner.pruneLedger(
            NotificationLedger(fired = mapOf("old" to at - 20L * 24 * 60 * 60 * 1000), active = mapOf("x" to at)),
            at,
        )
        assertTrue(pruned.fired.isEmpty())
        assertEquals(at, pruned.active["x"])
    }

    @Test
    fun taskAndMeetingSnoozeDelays() {
        assertEquals(15 * 60_000L, NotificationPlanner.snoozeDelayMs(NotificationKind.TASK, false))
        assertEquals(60 * 60_000L, NotificationPlanner.snoozeDelayMs(NotificationKind.TASK, true))
        assertEquals(5 * 60_000L, NotificationPlanner.snoozeDelayMs(NotificationKind.MEETING, false))
        assertEquals(15 * 60_000L, NotificationPlanner.snoozeDelayMs(NotificationKind.MEETING, true))
        assertEquals(null, NotificationPlanner.snoozeDelayMs(NotificationKind.INCOMING, false))
        assertEquals(null, NotificationPlanner.snoozeDelayMs(NotificationKind.DAILY_PLAN, true))
    }
}
