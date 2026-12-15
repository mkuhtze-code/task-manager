/**
 * One recorded sample response per MCP tool.
 *
 * These samples are fixed fixtures, not live data. They give the token budget
 * test a stable reference so a change in result size shows up before release.
 * Shapes follow the real handlers. Sizes are checked after compactResult().
 */
export type ToolTokenSample = { tool: string; budgetChars: number; sample: unknown };

const job = { id: 'job-1', name: 'Riverside', client: 'Resi Build', location_text: '12 River Road', lat: -36.8, lng: 174.7, scheduled_date: '2026-12-15' };
const task = {
  id: 'task-1', text: 'Prepare quote', status: 'pending', surface_date: '2026-12-15', due_date: null,
  intended_time: '09:00', time_role: 'act', estimate_mins: 30, logged_mins: 0, job_id: 'job-1',
  location_text: '12 River Road', created_at: '2026-12-14T00:00:00.000Z', updated_at: '2026-12-14T00:00:00.000Z',
};
const meeting = {
  id: 'meeting-1', text: 'Site inspection', kind: 'inspection', status: 'scheduled', duration_mins: 60,
  start_time: '2026-12-14T21:00:00.000Z', source: 'manual', job_id: 'job-1', location_text: '12 River Road',
  notes: null, summary: null, updated_at: '2026-12-14T00:00:00.000Z',
};

export const toolTokenSamples: ToolTokenSample[] = [
  {
    tool: 'dokkit_read_day',
    budgetChars: 1433,
    sample: {
      day: '2026-12-15', timeZone: 'Pacific/Auckland',
      openWork: [{ ...task, title: 'Prepare quote', intendedTime: '09:00', isCarriedForward: false, placementState: 'timed', remainingEstimateMins: 30, durationKnown: true, job: { id: 'job-1', name: 'Riverside', location: '12 River Road' }, place: null }],
      commitments: [{ id: 'meeting-1', type: 'meeting', title: 'Site inspection', startAt: '2026-12-14T21:00:00.000Z', endAt: '2026-12-14T22:00:00.000Z', allDay: false, jobId: 'job-1', place: null }],
      jobs: [{ id: 'job-1', name: 'Riverside', location: '12 River Road', scheduledDate: '2026-12-15' }],
      travel: null,
      capacity: { supported: true, plannedMins: 210, availableMins: 480 },
      universalContext: { authority: 'bounded', domains: { tasks: 'available', jobs: 'available', meetings: 'available', calendar: 'available', travel: 'unavailable' }, provenance: { source: 'workspace_read_model', generatedAt: '2026-12-15T00:00:00.000Z' } },
    },
  },
  {
    tool: 'dokkit_assess_daily_mobility',
    budgetChars: 471,
    sample: {
      date: '2026-12-15',
      legs: [{ fromId: 'task-1', toId: 'meeting-1', distanceMins: 18, status: 'known' }, { fromId: 'meeting-1', toId: 'task-2', distanceMins: null, status: 'unknown' }],
      unresolved: [{ id: 'task-2', missing: 'coordinates' }],
      workLocationDefault: { label: 'Office', weekday: 'tuesday', redacted: true },
      persistedRecordsChanged: false,
    },
  },
  {
    tool: 'dokkit_assess_day_transitions',
    budgetChars: 753,
    sample: {
      date: '2026-12-15', timeZone: 'Pacific/Auckland',
      sequence: [{ id: 'task-1', kind: 'task', startMinute: 540, durationMins: 30, jobContext: { id: 'job-1', name: 'Riverside' } }, { id: 'meeting-1', kind: 'meeting', startMinute: 600, durationMins: 60 }],
      transitions: [{ id: 'task-1->meeting-1', status: 'known', slackMins: 30, evidence: { status: 'known', source: 'saved_itinerary', durationMins: 18 } }],
      dateOnlyJobs: [{ id: 'job-1', name: 'Riverside', location: '12 River Road', scheduledDate: '2026-12-15' }],
      travelContext: { present: false, stops: [] },
      persistedRecordsChanged: false,
    },
  },
  {
    tool: 'dokkit_preview_day_change',
    budgetChars: 475,
    sample: {
      authority: 'preview_only', persistedRecordsChanged: false, date: '2026-12-15',
      change: { operation: 'create', kind: 'meeting', title: 'Supplier call', startMinute: 600, durationMins: 30 },
      impacts: [{ id: 'task-2', status: 'tight', slackMins: 5, evidence: { status: 'known', durationMins: 20 } }],
      invalidatedRouteEvidence: ['stop-1'],
    },
  },
  {
    tool: 'dokkit_preview_travel_change',
    budgetChars: 344,
    sample: {
      authority: 'preview_only', persistedRecordsChanged: false,
      affectedDays: [{ tripDayId: 'trip-day-1', date: '2026-12-15', status: 'feasible', stops: 3 }],
      impacts: [{ id: 'meeting-1', status: 'conflict', slackMins: -10 }],
      invalidatedRouteEvidence: [],
    },
  },
  {
    tool: 'dokkit_preview_job_date_change',
    budgetChars: 399,
    sample: {
      authority: 'preview_only', persistedRecordsChanged: false,
      source: { date: '2026-12-15', jobs: [{ id: 'job-1', name: 'Riverside', dateOnly: true }] },
      destination: { date: '2026-12-16', jobs: [{ id: 'job-1', name: 'Riverside', dateOnly: true }] },
      inventedTime: false,
    },
  },
  {
    tool: 'dokkit_preview_day_transfer',
    budgetChars: 355,
    sample: {
      authority: 'preview_only', persistedRecordsChanged: false,
      source: { date: '2026-12-15', status: 'feasible', slackMins: 45 },
      destination: { date: '2026-12-16', status: 'tight', slackMins: 10 },
      invalidatedRouteEvidence: ['stop-2'],
    },
  },
  {
    tool: 'dokkit_revise_job',
    budgetChars: 326,
    sample: { job: { ...job, updated_at: '2026-12-15T01:00:00.000Z' }, verified: true },
  },
  {
    tool: 'dokkit_list_jobs',
    budgetChars: 542,
    sample: { jobs: [job, { ...job, id: 'job-2', name: 'Harbour view', client: null }, { ...job, id: 'job-3', name: 'Mellons Bay', location_text: null }] },
  },
  {
    tool: 'dokkit_create_job',
    budgetChars: 352,
    sample: { job: { ...job, created_at: '2026-12-15T01:00:00.000Z', updated_at: '2026-12-15T01:00:00.000Z' } },
  },
  {
    tool: 'dokkit_promote_meeting_action',
    budgetChars: 513,
    sample: { task: { ...task, id: 'action-1', source: 'meeting_action', meeting_id: 'meeting-1' }, created: true },
  },
  {
    tool: 'dokkit_create_meeting',
    budgetChars: 391,
    sample: { meeting },
  },
  {
    tool: 'dokkit_list_tasks',
    budgetChars: 1724,
    sample: {
      tasks: [
        { ...task, intended_time: null, storedIntendedTime: '15:00', isCarriedForward: true },
        { ...task, id: 'task-2', text: 'Chase supplier quote', estimate_mins: 15, job_id: null, location_text: null },
        { ...task, id: 'task-3', text: 'Order flashing', intended_time: '11:00' },
        { ...task, id: 'task-4', text: 'Call Ben about warranty', estimate_mins: null },
        { ...task, id: 'task-5', text: 'Send invoice', job_id: 'job-2', intended_time: null },
      ],
    },
  },
  {
    tool: 'dokkit_read_working_context',
    budgetChars: 774,
    sample: {
      windowDays: 90,
      totals: { completedCount: 3, measuredCount: 2, estimateComparisonCount: 2, averageEstimateMins: 25, averageActualMins: 30, averageVarianceMins: 5 },
      byJob: [{ id: 'job-1', name: 'Riverside', completedCount: 2, measuredCount: 2 }],
      byTaskType: [{ id: 'type-1', name: 'Site work', completedCount: 2 }],
      recentCompleted: [{ id: 'task-1', text: 'Install flashing', estimateMins: 30, actualMins: 40 }, { id: 'task-2', text: 'Call supplier', estimateMins: 20, actualMins: null }],
      interpretation: 'Descriptive history only. Measured time is not a prediction.',
      sample: { returned: 3, limit: 100, mayBeTruncated: false },
    },
  },
  {
    tool: 'dokkit_revise_task',
    budgetChars: 206,
    sample: { updated: true, taskId: 'task-1', updatedAt: '2026-12-15T02:00:00.000Z', changes: { estimateMins: 60 } },
  },
  {
    tool: 'dokkit_create_tasks',
    budgetChars: 292,
    sample: { batchId: '4f2a94b8-90d7-4d28-a8d5-76a3b57d9b31', stagedCount: 1, status: 'committed', committed: 1, results: [{ proposalId: 'task-1', status: 'created', taskId: 'task-db-1' }] },
  },
  {
    tool: 'dokkit_create_structured_tasks',
    budgetChars: 380,
    sample: { batchId: '4f2a94b8-90d7-4d28-a8d5-76a3b57d9b31', stagedCount: 2, status: 'committed', committed: 2, results: [{ proposalId: 'agent-task-1', status: 'created', taskId: 'task-db-1' }, { proposalId: 'agent-task-2', status: 'created', taskId: 'task-db-2' }] },
  },
  {
    tool: 'dokkit_list_subtasks',
    budgetChars: 362,
    sample: { taskId: 'task-1', subtasks: [{ id: 'subtask-1', task_id: 'task-1', text: 'Measure flashing', mins: 20, done: false, order_index: 0 }, { id: 'subtask-2', task_id: 'task-1', text: 'Order clips', mins: 5, done: true, order_index: 1 }] },
  },
  {
    tool: 'dokkit_create_subtask',
    budgetChars: 267,
    sample: { subtask: { id: 'subtask-1', task_id: 'task-1', text: 'Measure flashing', mins: 20, done: false, order_index: 0, created_at: '2026-12-15T00:00:00.000Z' } },
  },
  {
    tool: 'dokkit_revise_subtask',
    budgetChars: 248,
    sample: { subtask: { id: 'subtask-1', task_id: 'task-1', text: 'Measure flashing', mins: 25, done: true, updated_at: '2026-12-15T00:00:00.000Z' } },
  },
  {
    tool: 'dokkit_start_task',
    budgetChars: 478,
    sample: { task: { ...task, status: 'active', started_at: '2026-12-15T00:30:00.000Z' } },
  },
  {
    tool: 'dokkit_stop_task',
    budgetChars: 461,
    sample: { task: { ...task, status: 'pending', logged_mins: 25, last_session_mins: 25 } },
  },
  {
    tool: 'dokkit_complete_task',
    budgetChars: 541,
    sample: { task: { ...task, status: 'done', logged_mins: 40, completed_at: '2026-12-15T05:00:00.000Z' }, learning: { applied: false, reason: 'single sample' } },
  },
  {
    tool: 'dokkit_list_inbox',
    budgetChars: 446,
    sample: {
      inboxCount: 2, truncated: false,
      batches: [{ id: 'batch-1', source: 'email', status: 'needs_review', raw_text: 'Subject: Quote', proposals: [], updated_at: '2026-12-15T00:00:00.000Z' }],
      emailMessages: [{ id: 'mail-1', proposal_batch_id: 'batch-1', subject: 'Quote', from_address: 'builder@example.com', status: 'staged' }],
    },
  },
  {
    tool: 'dokkit_revise_inbox_proposal',
    budgetChars: 270,
    sample: { batchId: 'batch-1', updatedAt: '2026-12-15T01:00:00.000Z', status: 'needs_review', proposals: [{ proposalId: 'p-1', summary: 'Revised', estimateMins: 30 }] },
  },
  {
    tool: 'dokkit_dismiss_inbox_proposals',
    budgetChars: 154,
    sample: { batchId: 'batch-1', dismissed: ['p-1'], remaining: 1 },
  },
  {
    tool: 'dokkit_approve_inbox_proposals',
    budgetChars: 375,
    sample: { approved: true, committed: true, batchId: 'batch-1', batch: { id: 'batch-1', status: 'committed', committed_at: '2026-12-15T02:00:00.000Z' }, commitResult: { committed: 1, results: [{ proposalId: 'p-1', status: 'created', taskId: 'task-db-1' }] } },
  },
  {
    tool: 'dokkit_revise_meeting',
    budgetChars: 391,
    sample: { meeting: { ...meeting, duration_mins: 90, updated_at: '2026-12-15T03:00:00.000Z' } },
  },
  {
    tool: 'dokkit_list_meetings',
    budgetChars: 453,
    sample: {
      meetings: [
        { id: 'meeting-1', title: 'LiDar meeting 10am', kind: 'meeting', status: 'scheduled', durationMins: 60, startTimeLocal: '09:00', titleTimeMismatch: true, jobId: null, locationText: null },
        { id: 'meeting-2', title: 'Quote review', kind: 'call', status: 'scheduled', durationMins: 30, startTimeLocal: '13:00', titleTimeMismatch: false },
      ],
      attendees: [],
    },
  },
  {
    tool: 'dokkit_set_trip_timezone',
    budgetChars: 213,
    sample: { trip: { id: 'trip-1', time_zone: 'Europe/London', updated_at: '2026-12-15T00:00:00.000Z' }, verified: true },
  },
  {
    tool: 'dokkit_revise_trip_day',
    budgetChars: 296,
    sample: { tripDay: { id: 'trip-day-1', trip_id: 'trip-1', date: '2026-12-16', day_start: '08:00', day_end: '18:00', notes: null, base_location_text: 'Hotel', updated_at: '2026-12-15T00:00:00.000Z' } },
  },
  {
    tool: 'dokkit_revise_travel_activity',
    budgetChars: 362,
    sample: { activity: { id: 'stop-1', trip_day_id: 'trip-day-1', text: 'Harbour site', activity_type: 'stop', estimate_mins: 30, order_index: 0, time_type: 'fixed', fixed_time: '13:00', status: 'pending', updated_at: '2026-12-15T00:00:00.000Z' } },
  },
  {
    tool: 'dokkit_list_travel',
    budgetChars: 449,
    sample: {
      trips: [{ id: 'trip-1', name: 'North Island', start_date: '2026-12-15', end_date: '2026-12-17', time_zone: 'Pacific/Auckland', days: [{ id: 'trip-day-1', date: '2026-12-15', stops: [{ id: 'stop-1', title: 'Harbour site', estimateMins: 30, timeType: 'fixed', fixedTime: '13:00', status: 'pending' }] }] }],
    },
  },
  {
    tool: 'dokkit_list_travel_records',
    budgetChars: 601,
    sample: {
      records: [
        { id: 'record-1', record_kind: 'flight', title: 'AKL to WLG', reference_code: 'NZ123', carrier: 'Air NZ', booking_status: 'confirmed', starts_at: '2026-12-15T00:00:00.000Z', body: null },
        { id: 'record-2', record_kind: 'accommodation', title: 'Harbour hotel', reference_code: 'HTL-9', provider_name: 'Harbour Hotel', booking_status: 'confirmed' },
        { id: 'record-3', record_kind: 'reservation', title: 'Site access pass', booking_status: 'held' },
      ],
    },
  },
  {
    tool: 'dokkit_create_travel_record',
    budgetChars: 328,
    sample: { record: { id: 'record-1', trip_id: 'trip-1', record_kind: 'flight', doc_type: 'ticket', title: 'AKL to WLG', reference_code: 'NZ123', booking_status: 'confirmed', created_at: '2026-12-15T00:00:00.000Z' } },
  },
  {
    tool: 'dokkit_revise_travel_record',
    budgetChars: 273,
    sample: { record: { id: 'record-1', trip_id: 'trip-1', record_kind: 'flight', title: 'AKL to WLG', booking_status: 'changed', updated_at: '2026-12-15T00:00:00.000Z' } },
  },
  {
    tool: 'dokkit_assess_travel_recovery',
    budgetChars: 469,
    sample: {
      tripId: 'trip-1', disruptionId: 'disruption-1',
      nextFixedCommitment: { id: 'stop-2', title: 'Client meeting', at: '2026-12-15T02:00:00.000Z' },
      options: [{ id: 'opt-1', label: 'Later flight', status: 'conflict', windowMins: -25, bookingUrl: 'https://air.example.com/change', providerVerified: false }],
      persistedRecordsChanged: false,
    },
  },
  {
    tool: 'dokkit_list_travel_disruptions',
    budgetChars: 492,
    sample: {
      disruptions: [
        { id: 'disruption-1', kind: 'delay', title: 'Flight delayed 90 minutes', status: 'open', source_kind: 'manual', provider_verified: false, impact: { nextCommitmentStatus: 'conflict', windowMins: -25 } },
        { id: 'disruption-2', kind: 'closure', title: 'Road closed', status: 'resolved', source_kind: 'document', provider_verified: false },
      ],
    },
  },
  {
    tool: 'dokkit_report_travel_disruption',
    budgetChars: 393,
    sample: { disruption: { id: 'disruption-1', trip_id: 'trip-1', kind: 'delay', title: 'Flight delayed 90 minutes', status: 'open', provider_verified: false, created_at: '2026-12-15T00:00:00.000Z' }, impact: { nextCommitmentId: 'stop-2', status: 'conflict', windowMins: -25 } },
  },
  {
    tool: 'dokkit_update_travel_disruption',
    budgetChars: 236,
    sample: { disruption: { id: 'disruption-1', status: 'acknowledged', updated_at: '2026-12-15T00:00:00.000Z' }, persistedRecordsChanged: true },
  },
  {
    tool: 'dokkit_assess_travel_day',
    budgetChars: 674,
    sample: {
      tripDayId: 'trip-day-1', timeZone: 'Pacific/Auckland', feasible: true, persistedRecordsChanged: false,
      sequence: [{ kind: 'meeting', id: 'meeting-1', title: 'Supplier review', startTimeLocal: '09:30', latestDepartureMins: null, status: 'unverifiable' }, { kind: 'stop', id: 'stop-1', title: 'Harbour site', startTimeLocal: '12:00', slackMins: 20, status: 'known' }],
      transitions: [{ id: 'day-base->meeting-1', status: 'unverifiable', evidence: { status: 'unknown', source: 'unknown', durationMins: null } }],
      evidence: { unknownRoutesRemainUnknown: true },
    },
  },
  {
    tool: 'dokkit_create_trip',
    budgetChars: 256,
    sample: { trip: { tripId: 'trip-1', name: 'Auckland site visits', startDate: '2026-12-15', endDate: '2026-12-17', daysCreated: 3, alreadyExisted: false } },
  },
];
