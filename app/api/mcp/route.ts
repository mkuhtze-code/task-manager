import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { getTaskReadiness, taskReadinessFields, taskReadinessMap } from '@/lib/taskReadiness';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { checkRateLimit } from '@/lib/ratelimit';
import { GET as readDay } from '@/app/api/claude/v1/day/route';
import { POST as stageProposals } from '@/app/api/claude/v1/proposals/route';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';
import { POST as createJob } from '@/app/api/jobs/route';
import { POST as createMeeting } from '@/app/api/meetings/route';
import { POST as promoteMeetingAction } from '@/app/api/meetings/actions/[actionId]/promote/route';
import { POST as createTrip } from '@/app/api/trips/route';
import { POST as previewTravelTransition } from '@/app/api/travel/transition-preview/route';
import { POST as previewJobDateChange } from '@/app/api/transitions/job-date-preview/route';
import { POST as previewDayTransfer } from '@/app/api/transitions/preview-transfer/route';
import { PATCH as reviseTripTimeZone } from '@/app/api/trips/[tripId]/timezone/route';
import { POST as reviseTask } from '@/app/api/claude/v1/tasks/[taskId]/revise/route';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { applyTaskLifecycle, approveInboxProposals, createSubtask, dismissInboxProposals, OperationalServiceError, reviseInboxProposal, reviseSubtask, reviseJob, reviseMeeting, reviseTripDay, reviseTravelActivity } from '@/lib/operations/operationalService';
import { assessTravelDayWithMeetings } from '@/lib/travel/travelDaySequence';
import { sortActivities, type SortMode } from '@/lib/travelSort';
import { resolveScheduledDayAnchor } from '@/lib/travel/travelContext';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';
import { createTravelRecord, listTravelRecords, reviseTravelRecord } from '@/lib/travel/travelRecordOperations';
import { assessTravelDisruptionRecovery, createTravelDisruption, listTravelDisruptions, updateTravelDisruptionStatus } from '@/lib/travel/travelDisruptionOperations';
import { TRAVEL_DISRUPTION_STATUSES, type TravelDisruptionStatus } from '@/lib/travel/travelDisruptionLifecycle';
import { appendTaskNote, cancelMeeting, createWait, deleteAgentTask, listJobs, listTrips, pushTaskToTeam, readJob, readMeeting, readTask, readTrip, readWeek, recordConstraint, reopenTask, rescheduleMeeting, resolveWait, searchMeetings, searchTasks, setJobLifecycle, setTaskDependency, setTaskStatus, suggestTaskReschedule, undoAgentTaskDelete, undoLatestTaskAction, workspaceTimeZone } from '@/lib/operations/mcpExpansion';
import { loadWaitingOn } from '@/lib/intelligence/waitingOnServer';
import { GET as assessMobilityDay } from '@/app/api/mobility/day-assessment/route';

export const runtime = 'nodejs';
const RESOURCE_METADATA_URL = 'https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp';
type McpScope = 'today:read' | 'tasks:read' | 'tasks:manage' | 'tasks:delete' | 'jobs:read' | 'jobs:manage' | 'meetings:read' | 'meetings:manage' | 'travel:read' | 'travel:manage' | 'inbox:read' | 'inbox:manage';
type McpTool = { name: string; requiredScope: McpScope; description: string; inputSchema: Record<string, unknown> };

// Explicit allow-list. Administrative, account, security and preference APIs are never proxied.
const tools: McpTool[] = [
  { name: 'dokkit_read_day', requiredScope: 'today:read', description: 'Read Today, open work, meetings/calendar commitments, travel presence and supported capacity, plus the bounded provenance-bearing universalContext snapshot used to join Tasks, Jobs, Meetings, Calendar and (when authorised) Travel. Missing or scope-restricted domains are explicitly marked partial or unavailable. When the token also has travel:read, includes active Trip disruption evidence and its current downstream impact. Read-only.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_assess_daily_mobility', requiredScope: 'today:read', description: 'Read-only daily mobility assessment using confirmed-coordinate Tasks, Meetings, Calendar and scheduled Jobs. Returns ordered route legs, unresolved timing/location evidence, and the recurring weekday work-location default plus any date-specific intention; private Home/Office anchors remain redacted and no schedule changes are made.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, additionalProperties: false } },
  { name: 'dokkit_assess_day_transitions', requiredScope: 'today:read', description: 'Assess the fixed-time workspace day across explicit Tasks, Meetings, Calendar and Trip-local Travel using Dokkit’s shared deterministic transition engine. Includes linked Job context, date-only Jobs and active Travel disruption signals with evidence provenance and downstream impact when the token also has travel:read; never invents appointment or transfer times. Saved Trip-local route legs are reused only when explicit and adjacent in both itinerary order and the merged day sequence; use dokkit_assess_travel_day for the full Trip-local work-window assessment. Read-only.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string', minLength: 1, maxLength: 100 } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_preview_day_change', requiredScope: 'today:read', description: 'Preview downstream transition impact for a proposed fixed-time Task, Meeting or Calendar create/revision. Deterministic and read-only; no writes, reordering or invented routes. Location changes and broken itinerary adjacency invalidate affected saved route evidence.', inputSchema: { type: 'object', properties: { date: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100 }, change: { type: 'object', properties: { operation: { type: 'string', enum: ['create','update'] }, proposalId: { type: 'string', minLength: 1, maxLength: 100 }, kind: { type: 'string', enum: ['task','meeting','calendar'] }, targetId: { type: 'string', minLength: 1, maxLength: 100 }, taskId: { type: 'string', minLength: 1, maxLength: 100 }, meetingId: { type: 'string', minLength: 1, maxLength: 100 }, commitmentId: { type: 'string', minLength: 1, maxLength: 100 }, id: { type: 'string', minLength: 1, maxLength: 100 }, title: { type: 'string', maxLength: 300 }, startMinute: { anyOf: [{ type: 'integer', minimum: 0, maximum: 1439 }, { type: 'string' }], description: 'Minutes from midnight, or a local clock such as 09:30 or 9am.' }, startTime: { type: 'string' }, durationMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, place: { type: ['string','null'], maxLength: 500 } }, required: [], additionalProperties: false } }, required: ['date','timeZone','change'], additionalProperties: false } },
  { name: 'dokkit_preview_travel_change', requiredScope: 'travel:read', description: 'Preview a fixed Travel stop create/revision or a cross-day move against both affected Trip-local day sequences, including linked meetings and saved route evidence. Returns date-only Job context without inventing clock times. Read-only; no records are changed and missing route evidence remains unknown.', inputSchema: { type: 'object', properties: { change: { type: 'object', properties: { operation: { type: 'string', enum: ['create','update','move'] }, targetTripDayId: { type: 'string' }, sourceTripDayId: { type: 'string' }, activityId: { type: 'string' }, proposalId: { type: 'string' }, title: { type: 'string' }, fixedTime: { type: ['string','null'], description: 'Trip-local HH:mm wall clock.' }, durationMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, place: { type: ['string','null'] }, orderIndex: { type: 'integer', minimum: 0, maximum: 10000 }, driveMinsToNext: { type: ['integer','null'], minimum: 0, maximum: 1440 } }, required: ['operation','targetTripDayId'], additionalProperties: false } }, required: ['change'], additionalProperties: false } },
  { name: 'dokkit_preview_job_date_change', requiredScope: 'jobs:read', description: 'Preview moving or unscheduling a date-only Job anchor. Shows source and destination date-only Job context; it never invents a time or treats the Job as a timed appointment. Read-only.', inputSchema: { type: 'object', properties: { change: { type: 'object', properties: { jobId: { type: 'string' }, scheduledDate: { type: ['string','null'], description: 'YYYY-MM-DD or null to unschedule the date-only anchor.' } }, required: ['jobId','scheduledDate'], additionalProperties: false } }, required: ['change'], additionalProperties: false } },
  { name: 'dokkit_preview_day_transfer', requiredScope: 'today:read', description: 'Preview a fixed Task or Meeting moving between workspace-local dates. Assesses both source and destination days, retains the explicit destination time, and invalidates route evidence at the moved boundaries. Date-only Jobs remain date-only. Read-only.', inputSchema: { type: 'object', properties: { sourceAt: { type: 'string', description: 'Current absolute start instant of the commitment; use with startAt.' }, sourceDate: { type: 'string', description: 'Current workspace-local YYYY-MM-DD; use with targetDate and startMinute.' }, timeZone: { type: 'string', description: 'Optional IANA time zone for resolving sourceAt/startAt and local days.' }, change: { type: 'object', properties: { targetId: { type: 'string' }, taskId: { type: 'string' }, meetingId: { type: 'string' }, commitmentId: { type: 'string' }, id: { type: 'string' }, startAt: { type: 'string' }, sourceDate: { type: 'string' }, targetDate: { type: 'string' }, startMinute: { anyOf: [{ type: 'integer', minimum: 0, maximum: 1439 }, { type: 'string' }], description: 'Destination local time as minutes from midnight, HH:MM or 9am.' }, startTime: { type: 'string' }, durationMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, title: { type: 'string' }, place: { type: ['string','null'] } }, required: [], additionalProperties: false } }, required: ['change'], additionalProperties: false } },
  { name: 'dokkit_revise_job', requiredScope: 'jobs:manage', description: 'Revise an existing Job using its expectedUpdatedAt concurrency token. Supports name, client, location, coordinates and scheduled date; returns the verified saved Job. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { name: { type: 'string' }, client: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, scheduledDate: { type: ['string','null'] } }, additionalProperties: false }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['jobId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location, scheduled date and lifecycle status. status defaults to open; use closed or all to include closed jobs.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 }, status: { type: 'string', enum: ['open','closed','all'] } }, additionalProperties: false } },
  { name: 'dokkit_read_job', requiredScope: 'jobs:read', description: 'Read one Job in this workspace with linked tasks, linked meetings and counts. Read-only.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' } }, required: ['jobId'], additionalProperties: false } },
  { name: 'dokkit_close_job', requiredScope: 'jobs:manage', description: 'Close one Job. Keeps all tasks and meetings linked. Uses expectedUpdatedAt and requires direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['jobId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_reopen_job', requiredScope: 'jobs:manage', description: 'Reopen one closed Job. Uses expectedUpdatedAt and requires direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['jobId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_job', requiredScope: 'jobs:manage', description: 'Create a job the user has explicitly asked you to create, using Dokkit’s existing job API and entitlement checks. This is a real write. Require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_promote_meeting_action', requiredScope: 'tasks:manage', description: 'Promote one recorded meeting action into the canonical task ledger, linked back to its meeting and related Job. The action ID is the stable task identity, so retries cannot create duplicate tasks. Requires a direct user instruction and confirmed:true. This is a real task write.', inputSchema: { type: 'object', properties: { actionId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['actionId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Create a universal commitment (appointment, meeting, call, inspection, event or booking) the user has explicitly asked you to record, using Dokkit’s existing meeting API and entitlement checks. Supply either startTime as a workspace-local YYYY-MM-DDTHH:mm wall clock (no UTC offset) with timeZone, or plannedDate (YYYY-MM-DD) for a day-only commitment that has no fixed time. A meeting cannot be saved without a date. Dokkit warns when a clock in the text disagrees with startTime. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DDTHH:mm wall clock, without a UTC offset.' }, plannedDate: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DD for a day-only commitment with no fixed time.' }, timeZone: { type: 'string', description: 'IANA time zone, for example Pacific/Auckland.' }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['text','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks, filtered by workspace-local date and status. date returns tasks surfaced on that date plus carried open tasks; undated and later-dated tasks are excluded. status is open (default), done or all. intended_time is the effective time for the requested day; storedIntendedTime preserves the original stored value. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 }, date: { type: 'string' }, status: { type: 'string', enum: ['open','done','all'] }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_read_working_context', requiredScope: 'tasks:read', description: 'Read an evidence-based summary of completed work from the authenticated workspace: recent completed tasks, measured time versus estimates, and patterns by Job and task type. Read-only; it does not expose account preferences or security settings.', inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 30, maximum: 365 }, limit: { type: 'integer', minimum: 1, maximum: 200 }, jobId: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_revise_task', requiredScope: 'tasks:manage', description: 'Revise one open task through Dokkit Capture’s shared commit writer after explicit user confirmation. Requires taskId, stable UUID requestId, current updatedAt and allow-listed changes. Supports title, estimate, priority (0 none, 1 low, 2 normal, 3 high), dates, intended time, action/event role, location, Job and trigger condition. Notes are append-only through dokkit_append_task_note. Cannot change status, start/stop work or delete tasks.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, estimateMins: { type: 'integer', minimum: 0, maximum: 1440 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, locationText: { type: ['string','null'], maxLength: 500 }, jobId: { type: ['string','null'] }, triggerCondition: { type: ['string','null'], maxLength: 500 }, priority: { type: ['integer','null'], minimum: 0, maximum: 3 } }, additionalProperties: false }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. Set stageOnly:true to stage only and return a preview with a per-field diff (no write). This is a real task write unless stageOnly is true; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, stageOnly: { type: 'boolean', description: 'When true, stage only and return a preview with a per-field diff. Nothing is committed.' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId'], additionalProperties: false } },
  { name: 'dokkit_create_structured_tasks', requiredScope: 'tasks:manage', description: 'Create tasks from your own structured interpretation without sending natural language through Dokkit Capture. Submit canonical create proposals with explicit fields, relationships and dates. Use dokkit_revise_task for edits to existing tasks. Dokkit validates workspace ownership and supplied record links, applies domain rules and commits through the shared task writer. Requires a direct user instruction, confirmed:true and a stable UUID requestId. Blocked or invalid proposals are not written.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000, description: 'Original user wording retained for audit/evidence only; it is not reinterpreted.' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, proposals: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'object', properties: { proposalId: { type: 'string', minLength: 1, maxLength: 128 }, operation: { type: 'string', enum: ['create'] }, summary: { type: 'string', minLength: 1, maxLength: 1000 }, sourceText: { type: 'string', maxLength: 5000 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, triggerCondition: { type: ['string','null'], maxLength: 500 }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'], maxLength: 500 }, blocked: { type: 'boolean' }, blockReason: { type: ['string','null'], maxLength: 500 } }, required: ['proposalId','operation','summary'], additionalProperties: false } }, confirmed: { type: 'boolean', const: true } }, required: ['rawText','requestId','proposals','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_subtasks', requiredScope: 'tasks:read', description: 'List genuine child subtasks for one task. The parent task must belong to the authenticated workspace.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'], additionalProperties: false } },
  { name: 'dokkit_create_subtask', requiredScope: 'tasks:manage', description: 'Create a genuine child subtask under an existing open task. requestId is used as the subtask UUID so retries are idempotent. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, text: { type: 'string', minLength: 1, maxLength: 500 }, mins: { type: 'integer', minimum: 0, maximum: 1440 }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','text','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_subtask', requiredScope: 'tasks:manage', description: 'Revise a subtask title, estimate or completion state under an existing task. Requires the subtask updated_at token, direct user instruction and confirmed:true. Permanent deletion is not available.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, subtaskId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, mins: { type: 'integer', minimum: 0, maximum: 1440 }, done: { type: 'boolean' } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','subtaskId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_start_task', requiredScope: 'tasks:manage', description: 'Start one open task timer. Enforces one active task per user, uses a stable requestId for idempotency and returns the persisted task. Requires an explicit user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_stop_task', requiredScope: 'tasks:manage', description: 'Stop the active task timer and add the measured session to logged time. Stable requestId makes retries idempotent; returns the persisted task. Requires an explicit user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_complete_task', requiredScope: 'tasks:manage', description: 'Complete an open task, close any active timer, record measured duration and run Dokkit duration-learning gates. Stable requestId makes retries idempotent; returns the persisted task and learning outcome. Requires an explicit user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_inbox', requiredScope: 'inbox:read', description: 'Read the exact count and contents of unexpired Incoming proposal batches awaiting review or already approved, with linked inbound email metadata.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: 'dokkit_revise_inbox_proposal', requiredScope: 'inbox:manage', description: 'Revise one proposal in an unexpired Incoming batch before approval. Requires the batch updated_at token and confirmed:true after a direct user instruction; changes return the batch to needs_review and never create or update tasks.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, proposalId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { summary: { type: 'string' }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, estimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, existingTaskId: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','proposalId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_dismiss_inbox_proposals', requiredScope: 'inbox:manage', description: 'Dismiss selected proposals in an unexpired Incoming batch. Requires confirmed:true after a direct user instruction. Dismissed items are excluded and cannot be committed.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','expectedUpdatedAt','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_approve_inbox_proposals', requiredScope: 'inbox:manage', description: 'Approve selected proposals in an unexpired Incoming batch and immediately commit them to the Dokkit task ledger. Use only when the user explicitly instructs you to approve/add these items. This is a real write.', inputSchema: { type: 'object', properties: { batchId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, proposalIds: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string' } }, confirmed: { type: 'boolean', const: true } }, required: ['batchId','expectedUpdatedAt','proposalIds','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_meeting', requiredScope: 'meetings:manage', description: 'Revise a Dokkit-owned commitment category, lifecycle, title, duration, start time, Job link, location or notes. startAt accepts a workspace-local YYYY-MM-DDTHH:mm wall clock with timeZone, or an ISO timestamp with an offset. Uses expectedUpdatedAt to reject stale writes and returns the verified saved Meeting. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, durationMins: { type: 'integer' }, startAt: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DDTHH:mm wall clock (with timeZone), or ISO timestamp with offset.' }, plannedDate: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, notes: { type: ['string','null'] }, summary: { type: ['string','null'] } }, additionalProperties: false }, timeZone: { type: 'string' }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['meetingId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_set_trip_timezone', requiredScope: 'travel:manage', description: 'Set the authoritative IANA timezone for a Trip. This controls the local clock used for trip days and linked commitments; existing appointment instants are not changed. Uses expectedUpdatedAt and requires a direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100 }, confirmed: { type: 'boolean', const: true } }, required: ['tripId','expectedUpdatedAt','timeZone','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_trip_day', requiredScope: 'travel:manage', description: 'Revise a Trip day date, work window, notes, base location or arrival/departure times. Date must remain within the parent Trip. Uses expectedUpdatedAt and returns the verified saved Trip day. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { date: { type: 'string' }, dayStart: { type: 'string' }, dayEnd: { type: 'string' }, notes: { type: ['string','null'] }, baseLocationText: { type: ['string','null'] }, baseLat: { type: ['number','null'] }, baseLng: { type: ['number','null'] }, driveFromBaseMins: { type: ['integer','null'] }, arrivalTime: { type: ['string','null'] }, departureTime: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['tripDayId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_travel_activity', requiredScope: 'travel:manage', description: 'Revise a Trip activity title, type, estimate, order, location, status, time, presence or Job link. Uses expectedUpdatedAt and returns the verified saved activity. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { activityId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, activityType: { type: 'string', enum: ['stop','drive','flight','other'] }, estimateMins: { type: 'integer' }, driveMinsToNext: { type: 'integer' }, locationText: { type: ['string','null'] }, orderIndex: { type: 'integer' }, status: { type: 'string', enum: ['pending','done'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, timeType: { type: 'string', enum: ['flexible','fixed'] }, fixedTime: { type: ['string','null'] }, stopKind: { type: 'string', enum: ['work','leisure','food','stay','other'] }, presence: { type: 'string', enum: ['all_day','work_hours','fixed','duration'] }, jobId: { type: ['string','null'] } }, additionalProperties: false }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['activityId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_list_travel_records', requiredScope: 'travel:read', description: 'Read the Trip vault’s typed operational evidence: flights, accommodation, ground transport, reservations, activities, insurance, correspondence and notes. Records remain evidence; itinerary timing and ordering remain owned by Trip days and activities. Read-only.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['tripId'], additionalProperties: false } },
  { name: 'dokkit_create_travel_record', requiredScope: 'travel:manage', description: 'Create a typed Travel vault record linked to an owned Trip and optionally its Trip day or itinerary activity. Use for booking evidence, confirmations, ticket references and travel logistics. This does not create or schedule an itinerary stop. Requires direct user instruction, stable UUID requestId and confirmed:true.', inputSchema: { type: 'object', properties: { requestId: { type: 'string' }, tripId: { type: 'string' }, tripDayId: { type: ['string','null'] }, activityId: { type: ['string','null'] }, recordKind: { type: 'string', enum: ['flight','accommodation','ground_transport','reservation','activity','insurance','correspondence','note','other'] }, docType: { type: 'string', enum: ['flight','booking','ticket','email','note','other'] }, title: { type: 'string', minLength: 1, maxLength: 200 }, body: { type: ['string','null'], maxLength: 12000 }, referenceCode: { type: ['string','null'], maxLength: 120 }, carrier: { type: ['string','null'], maxLength: 120 }, locationText: { type: ['string','null'], maxLength: 500 }, startsAt: { type: ['string','null'] }, endsAt: { type: ['string','null'] }, bookingStatus: { type: 'string', enum: ['unconfirmed','held','confirmed','changed','cancelled','completed'] }, providerName: { type: ['string','null'], maxLength: 160 }, statusNote: { type: ['string','null'], maxLength: 1200 }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','tripId','recordKind','docType','title','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_travel_record', requiredScope: 'travel:manage', description: 'Revise an existing typed Travel vault record using its expectedUpdatedAt concurrency token. Supports its kind, title, evidence, event window, location and links to an owned Trip day or activity. It does not mutate itinerary activities. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { recordId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { tripDayId: { type: ['string','null'] }, activityId: { type: ['string','null'] }, recordKind: { type: 'string', enum: ['flight','accommodation','ground_transport','reservation','activity','insurance','correspondence','note','other'] }, docType: { type: 'string', enum: ['flight','booking','ticket','email','note','other'] }, title: { type: 'string', minLength: 1, maxLength: 200 }, body: { type: ['string','null'], maxLength: 12000 }, referenceCode: { type: ['string','null'], maxLength: 120 }, carrier: { type: ['string','null'], maxLength: 120 }, locationText: { type: ['string','null'], maxLength: 500 }, startsAt: { type: ['string','null'] }, endsAt: { type: ['string','null'] }, bookingStatus: { type: 'string', enum: ['unconfirmed','held','confirmed','changed','cancelled','completed'] }, providerName: { type: ['string','null'], maxLength: 160 }, statusNote: { type: ['string','null'], maxLength: 1200 } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['recordId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_assess_travel_recovery', requiredScope: 'travel:read', description: 'Compare explicitly supplied recovery alternatives for an active Trip disruption against the next fixed commitment loaded from the saved Trip itinerary and authoritative Trip timezone. Returns conflict/tight/unverified/unknown windows and HTTPS provider links for external user review. No route is claimed verified, no option is selected, and no booking or itinerary is changed.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, disruptionId: { type: 'string' }, options: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', properties: { id: { type: 'string', minLength: 1 }, label: { type: 'string', minLength: 1, maxLength: 200 }, proposedArrivalAt: { type: ['string','null'] }, transferEstimateMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, bookingUrl: { type: ['string','null'] }, sourceLabel: { type: ['string','null'], maxLength: 120 } }, required: ['id','label','proposedArrivalAt'], additionalProperties: false } } }, required: ['tripId','disruptionId','options'], additionalProperties: false } },
  { name: 'dokkit_list_travel_disruptions', requiredScope: 'travel:read', description: 'Read disruption history for an owned Trip, including evidence provenance and deterministic downstream impact snapshots. Read-only; itinerary remains unchanged.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 200 } }, required: ['tripId'], additionalProperties: false } },
  { name: 'dokkit_report_travel_disruption', requiredScope: 'travel:manage', description: 'Record a user-directed disruption against a Trip, optionally linked to a Travel vault record and itinerary activity. Returns a deterministic downstream timing impact assessment. User-reported or attached evidence is never labelled provider-verified. No itinerary, booking or route mutation. Requires stable requestId and confirmed:true.', inputSchema: { type: 'object', properties: { requestId: { type: 'string' }, tripId: { type: 'string' }, kind: { type: 'string', enum: ['delay','cancellation','schedule_change','missed_connection','booking_change','closure','weather','other'] }, title: { type: 'string', minLength: 1, maxLength: 200 }, details: { type: ['string','null'], maxLength: 4000 }, travelDocumentId: { type: ['string','null'] }, activityId: { type: ['string','null'] }, sourceKind: { type: 'string', enum: ['manual','document','email'] }, providerReference: { type: ['string','null'], maxLength: 160 }, observedAt: { type: ['string','null'] }, effectiveAt: { type: ['string','null'] }, originalStartAt: { type: ['string','null'] }, originalEndAt: { type: ['string','null'] }, revisedStartAt: { type: ['string','null'] }, revisedEndAt: { type: ['string','null'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','tripId','kind','title','confirmed'], additionalProperties: false } },
  { name: 'dokkit_update_travel_disruption', requiredScope: 'travel:manage', description: 'Acknowledge, resolve or dismiss a previously reported Trip disruption. Uses expectedUpdatedAt concurrency protection. Resolved and dismissed reports are terminal. Does not change the booking or itinerary; requires confirmed:true.', inputSchema: { type: 'object', properties: { disruptionId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, status: { type: 'string', enum: ['open','acknowledged','resolved','dismissed'] }, confirmed: { type: 'boolean', const: true } }, required: ['disruptionId','expectedUpdatedAt','status','confirmed'], additionalProperties: false } },
  { name: 'dokkit_assess_travel_day', requiredScope: 'travel:read', description: 'Run Dokkit’s deterministic Travel day-sequence assessment for one owned trip day, including linked itinerary stops and meetings interpreted in the Trip’s saved local timezone. Returns the exact ordered stop/meeting sequence with per-item timing, route confidence, latest departure and slack where evidence supports them, plus day-level feasibility. Missing route evidence remains unknown; this tool is read-only and never reorders or changes the itinerary.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100, description: 'Optional legacy fallback; the saved Trip timezone is authoritative.' } }, required: ['tripDayId'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
  { name: 'dokkit_read_task', requiredScope: 'tasks:read', description: 'Read one Task with its notes, subtasks, priority and linked Job. Read-only.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' } }, required: ['taskId'], additionalProperties: false } },
  { name: 'dokkit_reschedule_task', requiredScope: 'tasks:manage', description: 'Reschedule one open Task to a workspace-local date and/or time. Uses a stable requestId and expectedUpdatedAt. Fixed-time moves need a reviewed preview and impactReviewed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, surfaceDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeZone: { type: 'string' }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_set_task_status', requiredScope: 'tasks:manage', description: 'Set one Task to done or open. Done uses the measured completion path. Open is the same as reopen. Requires requestId, expectedUpdatedAt and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, status: { type: 'string', enum: ['open','done'] }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','status','confirmed'], additionalProperties: false } },
  { name: 'dokkit_reopen_task', requiredScope: 'tasks:manage', description: 'Reopen one completed Task. Keeps measured logs and clears completion state. Requires requestId, expectedUpdatedAt and confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_append_task_note', requiredScope: 'tasks:manage', description: 'Append one note line to an open Task. Existing notes are never replaced or cleared. Uses requestId and expectedUpdatedAt. Requires confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, note: { type: 'string', minLength: 1, maxLength: 2000 }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','note','confirmed'], additionalProperties: false } },
  { name: 'dokkit_set_task_dependency', requiredScope: 'tasks:manage', description: 'Persist that one Task depends on another Task using the existing depends_on_task_id link. Optionally stores the human trigger wording. Refuses self-links and cycles. Uses expectedUpdatedAt and requires direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, dependsOnTaskId: { type: ['string','null'] }, triggerCondition: { type: ['string','null'], maxLength: 500 }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','dependsOnTaskId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_record_constraint', requiredScope: 'tasks:manage', description: 'Persist a standing constraint or prohibition such as "Do not book roofing" as an honest conditional Task (time_role conditional, trigger_condition wording). It has no invented clock time. Day reads show it in constraints. Uses requestId as the task id for idempotent retries. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, text: { type: 'string', minLength: 1, maxLength: 500 }, triggerCondition: { type: ['string','null'], maxLength: 500 }, surfaceDate: { type: ['string','null'] }, jobId: { type: ['string','null'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','text','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_wait', requiredScope: 'tasks:manage', description: 'Create a recorded wait (what is waiting, who it waits on, optional dates and note) using the existing waiting_items table. Uses requestId as the wait id for idempotent retries. Once created it appears on dokkit_waiting_on and the day read. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, title: { type: 'string', minLength: 1, maxLength: 200 }, kind: { type: 'string', enum: ['quote','email','team_task','meeting_ask','other'] }, waitingOn: { type: 'string', minLength: 1, maxLength: 200 }, sinceDate: { type: ['string','null'] }, followUpOn: { type: ['string','null'] }, followUpDefault: { type: 'string', enum: ['task','email','message'] }, note: { type: ['string','null'], maxLength: 1000 }, sourceType: { type: 'string', enum: ['job','task','meeting','offer','assignment','other'] }, sourceId: { type: ['string','null'] }, followUpTaskId: { type: ['string','null'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','title','kind','waitingOn','confirmed'], additionalProperties: false } },
  { name: 'dokkit_resolve_wait', requiredScope: 'tasks:manage', description: 'Resolve one open recorded wait. Records the closure time, owner_closed reason, optional note and optional accepted/declined outcome. Uses expectedUpdatedAt and confirmed:true.', inputSchema: { type: 'object', properties: { waitId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, outcome: { type: ['string','null'], enum: ['accepted','declined',null] }, note: { type: ['string','null'], maxLength: 1000 }, confirmed: { type: 'boolean', const: true } }, required: ['waitId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_read_meeting', requiredScope: 'meetings:read', description: 'Read one Meeting with attendees. Read-only.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' } }, required: ['meetingId'], additionalProperties: false } },
  { name: 'dokkit_reschedule_meeting', requiredScope: 'meetings:manage', description: 'Reschedule one Meeting with local startTime plus timeZone, or plannedDate for a day-only meeting. Refuses an undated result. Uses expectedUpdatedAt and confirmed:true.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, startTime: { type: ['string','null'] }, plannedDate: { type: ['string','null'] }, timeZone: { type: 'string' }, durationMins: { type: 'integer', minimum: 0, maximum: 1440 }, impactReviewed: { type: 'boolean' }, confirmed: { type: 'boolean', const: true } }, required: ['meetingId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_cancel_meeting', requiredScope: 'meetings:manage', description: 'Cancel one Meeting by setting its status to cancelled. No hard delete. Uses expectedUpdatedAt and confirmed:true.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['meetingId','expectedUpdatedAt','confirmed'], additionalProperties: false } },
  { name: 'dokkit_search_tasks', requiredScope: 'tasks:read', description: 'Search Tasks by title and notes, with optional status, local date range, Job and limit. Read-only.', inputSchema: { type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 200 }, status: { type: 'string', enum: ['open','done','all'] }, fromDate: { type: 'string' }, toDate: { type: 'string' }, jobId: { type: 'string' }, timeZone: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['query'], additionalProperties: false } },
  { name: 'dokkit_search_meetings', requiredScope: 'meetings:read', description: 'Search Meetings by title, notes and summary, with optional status, local date range, kind, Job and limit. Read-only.', inputSchema: { type: 'object', properties: { query: { type: 'string', minLength: 1, maxLength: 200 }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show','all'] }, fromDate: { type: 'string' }, toDate: { type: 'string' }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, jobId: { type: 'string' }, timeZone: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: 50 } }, required: ['query'], additionalProperties: false } },
  { name: 'dokkit_read_week', requiredScope: 'today:read', description: 'Read seven workspace-local days grouped by date. Includes only domains the token can read; missing scopes are marked unavailable. Read-only.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate'], additionalProperties: false } },
  { name: 'dokkit_read_day_compact', requiredScope: 'today:read', description: 'Read a compact day view with capacity, fixed commitments, main open work and warnings using the workspace time zone. Read-only.', inputSchema: { type: 'object', properties: { date: { type: 'string' }, timeZone: { type: 'string' } }, required: ['date'], additionalProperties: false } },
  { name: 'dokkit_what_next', requiredScope: 'today:read', description: 'Read the shared what-next pick for a workspace-local day, with one plain reason line, a short skip reason for each task it passed over, and the same live waiting state, learned timing, learned route suggestions, quiet reply-window suggestions, one quiet new-ask window suggestion below real work and unblocked lines as Today and dokkit_read_day. Uses the same saved order rules, wait blockers, dependency rule, working hours and real day state as Today. Says plainly when there is nothing worth doing. No model call and no write.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_waiting_on', requiredScope: 'today:read', description: 'Read what is waiting on someone else, using the same plain lines, learned timing and follow-up suggestions as the Waiting screen. Shows recorded waits and real task offers or handed-over team work that is still open, plus closed and unblocked state. Normal times are learned from the owner closed waits per wait kind and per stored person or client; recent closed waits count more, older waits fade slowly, and the effective normal moves only when at least three recent waits clearly agree. An owner override wins, then enough personal history blended with the kind, then the kind time; defaults are labelled and stay quiet. A late line names who the wait is with and appears only when a wait is open longer than its best learned or owner-set normal time. When real closed waits clearly show a route that worked, the late suggestion names it with a plain reason and one short next step; owner route corrections win, weak or mixed history stays quiet, and the owner confirms anything suggested. Reply windows come from real NZ close times per person and kind with at least three closes, stay out of 20:00–07:00 unless the owner set it, skip today when the window has passed, skip weekends when the person does not answer then, and stay quiet when times are spread out. One quiet suggestion for a new ask ready to go out names who it is for, the ask, the learned or owner window with a plain why line and one short next step; it stays quiet when the window is already now and appears once. No model call and no write.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_suggest_reschedule', requiredScope: 'tasks:read', description: 'Suggest when one open Task could move, using the shared NZ date parser and the same working hours, meetings, blocks and travel as the app. Handles phrases like "push to tomorrow", "move to next week", "after this job" and "before the 20th". Read-only; it shows any clash and never changes the Task. The owner confirms the change.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, phrase: { type: 'string', minLength: 1, maxLength: 300 }, timeZone: { type: 'string' } }, required: ['taskId','phrase'], additionalProperties: false } },
  { name: 'dokkit_list_trips', requiredScope: 'travel:read', description: 'List Trips without a required date range. Read-only; no booking changes.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_read_trip', requiredScope: 'travel:read', description: 'Read one Trip with days, stops, linked meetings and counts. Read-only; no booking changes.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' } }, required: ['tripId'], additionalProperties: false } },
  { name: 'dokkit_delete_agent_task', requiredScope: 'tasks:delete', description: 'Delete one task created by the agent (created_via claude or agent) in this owner workspace. Requires tasks:manage too, literal confirm:true, expectedUpdatedAt and requestId. Writes an audit row first. Never deletes manual, email, team or active-timer tasks.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, reason: { type: 'string', maxLength: 300 }, confirm: { type: 'boolean', const: true }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','confirm','confirmed'], additionalProperties: false } },
  { name: 'dokkit_undo_agent_task_delete', requiredScope: 'tasks:delete', description: 'Undo one audited agent-task deletion. Requires tasks:manage too, confirm:true and requestId. Refuses if the task id exists again or the deletion was already undone.', inputSchema: { type: 'object', properties: { deletionId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirm: { type: 'boolean', const: true }, confirmed: { type: 'boolean', const: true } }, required: ['deletionId','requestId','confirm','confirmed'], additionalProperties: false } },
  { name: 'dokkit_undo_task_action', requiredScope: 'tasks:delete', description: 'General undo for the latest audited agent task deletion on one task. Requires tasks:manage too, literal confirm:true, confirmed:true, requestId and taskId (optional deletionId). Refuses when there is no undoable deletion or the task id exists again.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, deletionId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirm: { type: 'boolean', const: true }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','confirm','confirmed'], additionalProperties: false } },
  { name: 'dokkit_push_task_to_team', requiredScope: 'tasks:manage', description: 'Push one of the owner’s open tasks to an active teammate using Dokkit’s team offer service. Only a team owner or admin can push; a task cannot be sent to oneself, a completed task cannot be sent, and a task already pushed cannot be sent again. Writes the teammate task and offer record. Requires teamId, targetUserId, taskId, requestId and confirmed:true; optional title, notes and suggestedMins.', inputSchema: { type: 'object', properties: { teamId: { type: 'string' }, targetUserId: { type: 'string' }, taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, title: { type: 'string', minLength: 1, maxLength: 140 }, notes: { type: ['string','null'], maxLength: 2000 }, suggestedMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, confirmed: { type: 'boolean', const: true } }, required: ['teamId','targetUserId','taskId','requestId','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'tasks:delete', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
    const result = await authenticateClaudeRequest(request, scope);
    if (result.ok || result.status !== 403) return result;
  }
  return { ok: false as const, error: 'This Dokkit connection is not authorised for MCP tools.', status: 403 };
}
function challenge() {
  return new Headers({ 'WWW-Authenticate': 'Bearer realm="Dokkit", resource_metadata="' + RESOURCE_METADATA_URL + '"', 'Cache-Control': 'no-store' });
}
function hasOnlyKeys(value: unknown, allowed: string[]) {
  return !!value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).every((key) => allowed.includes(key));
}
function validUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) =>
    (key !== 'targetUserId' && /(token|sql|userid|user_id)/i.test(key)) || containsForbidden(child));
}
function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
/** Convert a workspace-local wall clock to an absolute instant without guessing the server timezone. */
function zonedLocalDateTimeToUtc(value: unknown, timeZone: unknown): string | null {
  if (typeof value !== 'string' || typeof timeZone !== 'string' || !timeZone.trim()) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return null;
  const [, yearText, monthText, dayText, hourText, minuteText, secondText] = match;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const hour = Number(hourText), minute = Number(minuteText), second = Number(secondText ?? '0');
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  const targetDate = new Date(target);
  if (targetDate.getUTCFullYear() !== year || targetDate.getUTCMonth() !== month - 1 ||
      targetDate.getUTCDate() !== day || targetDate.getUTCHours() !== hour ||
      targetDate.getUTCMinutes() !== minute || targetDate.getUTCSeconds() !== second) return null;
  let guess = target;
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    const partsAt = (instant: number) => Object.fromEntries(
      formatter.formatToParts(new Date(instant)).filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]),
    );
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = partsAt(guess);
      const represented = Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second));
      const correction = target - represented;
      guess += correction;
      if (correction === 0) break;
    }
    const resolved = partsAt(guess);
    if (Number(resolved.year) !== year || Number(resolved.month) !== month || Number(resolved.day) !== day ||
        Number(resolved.hour) !== hour || Number(resolved.minute) !== minute || Number(resolved.second) !== second) return null;
    return new Date(guess).toISOString();
  } catch { return null; }
}

function localDateForZone(value: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.year) + '-' + String(fields.month) + '-' + String(fields.day);
}
function localClockForInstant(value: string, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value));
  const fields = Object.fromEntries(parts.filter((part) => part.type !== 'literal').map((part) => [part.type, part.value]));
  return String(fields.hour) + ':' + String(fields.minute);
}
function titleClockMinutes(value: string): number | null {
  const match = value.match(/\b(?:at\s*)?(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b/i);
  if (!match) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2] ?? '0');
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const pm = /^p/i.test(match[3]);
  hour = hour % 12 + (pm ? 12 : 0);
  return hour * 60 + minute;
}

function jsonRpc(id: unknown, result: unknown) {
  return NextResponse.json({ jsonrpc: '2.0', id, result });
}
function errorRpc(id: unknown, code: number, message: string) {
  return NextResponse.json({ jsonrpc: '2.0', id, error: { code, message } });
}
function inferErrorField(message: string): string | null {
  const match = message.match(/^(?:A valid |An? |The )?([A-Za-z][A-Za-z0-9_]*)\b/);
  if (!match) return null;
  const token = match[1];
  const known = ['jobId','taskId','meetingId','requestId','expectedUpdatedAt','confirmed','confirm','timeZone','date','startDate','endDate','limit','status','kind','query','fromDate','toDate','changes','surfaceDate','dueDate','intendedTime','note','triggerCondition','dependsOnTaskId','waitId','deletionId','title','waitingOn','sinceDate','followUpOn','followUpDefault','sourceType','sourceId','followUpTaskId','outcome','meetingId','plannedDate','durationMins','startTime','startAt','startMinute','duration','place','jobId','rawText','proposals','batchId','proposalId','proposalIds','tripId','tripDayId','activityId','recordId','disruptionId','timeZone','travelDocumentId','originalStartAt','revisedStartAt','originalEndAt','revisedEndAt','observedAt','effectiveAt','options','sourceAt','sourceDate','targetDate','targetId','reason','requestIds'];
  return known.includes(token) ? token : null;
}
function toolError(id: unknown, message: string, field?: string) {
  const resolvedField = field ?? inferErrorField(message);
  const payload = { error: message, ...(resolvedField ? { field: resolvedField } : {}) };
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: JSON.stringify(payload) }], structuredContent: payload });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });

  const userRate = await checkRateLimit(`mcp:${auth.userId}`);
  if (!userRate.allowed) {
    return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429, headers: challenge() });
  }
  if (auth.tokenId) {
    const tokenRate = await checkRateLimit(`mcp-token:${auth.tokenId}`);
    if (!tokenRate.allowed) {
      return NextResponse.json({ error: 'Too many requests. Try again shortly.' }, { status: 429, headers: challenge() });
    }
  }

  let rpc: any;
  try { rpc = await request.json(); } catch { return errorRpc(null, -32700, 'Parse error'); }
  if (rpc?.jsonrpc !== '2.0' || typeof rpc.method !== 'string') return errorRpc(rpc?.id ?? null, -32600, 'Invalid request');
  if (rpc.method === 'notifications/initialized') return new NextResponse(null, { status: 202 });
  if (rpc.method === 'initialize') return jsonRpc(rpc.id, { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'dokkit', version: '1.4.0' } });
  if (rpc.method === 'ping') return jsonRpc(rpc.id, {});
  if (rpc.method === 'tools/list') {
    const grantedTools = tools.filter((tool) => auth.scopes.includes(tool.requiredScope)).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
    return jsonRpc(rpc.id, { tools: grantedTools });
  }
  if (rpc.method !== 'tools/call') return errorRpc(rpc.id, -32601, 'Method not found');
  const name = rpc.params?.name;
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) return errorRpc(rpc.id, -32602, 'Unknown tool');
  if (!auth.scopes.includes(tool.requiredScope)) return toolError(rpc.id, 'This connection is not authorised for ' + tool.requiredScope + '.');
  if (tool.requiredScope.endsWith(':manage') || tool.requiredScope === 'tasks:delete') {
    const writeRate = await checkRateLimit(`mcp-write:${auth.userId}`, 'strict');
    if (!writeRate.allowed) return errorRpc(rpc.id, -32000, 'Too many write requests. Try again shortly.');
  }
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
    if (name === 'dokkit_read_job') {
      if (!hasOnlyKeys(args, ['jobId']) || !validUuid(args.jobId)) return toolError(rpc.id, 'A valid jobId is required.');
      return toolResult(rpc.id, await readJob(auth.userId, { jobId: args.jobId }));
    }
    if (name === 'dokkit_close_job' || name === 'dokkit_reopen_job') {
      if (!hasOnlyKeys(args, ['jobId','requestId','expectedUpdatedAt','confirmed']) || !validUuid(args.jobId) || !validUuid(args.requestId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true) return toolError(rpc.id, 'Job close or reopen requires jobId, requestId, expectedUpdatedAt and confirmed:true after a direct user instruction.');
      return toolResult(rpc.id, await setJobLifecycle(auth.userId, { jobId: args.jobId, expectedUpdatedAt: args.expectedUpdatedAt, action: name === 'dokkit_close_job' ? 'close' : 'reopen' }));
    }
    if (name === 'dokkit_read_task') {
      if (!hasOnlyKeys(args, ['taskId']) || !validUuid(args.taskId)) return toolError(rpc.id, 'A valid taskId is required.');
      return toolResult(rpc.id, await readTask(auth.userId, { taskId: args.taskId }));
    }
    if (name === 'dokkit_append_task_note') {
      if (!hasOnlyKeys(args, ['taskId','requestId','expectedUpdatedAt','note','confirmed']) || !validUuid(args.taskId) || !validUuid(args.requestId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || typeof args.note !== 'string' || !args.note.trim() || args.note.length > 2000 || args.confirmed !== true) return toolError(rpc.id, 'Appending a note requires taskId, requestId, expectedUpdatedAt, a note of 1–2000 characters and confirmed:true.');
      return toolResult(rpc.id, await appendTaskNote(auth.userId, { taskId: args.taskId, requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, note: args.note }));
    }
    if (name === 'dokkit_set_task_status' || name === 'dokkit_reopen_task') {
      const status = name === 'dokkit_reopen_task' ? 'open' : args.status;
      if (!hasOnlyKeys(args, name === 'dokkit_reopen_task' ? ['taskId','requestId','expectedUpdatedAt','confirmed'] : ['taskId','requestId','expectedUpdatedAt','status','confirmed']) || !validUuid(args.taskId) || !validUuid(args.requestId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || !['open','done'].includes(String(status)) || args.confirmed !== true) return toolError(rpc.id, 'Task status changes require taskId, requestId, expectedUpdatedAt, status open or done, and confirmed:true.');
      const result = name === 'dokkit_reopen_task'
        ? await reopenTask(auth.userId, { taskId: args.taskId, requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt })
        : await setTaskStatus(auth.userId, { taskId: args.taskId, requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, status: status as 'open' | 'done' });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_reschedule_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','surfaceDate','intendedTime','timeZone','impactReviewed','confirmed'];
      if (!hasOnlyKeys(args, allowed) || !validUuid(args.taskId) || !validUuid(args.requestId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true || (args.surfaceDate === undefined && args.intendedTime === undefined)) return toolError(rpc.id, 'Rescheduling a task requires taskId, requestId, expectedUpdatedAt, a date or time change and confirmed:true.');
      if (args.surfaceDate !== undefined && args.surfaceDate !== null && !validDate(args.surfaceDate)) return toolError(rpc.id, 'surfaceDate must be a valid YYYY-MM-DD date or null.');
      if (args.intendedTime !== undefined && args.intendedTime !== null && (typeof args.intendedTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(args.intendedTime))) return toolError(rpc.id, 'intendedTime must be HH:mm or null.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      if (args.intendedTime !== undefined && args.intendedTime !== null && args.impactReviewed !== true) return toolError(rpc.id, 'Preview the fixed-time task change with dokkit_preview_day_change or dokkit_preview_day_transfer, review it, then retry with impactReviewed:true and confirmed:true.');
      if (args.impactReviewed !== true && args.intendedTime !== null && args.surfaceDate !== undefined) {
        const { data: currentTask } = await supabaseAdmin.from('tasks').select('intended_time,surface_date').eq('id', args.taskId).eq('user_id', auth.userId).maybeSingle();
        const hasFixedTime = currentTask?.intended_time != null;
        const dateMoves = args.surfaceDate === null || String(args.surfaceDate ?? '') !== String(currentTask?.surface_date ?? '');
        const clearsTime = args.intendedTime === null && hasFixedTime;
        if (hasFixedTime && (dateMoves || clearsTime)) return toolError(rpc.id, 'Preview the fixed-time task change with dokkit_preview_day_change or dokkit_preview_day_transfer, review it, then retry with impactReviewed:true and confirmed:true.');
      }
      const changes: Record<string, unknown> = {};
      if (args.surfaceDate !== undefined) changes.surfaceDate = args.surfaceDate;
      if (args.intendedTime !== undefined) changes.intendedTime = args.intendedTime;
      if (args.surfaceDate === null || args.intendedTime === null) changes.timeRole = 'act';
      const reviseResponse = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), { method: 'POST', headers: new Headers({ authorization: request.headers.get('authorization') || '', 'content-type': 'application/json' }), body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes, confirmed: true }) }), { params: Promise.resolve({ taskId: args.taskId }) });
      const data = await reviseResponse.json();
      return jsonRpc(rpc.id, { isError: !reviseResponse.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
    }
    if (name === 'dokkit_set_task_dependency') {
      if (!hasOnlyKeys(args, ['taskId','dependsOnTaskId','triggerCondition','expectedUpdatedAt','confirmed']) || !validUuid(args.taskId) || (args.dependsOnTaskId !== null && !validUuid(args.dependsOnTaskId)) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true) return toolError(rpc.id, 'Setting a dependency requires taskId, dependsOnTaskId or null, expectedUpdatedAt and confirmed:true.');
      if (args.triggerCondition !== undefined && args.triggerCondition !== null && (typeof args.triggerCondition !== 'string' || args.triggerCondition.length > 500)) return toolError(rpc.id, 'triggerCondition must be at most 500 characters or null.');
      return toolResult(rpc.id, await setTaskDependency(auth.userId, { taskId: args.taskId, dependsOnTaskId: args.dependsOnTaskId as string | null, expectedUpdatedAt: args.expectedUpdatedAt, triggerCondition: args.triggerCondition as string | null | undefined }));
    }
    if (name === 'dokkit_record_constraint') {
      if (!hasOnlyKeys(args, ['requestId','text','triggerCondition','surfaceDate','jobId','confirmed']) || !validUuid(args.requestId) || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true) return toolError(rpc.id, 'Recording a constraint requires requestId, text of 1–500 characters and confirmed:true.');
      if (args.triggerCondition !== undefined && args.triggerCondition !== null && (typeof args.triggerCondition !== 'string' || args.triggerCondition.length > 500)) return toolError(rpc.id, 'triggerCondition must be at most 500 characters or null.');
      if (args.surfaceDate !== undefined && args.surfaceDate !== null && !validDate(args.surfaceDate)) return toolError(rpc.id, 'surfaceDate must be a valid YYYY-MM-DD date or null.');
      if (args.jobId !== undefined && args.jobId !== null && !validUuid(args.jobId)) return toolError(rpc.id, 'jobId must be a valid Job id or null.');
      return toolResult(rpc.id, await recordConstraint(auth.userId, { requestId: args.requestId, text: args.text, triggerCondition: args.triggerCondition as string | null | undefined, surfaceDate: args.surfaceDate as string | null | undefined, jobId: args.jobId as string | null | undefined }));
    }
    if (name === 'dokkit_create_wait') {
      const allowed = ['requestId','title','kind','waitingOn','sinceDate','followUpOn','followUpDefault','note','sourceType','sourceId','followUpTaskId','confirmed'];
      if (!hasOnlyKeys(args, allowed) || !validUuid(args.requestId) || typeof args.title !== 'string' || !args.title.trim() || args.title.length > 200 || typeof args.waitingOn !== 'string' || !args.waitingOn.trim() || args.waitingOn.length > 200 || !['quote','email','team_task','meeting_ask','other'].includes(String(args.kind)) || args.confirmed !== true || (args.sinceDate !== undefined && args.sinceDate !== null && !validDate(args.sinceDate)) || (args.followUpOn !== undefined && args.followUpOn !== null && !validDate(args.followUpOn)) || (args.followUpDefault !== undefined && args.followUpDefault !== null && !['task','email','message'].includes(String(args.followUpDefault))) || (args.note !== undefined && args.note !== null && (typeof args.note !== 'string' || args.note.length > 1000)) || (args.sourceType !== undefined && args.sourceType !== null && !['job','task','meeting','offer','assignment','other'].includes(String(args.sourceType))) || (args.sourceId !== undefined && args.sourceId !== null && !validUuid(args.sourceId)) || (args.followUpTaskId !== undefined && args.followUpTaskId !== null && !validUuid(args.followUpTaskId))) return toolError(rpc.id, 'Creating a wait requires requestId, title, supported kind, waitingOn, valid optional fields and confirmed:true.');
      return toolResult(rpc.id, await createWait(auth.userId, { requestId: args.requestId, title: args.title, kind: args.kind as never, waitingOn: args.waitingOn, sinceDate: args.sinceDate as string | null | undefined, followUpOn: args.followUpOn as string | null | undefined, followUpDefault: args.followUpDefault as never, note: args.note as string | null | undefined, sourceType: args.sourceType as never, sourceId: args.sourceId as string | null | undefined, followUpTaskId: args.followUpTaskId as string | null | undefined }));
    }
    if (name === 'dokkit_resolve_wait') {
      if (!hasOnlyKeys(args, ['waitId','expectedUpdatedAt','outcome','note','confirmed']) || !validUuid(args.waitId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true || (args.outcome !== undefined && args.outcome !== null && !['accepted','declined'].includes(String(args.outcome))) || (args.note !== undefined && args.note !== null && (typeof args.note !== 'string' || args.note.length > 1000))) return toolError(rpc.id, 'Resolving a wait requires waitId, expectedUpdatedAt, optional accepted/declined outcome or note, and confirmed:true.');
      return toolResult(rpc.id, await resolveWait(auth.userId, { waitId: args.waitId, expectedUpdatedAt: args.expectedUpdatedAt, outcome: args.outcome as 'accepted' | 'declined' | null | undefined, note: args.note as string | null | undefined }));
    }
    if (name === 'dokkit_read_meeting') {
      if (!hasOnlyKeys(args, ['meetingId']) || !validUuid(args.meetingId)) return toolError(rpc.id, 'A valid meetingId is required.');
      return toolResult(rpc.id, await readMeeting(auth.userId, { meetingId: args.meetingId }));
    }
    if (name === 'dokkit_reschedule_meeting') {
      const allowed = ['meetingId','requestId','expectedUpdatedAt','startTime','plannedDate','timeZone','durationMins','impactReviewed','confirmed'];
      if (!hasOnlyKeys(args, allowed) || !validUuid(args.meetingId) || (args.requestId !== undefined && !validUuid(args.requestId)) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true) return toolError(rpc.id, 'Rescheduling a meeting requires meetingId, expectedUpdatedAt and confirmed:true.');
      if (args.startTime == null && args.plannedDate == null) return toolError(rpc.id, 'A meeting needs a date. Supply startTime with timeZone, or plannedDate.');
      if (args.startTime != null && (typeof args.startTime !== 'string' || typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Timed rescheduling requires a local startTime and IANA timeZone.');
      if (args.plannedDate != null && !validDate(args.plannedDate)) return toolError(rpc.id, 'plannedDate must be a valid YYYY-MM-DD date.');
      if (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || Number(args.durationMins) < 0 || Number(args.durationMins) > 1440)) return toolError(rpc.id, 'durationMins must be an integer from 0 to 1440.');
      if (args.startTime != null && args.impactReviewed !== true) return toolError(rpc.id, 'Preview the fixed-time meeting change with dokkit_preview_day_change or dokkit_preview_day_transfer, review it, then retry with impactReviewed:true and confirmed:true.');
      return toolResult(rpc.id, await rescheduleMeeting(auth.userId, { meetingId: args.meetingId, expectedUpdatedAt: args.expectedUpdatedAt, startTime: args.startTime as string | null | undefined, plannedDate: args.plannedDate as string | null | undefined, timeZone: args.timeZone as string | undefined, durationMins: args.durationMins as number | undefined }));
    }
    if (name === 'dokkit_cancel_meeting') {
      if (!hasOnlyKeys(args, ['meetingId','requestId','expectedUpdatedAt','confirmed']) || !validUuid(args.meetingId) || (args.requestId !== undefined && !validUuid(args.requestId)) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true) return toolError(rpc.id, 'Cancelling a meeting requires meetingId, expectedUpdatedAt and confirmed:true.');
      return toolResult(rpc.id, await cancelMeeting(auth.userId, { meetingId: args.meetingId, expectedUpdatedAt: args.expectedUpdatedAt, requestId: args.requestId as string | undefined }));
    }
    if (name === 'dokkit_search_tasks') {
      const allowed = ['query','status','fromDate','toDate','jobId','timeZone','limit'];
      if (!hasOnlyKeys(args, allowed) || typeof args.query !== 'string' || !args.query.trim() || args.query.length > 200) return toolError(rpc.id, 'Search requires query text of 1–200 characters and supported filters.');
      if (args.status !== undefined && !['open','done','all'].includes(String(args.status))) return toolError(rpc.id, 'status must be open, done or all.');
      if (args.fromDate !== undefined && !validDate(args.fromDate)) return toolError(rpc.id, 'fromDate must be YYYY-MM-DD.');
      if (args.toDate !== undefined && !validDate(args.toDate)) return toolError(rpc.id, 'toDate must be YYYY-MM-DD.');
      if (args.fromDate && args.toDate && args.toDate < args.fromDate) return toolError(rpc.id, 'toDate must be on or after fromDate.');
      if (args.jobId !== undefined && !validUuid(args.jobId)) return toolError(rpc.id, 'jobId must be a valid Job id.');
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || Number(args.limit) < 1 || Number(args.limit) > 50)) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      return toolResult(rpc.id, await searchTasks(auth.userId, { query: args.query, status: args.status as never, fromDate: args.fromDate as string | undefined, toDate: args.toDate as string | undefined, jobId: args.jobId as string | undefined, timeZone: args.timeZone, limit: args.limit as number | undefined }));
    }
    if (name === 'dokkit_search_meetings') {
      const allowed = ['query','status','fromDate','toDate','kind','jobId','timeZone','limit'];
      if (!hasOnlyKeys(args, allowed) || typeof args.query !== 'string' || !args.query.trim() || args.query.length > 200) return toolError(rpc.id, 'Search requires query text of 1–200 characters and supported filters.');
      if (args.status !== undefined && !['scheduled','tentative','completed','cancelled','no_show','all'].includes(String(args.status))) return toolError(rpc.id, 'Unsupported meeting status.');
      if (args.kind !== undefined && !['appointment','meeting','call','inspection','event','booking','other'].includes(String(args.kind))) return toolError(rpc.id, 'Unsupported meeting kind.');
      if (args.fromDate !== undefined && !validDate(args.fromDate)) return toolError(rpc.id, 'fromDate must be YYYY-MM-DD.');
      if (args.toDate !== undefined && !validDate(args.toDate)) return toolError(rpc.id, 'toDate must be YYYY-MM-DD.');
      if (args.fromDate && args.toDate && args.toDate < args.fromDate) return toolError(rpc.id, 'toDate must be on or after fromDate.');
      if (args.jobId !== undefined && !validUuid(args.jobId)) return toolError(rpc.id, 'jobId must be a valid Job id.');
      if (args.limit !== undefined && (!Number.isInteger(args.limit) || Number(args.limit) < 1 || Number(args.limit) > 50)) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      return toolResult(rpc.id, await searchMeetings(auth.userId, { query: args.query, status: args.status as never, fromDate: args.fromDate as string | undefined, toDate: args.toDate as string | undefined, kind: args.kind as string | undefined, jobId: args.jobId as string | undefined, timeZone: args.timeZone, limit: args.limit as number | undefined }));
    }
    if (name === 'dokkit_read_week') {
      if (!hasOnlyKeys(args, ['startDate','timeZone']) || !validDate(args.startDate)) return toolError(rpc.id, 'A valid startDate is required.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      return toolResult(rpc.id, await readWeek(auth.userId, { startDate: args.startDate, timeZone: args.timeZone, scopes: auth.scopes }));
    }
    if (name === 'dokkit_what_next') {
      if (!hasOnlyKeys(args, ['date','timeZone']) || (args.date !== undefined && !validDate(args.date))) return toolError(rpc.id, 'date must be YYYY-MM-DD.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      const zone = await workspaceTimeZone(auth.userId, args.timeZone);
      const day = (args.date as string | undefined) ?? localDateForZone(new Date(), zone.timeZone);
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', day); url.searchParams.set('timeZone', zone.timeZone);
      const dayResponse = await readDay(new NextRequest(url, { headers: new Headers({ authorization: request.headers.get('authorization') || '' }) }));
      const dayData = await dayResponse.json().catch(() => ({}));
      if (!dayResponse.ok) return toolError(rpc.id, typeof dayData.error === 'string' ? dayData.error : 'The workspace day could not be read.');
      return toolResult(rpc.id, { day: dayData.day ?? day, timeZone: dayData.timeZone ?? zone.timeZone, timeZoneSource: zone.source, whatNext: dayData.whatNext ?? null, waitingOn: dayData.waitingOn ?? null, constraints: dayData.constraints ?? [] });
    }
    if (name === 'dokkit_waiting_on') {
      if (!hasOnlyKeys(args, ['date','timeZone']) || (args.date !== undefined && !validDate(args.date))) return toolError(rpc.id, 'date must be YYYY-MM-DD.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      const zone = await workspaceTimeZone(auth.userId, args.timeZone);
      const day = (args.date as string | undefined) ?? localDateForZone(new Date(), zone.timeZone);
      const waitingOn = await loadWaitingOn(auth.userId, { today: day, timeZone: zone.timeZone });
      return toolResult(rpc.id, { date: day, timeZone: zone.timeZone, timeZoneSource: zone.source, waitingOn });
    }
    if (name === 'dokkit_suggest_reschedule') {
      if (!hasOnlyKeys(args, ['taskId','phrase','timeZone']) || !validUuid(args.taskId) || typeof args.phrase !== 'string' || !args.phrase.trim() || args.phrase.length > 300) return toolError(rpc.id, 'taskId and a reschedule phrase are required.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.'); } }
      return toolResult(rpc.id, await suggestTaskReschedule(auth.userId, { taskId: args.taskId as string, phrase: args.phrase as string, timeZone: args.timeZone }));
    }
    if (name === 'dokkit_read_day_compact') {
      if (!hasOnlyKeys(args, ['date','timeZone']) || !validDate(args.date)) return toolError(rpc.id, 'A valid local date is required.');
      const zone = await workspaceTimeZone(auth.userId, args.timeZone);
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', zone.timeZone);
      const dayResponse = await readDay(new NextRequest(url, { headers: new Headers({ authorization: request.headers.get('authorization') || '' }) }));
      const dayData = await dayResponse.json().catch(() => ({}));
      if (!dayResponse.ok) return toolError(rpc.id, typeof dayData.error === 'string' ? dayData.error : 'The workspace day could not be read.');
      const allOpenWork = dayData.openWork ?? [];
      const visibleOpenWork = allOpenWork.slice(0, 8);
      const omittedOpenWork = Math.max(0, allOpenWork.length - visibleOpenWork.length);
      return toolResult(rpc.id, {
        day: dayData.day,
        timeZone: dayData.timeZone ?? zone.timeZone,
        timeZoneSource: zone.source,
        capacity: dayData.capacity ?? null,
        whatNext: dayData.whatNext ?? null,
        waitingOn: dayData.waitingOn ?? null,
        constraints: dayData.constraints ?? [],
        commitments: (dayData.commitments ?? []).map((item: any) => ({ id: item.id, type: item.type, title: item.title, startAt: item.startAt, endAt: item.endAt, allDay: item.allDay, place: item.place, job: item.job ?? null })),
        openWork: visibleOpenWork.map((task: any) => ({ id: task.id, title: task.title, status: task.status, remainingEstimateMins: task.remainingEstimateMins, intendedTime: task.intendedTime, surfaceDate: task.surfaceDate, dueDate: task.dueDate, placementState: task.placementState, job: task.job ?? null, dependsOnTaskId: task.dependsOnTaskId ?? task.depends_on_task_id ?? null, blockingTaskTitle: task.blockingTaskTitle ?? null, blocked: Boolean(task.blocked), ready: typeof task.ready === 'boolean' ? task.ready : !task.blocked, blockedBy: Array.isArray(task.blockedBy) ? task.blockedBy : [], blockingTask: task.blockingTask ?? null })),
        openWorkTotal: allOpenWork.length,
        openWorkOmitted: omittedOpenWork,
        warnings: [
          ...((dayData.operationalAssessment?.conflicts ?? []).map((conflict: any) => conflict.explanation || conflict.summary || conflict.kind || 'Conflict')),
          ...((dayData.operationalReasoning?.consensus?.warnings ?? []) as string[]),
          ...(omittedOpenWork > 0 ? [`Open work is capped at 8 items; ${omittedOpenWork} more item${omittedOpenWork === 1 ? '' : 's'} omitted. Use dokkit_read_day for the full list.`] : []),
        ],
      });
    }
    if (name === 'dokkit_list_trips') {
      if (!hasOnlyKeys(args, ['limit']) || (args.limit !== undefined && (!Number.isInteger(args.limit) || Number(args.limit) < 1 || Number(args.limit) > 100))) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      return toolResult(rpc.id, await listTrips(auth.userId, { limit: args.limit as number | undefined }));
    }
    if (name === 'dokkit_read_trip') {
      if (!hasOnlyKeys(args, ['tripId']) || !validUuid(args.tripId)) return toolError(rpc.id, 'A valid tripId is required.');
      return toolResult(rpc.id, await readTrip(auth.userId, { tripId: args.tripId }));
    }
    if (name === 'dokkit_delete_agent_task' || name === 'dokkit_undo_agent_task_delete' || name === 'dokkit_undo_task_action') {
      if (!auth.scopes.includes('tasks:manage')) return toolError(rpc.id, 'Task delete and undo also require tasks:manage.');
      if (name === 'dokkit_delete_agent_task') {
        if (!hasOnlyKeys(args, ['taskId','requestId','expectedUpdatedAt','reason','confirm','confirmed']) || !validUuid(args.taskId) || !validUuid(args.requestId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirm !== true || args.confirmed !== true || (args.reason !== undefined && (typeof args.reason !== 'string' || args.reason.length > 300))) return toolError(rpc.id, 'Deleting an agent task requires taskId, requestId, expectedUpdatedAt, confirm:true, confirmed:true and an optional short reason.');
        return toolResult(rpc.id, await deleteAgentTask(auth.userId, { taskId: args.taskId, requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, reason: args.reason as string | undefined, tokenId: auth.tokenId, authMethod: auth.authMethod }));
      }
      if (name === 'dokkit_undo_task_action') {
        if (!hasOnlyKeys(args, ['taskId','deletionId','requestId','confirm','confirmed']) || !validUuid(args.taskId) || (args.deletionId !== undefined && !validUuid(args.deletionId)) || !validUuid(args.requestId) || args.confirm !== true || args.confirmed !== true) return toolError(rpc.id, 'Undo requires taskId, requestId, confirm:true and confirmed:true, plus optional deletionId.');
        return toolResult(rpc.id, await undoLatestTaskAction(auth.userId, { taskId: args.taskId, requestId: args.requestId, deletionId: args.deletionId as string | undefined }));
      }
      if (!hasOnlyKeys(args, ['deletionId','requestId','confirm','confirmed']) || !validUuid(args.deletionId) || !validUuid(args.requestId) || args.confirm !== true || args.confirmed !== true) return toolError(rpc.id, 'Undo requires deletionId, requestId, confirm:true and confirmed:true.');
      return toolResult(rpc.id, await undoAgentTaskDelete(auth.userId, { deletionId: args.deletionId, requestId: args.requestId, tokenId: auth.tokenId, authMethod: auth.authMethod }));
    }
    if (name === 'dokkit_push_task_to_team') {
      const allowed = ['teamId','targetUserId','taskId','requestId','title','notes','suggestedMins','confirmed'];
      if (!hasOnlyKeys(args, allowed) || !validUuid(args.teamId) || !validUuid(args.targetUserId) || !validUuid(args.taskId) || !validUuid(args.requestId) || args.confirmed !== true ||
          (args.title !== undefined && (typeof args.title !== 'string' || !args.title.trim() || args.title.length > 140)) ||
          (args.notes !== undefined && args.notes !== null && (typeof args.notes !== 'string' || args.notes.length > 2000)) ||
          (args.suggestedMins !== undefined && args.suggestedMins !== null && (!Number.isInteger(args.suggestedMins) || args.suggestedMins < 0 || args.suggestedMins > 1440))) return toolError(rpc.id, 'Pushing a task to a teammate requires teamId, targetUserId, taskId, requestId, confirmed:true and valid optional fields.');
      return toolResult(rpc.id, await pushTaskToTeam(auth.userId, { teamId: args.teamId, targetUserId: args.targetUserId, taskId: args.taskId, title: args.title as string | undefined, notes: args.notes as string | null | undefined, suggestedMins: args.suggestedMins as number | null | undefined }));
    }
    if (name === 'dokkit_list_subtasks') {
      if (!hasOnlyKeys(args, ['taskId']) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId)) return toolError(rpc.id, 'A valid taskId is required.');
      const { data: task, error: taskError } = await supabaseAdmin.from('tasks').select('id').eq('id', args.taskId).eq('user_id', auth.userId).maybeSingle();
      if (taskError) throw taskError;
      if (!task) return toolError(rpc.id, 'Parent task not found in this workspace.');
      const { data, error } = await supabaseAdmin.from('subtasks').select('id,task_id,text,mins,done,order_index,created_at,updated_at').eq('user_id', auth.userId).eq('task_id', args.taskId).order('order_index', { ascending: true });
      if (error) throw error;
      return toolResult(rpc.id, { taskId: args.taskId, subtasks: data ?? [] });
    }
    if (name === 'dokkit_create_subtask') {
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, ['taskId','requestId','text','mins','confirmed']) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || (args.mins !== undefined && (!Number.isInteger(args.mins) || args.mins < 0 || args.mins > 1440)) || args.confirmed !== true) return toolError(rpc.id, 'Subtask creation requires a valid open task, requestId, text and confirmed:true after a direct user instruction.');
      const result = await createSubtask(auth.userId, { taskId: args.taskId, requestId: args.requestId, text: args.text, mins: args.mins as number | undefined });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_revise_subtask') {
      if (!hasOnlyKeys(args, ['taskId','subtaskId','expectedUpdatedAt','changes','confirmed']) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) || typeof args.subtaskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.subtaskId) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || args.confirmed !== true) return toolError(rpc.id, 'Subtask revision requires taskId, subtaskId, changes and confirmed:true.');
      const changes = args.changes as Record<string, unknown>;
      if (!hasOnlyKeys(changes, ['text','mins','done']) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Only text, mins and done can be revised.');
      if ('text' in changes && (typeof changes.text !== 'string' || !changes.text.trim() || changes.text.length > 500)) return toolError(rpc.id, 'Subtask text must contain 1–500 characters.');
      if ('mins' in changes && (!Number.isInteger(changes.mins) || (changes.mins as number) < 0 || (changes.mins as number) > 1440)) return toolError(rpc.id, 'Subtask mins must be an integer from 0 to 1440.');
      if ('done' in changes && typeof changes.done !== 'boolean') return toolError(rpc.id, 'Subtask done must be a boolean.');
      const result = await reviseSubtask(auth.userId, { taskId: args.taskId, subtaskId: args.subtaskId, expectedUpdatedAt: args.expectedUpdatedAt, changes: changes as { text?: string; mins?: number; done?: boolean } });
      return toolResult(rpc.id, { ...result, updated: true });
    }
    if (name === 'dokkit_start_task' || name === 'dokkit_stop_task' || name === 'dokkit_complete_task') {
      if (!hasOnlyKeys(args, ['taskId','requestId','expectedUpdatedAt','confirmed']) || typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || args.confirmed !== true) return toolError(rpc.id, 'Task lifecycle changes require taskId, stable UUID requestId, current expectedUpdatedAt and confirmed:true after a direct user instruction.');
      const action = name === 'dokkit_start_task' ? 'start' : name === 'dokkit_stop_task' ? 'stop' : 'complete';
      const result = await applyTaskLifecycle(auth.userId, { taskId: args.taskId, requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, action });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_promote_meeting_action') {
      if (!hasOnlyKeys(args, ['actionId','confirmed']) || typeof args.actionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.actionId) || args.confirmed !== true) return toolError(rpc.id, 'Meeting action promotion requires a valid actionId and confirmed:true after a direct user instruction.');
      const promotionRequest = new NextRequest(new URL('/app/api/meetings/actions/' + args.actionId + '/promote', request.url), { method: 'POST', headers: { authorization: request.headers.get('authorization') ?? '', 'content-type': 'application/json' }, body: JSON.stringify({ confirmed: true }) });
      const response = await promoteMeetingAction(promotionRequest, { params: Promise.resolve({ actionId: args.actionId }) });
      const result = await response.json();
      if (!response.ok) return toolError(rpc.id, typeof result.error === 'string' ? result.error : 'The meeting action could not be promoted.');
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_set_trip_timezone') {
      if (!hasOnlyKeys(args, ['tripId','expectedUpdatedAt','timeZone','confirmed']) ||
          typeof args.tripId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.tripId) ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          typeof args.timeZone !== 'string' || args.timeZone.length > 100 || args.confirmed !== true) {
        return toolError(rpc.id, 'Trip timezone revision requires tripId, expectedUpdatedAt, a valid IANA timeZone and confirmed:true after a direct user instruction.');
      }
      try { new Intl.DateTimeFormat('en-US', { timeZone: args.timeZone }).format(new Date(0)); }
      catch { return toolError(rpc.id, 'timeZone must be a valid IANA timezone.'); }
      const timezoneRequest = new NextRequest(new URL('/app/api/trips/' + encodeURIComponent(args.tripId) + '/timezone', request.url), {
        method: 'PATCH',
        headers: { authorization: request.headers.get('authorization') ?? '', 'content-type': 'application/json' },
        body: JSON.stringify({ timeZone: args.timeZone, expectedUpdatedAt: args.expectedUpdatedAt }),
      });
      const timezoneResponse = await reviseTripTimeZone(timezoneRequest, { params: Promise.resolve({ tripId: args.tripId }) });
      const timezoneResult = await timezoneResponse.json();
      if (!timezoneResponse.ok) return toolError(rpc.id, typeof timezoneResult.error === 'string' ? timezoneResult.error : 'Trip timezone could not be saved.');
      return toolResult(rpc.id, timezoneResult);
    }
    if (['dokkit_revise_job','dokkit_revise_meeting','dokkit_revise_trip_day','dokkit_revise_travel_activity'].includes(name)) {
      const idKey = name === 'dokkit_revise_job' ? 'jobId' : name === 'dokkit_revise_meeting' ? 'meetingId' : name === 'dokkit_revise_trip_day' ? 'tripDayId' : 'activityId';
      const revisionKeys = [idKey,'expectedUpdatedAt','changes','confirmed','impactReviewed', ...(name === 'dokkit_revise_meeting' ? ['timeZone'] : [])];
      if (!hasOnlyKeys(args, revisionKeys) || typeof args[idKey] !== 'string' || !/^[0-9a-f-]{36}$/i.test(args[idKey]) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || args.confirmed !== true) return toolError(rpc.id, 'Entity revision requires its id, expectedUpdatedAt, changes and confirmed:true after a direct user instruction.');
      const changes = args.changes as Record<string, unknown>;
      if (name === 'dokkit_revise_meeting' && args.timeZone !== undefined) {
        try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); }
        catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.', 'timeZone'); }
      }
      if (name === 'dokkit_revise_meeting' && typeof changes.startAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(changes.startAt)) {
        const zone = await workspaceTimeZone(auth.userId, args.timeZone);
        const normalized = zonedLocalDateTimeToUtc(changes.startAt.slice(0, 16), zone.timeZone);
        if (!normalized) return toolError(rpc.id, 'startAt must be a valid workspace-local YYYY-MM-DDTHH:mm wall clock.', 'startAt');
        changes.startAt = normalized;
      }
      if (name === 'dokkit_revise_meeting' && typeof changes.startAt === 'string' && args.impactReviewed !== true) return toolError(rpc.id, 'Preview the fixed-time change with dokkit_preview_day_change or dokkit_preview_day_transfer, review it with the user, then retry with impactReviewed:true and confirmed:true.');
      if (name === 'dokkit_revise_job' && changes.scheduledDate !== undefined) {
        const { data: currentJob, error: currentJobError } = await supabaseAdmin.from('jobs').select('scheduled_date').eq('id', args.jobId).eq('user_id', auth.userId).maybeSingle();
        if (currentJobError || !currentJob) return toolError(rpc.id, 'The current Job date could not be verified.');
        if ((currentJob.scheduled_date ?? null) !== changes.scheduledDate && args.impactReviewed !== true) return toolError(rpc.id, 'Preview the date-only Job change with dokkit_preview_job_date_change, review the result with the user, then retry with impactReviewed:true and confirmed:true.');
      }
      if (name === 'dokkit_revise_travel_activity' &&
          ['fixedTime','timeType','estimateMins','locationText','orderIndex','driveMinsToNext'].some((key) => changes[key] !== undefined) &&
          args.impactReviewed !== true) return toolError(rpc.id, 'Preview the Trip-local impact with dokkit_preview_travel_change, review it with the user, then retry with impactReviewed:true and confirmed:true.');

      const allowed = name === 'dokkit_revise_job'
        ? ['name','client','locationText','lat','lng','scheduledDate']
        : name === 'dokkit_revise_meeting'
          ? ['text','kind','status','durationMins','startAt','plannedDate','jobId','locationText','lat','lng','notes','summary']
          : name === 'dokkit_revise_trip_day'
            ? ['date','dayStart','dayEnd','notes','baseLocationText','baseLat','baseLng','driveFromBaseMins','arrivalTime','departureTime']
            : ['text','activityType','estimateMins','driveMinsToNext','locationText','orderIndex','status','lat','lng','timeType','fixedTime','stopKind','presence','jobId'];
      if (!hasOnlyKeys(changes, allowed) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain at least one supported property for this entity.');
      const input = { expectedUpdatedAt: args.expectedUpdatedAt, changes: changes as never };
      const result = name === 'dokkit_revise_job'
        ? await reviseJob(auth.userId, { ...input, jobId: args.jobId as string })
        : name === 'dokkit_revise_meeting'
          ? await reviseMeeting(auth.userId, { ...input, meetingId: args.meetingId as string })
          : name === 'dokkit_revise_trip_day'
            ? await reviseTripDay(auth.userId, { ...input, tripDayId: args.tripDayId as string })
            : await reviseTravelActivity(auth.userId, { ...input, activityId: args.activityId as string });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_list_inbox') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return toolError(rpc.id, 'limit must be an integer from 1 to 50.');
      const { data, error, count } = await supabaseAdmin.from('integration_proposals')
        .select('id,source,raw_text,proposals,status,created_at,updated_at,expires_at,approved_at', { count: 'exact' })
        .eq('user_id', auth.userId)
        .in('status', ['needs_review', 'approved'])
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      const batches = data ?? [];
      const batchIds = batches.map((batch) => batch.id);
      const { data: emailMessages, error: emailError } = batchIds.length
        ? await supabaseAdmin.from('inbound_messages')
            .select('id,proposal_batch_id,from_address,subject,received_at,status')
            .eq('user_id', auth.userId).in('proposal_batch_id', batchIds)
        : { data: [], error: null };
      if (emailError) throw emailError;
      return toolResult(rpc.id, {
        inboxCount: count ?? batches.length,
        returnedCount: batches.length,
        truncated: (count ?? batches.length) > batches.length,
        batches,
        emailMessages: emailMessages ?? [],
      });
    }
    if (name === 'dokkit_revise_inbox_proposal') {
      if (!hasOnlyKeys(args, ['batchId','proposalId','expectedUpdatedAt','changes','confirmed']) || args.confirmed !== true || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) || typeof args.proposalId !== 'string' || !args.proposalId.trim() || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes)) return toolError(rpc.id, 'Incoming revision requires batchId, proposalId, expectedUpdatedAt, changes and confirmed:true after a direct user instruction.');
      const changes = args.changes as Record<string, unknown>;
      const allowed = ['summary','surfaceDate','dueDate','intendedTime','estimateMins','jobId','locationText','existingTaskId'];
      if (!hasOnlyKeys(changes, allowed) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain only supported proposal properties.');
      if ('summary' in changes && (typeof changes.summary !== 'string' || !changes.summary.trim() || changes.summary.length > 500)) return toolError(rpc.id, 'summary must contain 1–500 characters.');
      for (const key of ['surfaceDate','dueDate'] as const) if (key in changes && changes[key] !== null && !validDate(changes[key])) return toolError(rpc.id, key + ' must be a valid YYYY-MM-DD date or null.');
      if ('intendedTime' in changes && changes.intendedTime !== null && (typeof changes.intendedTime !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(changes.intendedTime))) return toolError(rpc.id, 'intendedTime must be a valid 24-hour time or null.');
      if ('estimateMins' in changes && changes.estimateMins !== null && (!Number.isInteger(changes.estimateMins) || (changes.estimateMins as number) < 0 || (changes.estimateMins as number) > 1440)) return toolError(rpc.id, 'estimateMins must be an integer from 0 to 1440 or null.');
      if ('jobId' in changes && changes.jobId !== null && (typeof changes.jobId !== 'string' || !/^[0-9a-f-]{36}$/i.test(changes.jobId))) return toolError(rpc.id, 'jobId must be a valid job id or null.');
      if ('locationText' in changes && changes.locationText !== null && (typeof changes.locationText !== 'string' || changes.locationText.length > 500)) return toolError(rpc.id, 'locationText must be at most 500 characters or null.');
      if ('existingTaskId' in changes && changes.existingTaskId !== null && (typeof changes.existingTaskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(changes.existingTaskId))) return toolError(rpc.id, 'existingTaskId must be a valid task id or null.');
      const result = await reviseInboxProposal(auth.userId, { batchId: args.batchId, proposalId: args.proposalId, expectedUpdatedAt: args.expectedUpdatedAt, changes: changes as never });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_dismiss_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','expectedUpdatedAt','proposalIds','confirmed']) || args.confirmed !== true || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) || !Array.isArray(args.proposalIds) || !args.proposalIds.length || args.proposalIds.length > 50 || args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim())) return toolError(rpc.id, 'Incoming dismissal requires batchId, expectedUpdatedAt, 1–50 proposalIds and confirmed:true after a direct user instruction.');
      const result = await dismissInboxProposals(auth.userId, { batchId: args.batchId, proposalIds: args.proposalIds as string[], expectedUpdatedAt: args.expectedUpdatedAt });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_approve_inbox_proposals') {
      if (!hasOnlyKeys(args, ['batchId','expectedUpdatedAt','proposalIds','confirmed']) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || typeof args.batchId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.batchId) || !Array.isArray(args.proposalIds) || !args.proposalIds.length || args.proposalIds.length > 50 || args.proposalIds.some((id: unknown) => typeof id !== 'string' || !id.trim()) || args.confirmed !== true) return toolError(rpc.id, 'Approval requires batchId, 1–50 proposalIds and confirmed:true after an explicit user instruction.');
      const approved = await approveInboxProposals(auth.userId, { batchId: args.batchId, proposalIds: args.proposalIds as string[], expectedUpdatedAt: args.expectedUpdatedAt });
      const authorization = request.headers.get('authorization') || '';
      const headers = new Headers({ authorization, 'content-type': 'application/json' });
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(approved.batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: Promise.resolve({ proposalId: approved.batchId }) });
      const result = await response.json().catch(() => ({}));
      const { data: verifiedBatch, error: batchReadError } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,updated_at,proposals,committed_at').eq('id', approved.batchId).eq('user_id', auth.userId).maybeSingle();
      if (batchReadError) throw batchReadError;
      const committed = response.ok && result?.committed === true && verifiedBatch?.status === 'committed';
      const outcome = { approved: true, committed, alreadyApproved: approved.alreadyApproved ?? false, alreadyCommitted: approved.alreadyCommitted ?? false, batchId: approved.batchId, batch: verifiedBatch, commitResult: result, ...(committed ? {} : { message: result?.message || 'Approval was recorded, but one or more items did not commit. They remain in review.' }) };
      return jsonRpc(rpc.id, { isError: !committed, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    }
    if (name === 'dokkit_list_travel_records') {
      if (!hasOnlyKeys(args, ['tripId','limit']) || typeof args.tripId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.tripId) || (args.limit !== undefined && (!Number.isInteger(args.limit) || Number(args.limit) < 1 || Number(args.limit) > 200))) return toolError(rpc.id, 'Provide an owned tripId and optional limit from 1 to 200.');
      return toolResult(rpc.id, await listTravelRecords(auth.userId, { tripId: args.tripId, limit: args.limit as number | undefined }));
    }
    if (name === 'dokkit_create_travel_record') {
      const allowed = ['requestId','tripId','tripDayId','activityId','recordKind','docType','title','body','referenceCode','carrier','locationText','startsAt','endsAt','bookingStatus','providerName','statusNote','confirmed'];
      const uuid = (value: unknown) => typeof value === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(value);
      if (!hasOnlyKeys(args, allowed) || !uuid(args.requestId) || !uuid(args.tripId) || (args.tripDayId !== undefined && args.tripDayId !== null && !uuid(args.tripDayId)) || (args.activityId !== undefined && args.activityId !== null && !uuid(args.activityId)) || !['flight','accommodation','ground_transport','reservation','activity','insurance','correspondence','note','other'].includes(String(args.recordKind)) || !['flight','booking','ticket','email','note','other'].includes(String(args.docType)) || typeof args.title !== 'string' || !args.title.trim() || args.title.length > 200 || args.confirmed !== true) return toolError(rpc.id, 'Travel record creation requires valid IDs, supported kinds, a title and confirmed:true after a direct user instruction.');
      const result = await createTravelRecord(auth.userId, args as never);
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_revise_travel_record') {
      const allowed = ['recordId','expectedUpdatedAt','changes','confirmed'];
      const uuid = (value: unknown) => typeof value === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(value);
      if (!hasOnlyKeys(args, allowed) || !uuid(args.recordId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || args.confirmed !== true) return toolError(rpc.id, 'Travel record revision requires recordId, current expectedUpdatedAt, supported changes and confirmed:true.');
      const changes = args.changes as Record<string, unknown>;
      const fields = ['tripDayId','activityId','recordKind','docType','title','body','referenceCode','carrier','locationText','startsAt','endsAt','bookingStatus','providerName','statusNote'];
      if (!hasOnlyKeys(changes, fields) || Object.keys(changes).length === 0) return toolError(rpc.id, 'Changes must contain at least one supported Travel record field.');
      const result = await reviseTravelRecord(auth.userId, { recordId: args.recordId, expectedUpdatedAt: args.expectedUpdatedAt, changes: changes as never });
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_assess_travel_recovery') {
      const allowed = ['tripId','disruptionId','options'];
      const uuid = (value: unknown) => typeof value === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(value);
      if (!hasOnlyKeys(args, allowed) || !uuid(args.tripId) || !uuid(args.disruptionId) || !Array.isArray(args.options) || args.options.length < 1 || args.options.length > 20) return errorRpc(rpc.id, -32602, 'Provide an owned Trip, active disruption and 1–20 recovery options.');
      const optionFields = ['id','label','proposedArrivalAt','transferEstimateMins','bookingUrl','sourceLabel'];
      for (const option of args.options) {
        if (!hasOnlyKeys(option, optionFields) || typeof option.id !== 'string' || !option.id.trim() || typeof option.label !== 'string' || !option.label.trim() || option.label.length > 200 ||
            (option.proposedArrivalAt !== null && typeof option.proposedArrivalAt !== 'string') ||
            (option.transferEstimateMins !== undefined && option.transferEstimateMins !== null && (!Number.isInteger(option.transferEstimateMins) || option.transferEstimateMins < 0 || option.transferEstimateMins > 1440)) ||
            (option.bookingUrl !== undefined && option.bookingUrl !== null && typeof option.bookingUrl !== 'string') ||
            (option.sourceLabel !== undefined && option.sourceLabel !== null && typeof option.sourceLabel !== 'string')) return errorRpc(rpc.id, -32602, 'Each recovery option must contain only supported fields and valid timing/estimate values.');
      }
      return toolResult(rpc.id, await assessTravelDisruptionRecovery(auth.userId, { tripId: args.tripId, disruptionId: args.disruptionId, options: args.options as never }));
    }
      if (name === 'dokkit_list_travel_disruptions') {
      if (!hasOnlyKeys(args, ['tripId','limit']) || typeof args.tripId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.tripId) || (args.limit !== undefined && (!Number.isInteger(args.limit) || Number(args.limit) < 1 || Number(args.limit) > 200))) return toolError(rpc.id, 'Provide an owned tripId and optional limit from 1 to 200.');
      return toolResult(rpc.id, await listTravelDisruptions(auth.userId, { tripId: args.tripId, limit: args.limit as number | undefined }));
    }
    if (name === 'dokkit_report_travel_disruption') {
      const allowed = ['requestId','tripId','kind','title','details','travelDocumentId','activityId','sourceKind','providerReference','observedAt','effectiveAt','originalStartAt','originalEndAt','revisedStartAt','revisedEndAt','confirmed'];
      const uuid = (value: unknown) => typeof value === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(value);
      if (!hasOnlyKeys(args, allowed) || !uuid(args.requestId) || !uuid(args.tripId) || (args.travelDocumentId !== undefined && args.travelDocumentId !== null && !uuid(args.travelDocumentId)) || (args.activityId !== undefined && args.activityId !== null && !uuid(args.activityId)) || !['delay','cancellation','schedule_change','missed_connection','booking_change','closure','weather','other'].includes(String(args.kind)) || typeof args.title !== 'string' || !args.title.trim() || args.title.length > 200 || args.confirmed !== true) return toolError(rpc.id, 'Disruption reporting requires valid IDs, a supported kind, a title and confirmed:true after a direct user instruction.');
      const result = await createTravelDisruption(auth.userId, args as never);
      return toolResult(rpc.id, result);
    }
    if (name === 'dokkit_update_travel_disruption') {
      const allowed = ['disruptionId','expectedUpdatedAt','status','confirmed'];
      const uuid = (value: unknown) => typeof value === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(value);
      if (!hasOnlyKeys(args, allowed) || !uuid(args.disruptionId) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || typeof args.status !== 'string' || !TRAVEL_DISRUPTION_STATUSES.includes(args.status as TravelDisruptionStatus) || args.confirmed !== true) return toolError(rpc.id, 'Disruption review requires a valid ID, current expectedUpdatedAt, supported status and confirmed:true.');
      return toolResult(rpc.id, await updateTravelDisruptionStatus(auth.userId, { disruptionId: args.disruptionId, expectedUpdatedAt: args.expectedUpdatedAt, status: args.status as TravelDisruptionStatus }));
    }
    if (name === 'dokkit_read_working_context') {
      if (!hasOnlyKeys(args, ['days', 'limit', 'jobId']) ||
          (args.days !== undefined && (!Number.isInteger(args.days) || args.days < 30 || args.days > 365)) ||
          (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 200)) ||
          (args.jobId !== undefined && (typeof args.jobId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.jobId)))) {
        return toolError(rpc.id, 'Provide only days (30–365), limit (1–200), and an optional valid jobId.');
      }
      const days = (args.days as number | undefined) ?? 180;
      const limit = (args.limit as number | undefined) ?? 100;
      if (typeof args.jobId === 'string') {
        const { data: job, error: jobError } = await supabaseAdmin.from('jobs').select('id').eq('id', args.jobId).eq('user_id', auth.userId).maybeSingle();
        if (jobError) throw jobError;
        if (!job) return toolError(rpc.id, 'jobId does not belong to this workspace.');
      }
      const since = new Date(Date.now() - days * 86400000).toISOString();
      let taskQuery = supabaseAdmin.from('tasks')
        .select('id,text,estimate_mins,actual_mins,logged_mins,task_type_id,job_id,created_at,completed_at')
        .eq('user_id', auth.userId)
        .eq('status', 'done')
        .not('completed_at', 'is', null)
        .gte('completed_at', since)
        .order('completed_at', { ascending: false })
        .limit(limit);
      if (typeof args.jobId === 'string') taskQuery = taskQuery.eq('job_id', args.jobId);
      const { data: completedRows, error: taskError } = await taskQuery;
      if (taskError) throw taskError;
      const rows = completedRows ?? [];
      const typeIds = [...new Set(rows.map((row) => row.task_type_id).filter((id): id is string => typeof id === 'string'))];
      const jobIds = [...new Set(rows.map((row) => row.job_id).filter((id): id is string => typeof id === 'string'))];
      const [{ data: taskTypes, error: typeError }, { data: jobs, error: jobError }] = await Promise.all([
        typeIds.length
          ? supabaseAdmin.from('task_types').select('id,name').eq('user_id', auth.userId).in('id', typeIds)
          : Promise.resolve({ data: [], error: null }),
        jobIds.length
          ? supabaseAdmin.from('jobs').select('id,name').eq('user_id', auth.userId).in('id', jobIds)
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (typeError) throw typeError;
      if (jobError) throw jobError;
      const typesById = new Map<string, { id: string; name: string }>();
      for (const type of taskTypes ?? []) typesById.set(type.id, type);
      const jobsById = new Map<string, { id: string; name: string }>();
      for (const job of jobs ?? []) jobsById.set(job.id, job);
      const actualFor = (row: (typeof rows)[number]) => {
        const value = row.actual_mins ?? row.logged_mins;
        const numeric = typeof value === 'number' ? value : Number(value);
        return Number.isFinite(numeric) && numeric > 0 ? numeric : null;
      };
      const measured = rows.map((row) => ({ row, actual: actualFor(row) })).filter((item): item is { row: (typeof rows)[number]; actual: number } => item.actual !== null);
      const estimatedMeasured = measured.filter(({ row }) => Number(row.estimate_mins) > 0);
      const average = (values: number[]) => values.length ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
      const variancePct = estimatedMeasured.map(({ row, actual }) => ((actual - Number(row.estimate_mins)) / Number(row.estimate_mins)) * 100);
      const group = (key: 'job_id' | 'task_type_id') => {
        const groups = new Map<string, { count: number; actuals: number[]; estimates: number[] }>();
        for (const row of rows) {
          const id = row[key];
          if (!id) continue;
          const entry = groups.get(id) ?? { count: 0, actuals: [], estimates: [] };
          entry.count += 1;
          const actual = actualFor(row);
          if (actual !== null) entry.actuals.push(actual);
          if (actual !== null && Number(row.estimate_mins) > 0) entry.estimates.push((actual / Number(row.estimate_mins)) * 100);
          groups.set(id, entry);
        }
        return [...groups.entries()].map(([id, entry]) => ({
          id,
          name: key === 'job_id' ? jobsById.get(id)?.name ?? null : typesById.get(id)?.name ?? null,
          completedCount: entry.count,
          measuredCount: entry.actuals.length,
          averageActualMins: average(entry.actuals),
          averageActualToEstimatePct: entry.estimates.length ? Math.round(entry.estimates.reduce((sum, value) => sum + value, 0) / entry.estimates.length) : null,
        })).sort((a, b) => b.completedCount - a.completedCount);
      };
      return toolResult(rpc.id, {
        window: { days, since, through: new Date().toISOString() },
        sample: { returned: rows.length, limit, mayBeTruncated: rows.length === limit },
        totals: {
          completedCount: rows.length,
          measuredCount: measured.length,
          estimateComparisonCount: estimatedMeasured.length,
          averageEstimateMins: average(estimatedMeasured.map(({ row }) => Number(row.estimate_mins))),
          averageActualMins: average(estimatedMeasured.map(({ actual }) => actual)),
          averageVarianceMins: estimatedMeasured.length ? average(estimatedMeasured.map(({ row, actual }) => actual - Number(row.estimate_mins))) : null,
          averageVariancePct: average(variancePct),
        },
        byJob: group('job_id'),
        byTaskType: group('task_type_id'),
        recentCompleted: rows.map((row) => ({
          id: row.id,
          text: row.text,
          completedAt: row.completed_at,
          estimateMins: row.estimate_mins,
          actualMins: actualFor(row),
          actualSource: actualFor(row) !== null ? row.actual_mins != null ? 'actual_mins' : 'logged_mins' : null,
          jobId: row.job_id,
          
          taskTypeId: row.task_type_id,
          taskTypeName: row.task_type_id ? typesById.get(row.task_type_id)?.name ?? null : null,
        })),
        interpretation: 'Descriptive history only. A missing actual duration is not treated as zero; averages use only records with measured time. This summary does not set future estimates or schedule work.',
      });
    }
    if (name === 'dokkit_list_tasks') {
      if (!hasOnlyKeys(args, ['limit', 'date', 'status', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.status !== undefined && !['open','done','all'].includes(String(args.status))) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date, status (open, done or all) and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      let zoneInfo: { timeZone: string; source: string };
      try { zoneInfo = await workspaceTimeZone(auth.userId, args.timeZone); }
      catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const timeZone = zoneInfo.timeZone;
      const day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      const statusFilter = (args.status as string | undefined) ?? 'open';
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,trigger_condition,depends_on_task_id,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at,completed_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(1000);
      if (error) throw error;
      const readinessById = taskReadinessMap((data ?? []) as any[]);
      const nextDayLabel = localDateForZone(new Date(Date.parse(day + 'T12:00:00.000Z') + 36 * 3600000), timeZone);
      const dayStartUtc = zonedLocalDateTimeToUtc(day + 'T00:00', timeZone);
      const dayEndUtc = zonedLocalDateTimeToUtc(nextDayLabel + 'T00:00', timeZone);
      const tasks = (data ?? []).filter((task) => {
        if (statusFilter === 'open' && task.status === 'done') return false;
        if (statusFilter === 'done' && task.status !== 'done') return false;
        if (args.date === undefined) return true;
        if (statusFilter === 'done') {
          const completed = task.completed_at ? Date.parse(task.completed_at) : NaN;
          return !!dayStartUtc && !!dayEndUtc && Number.isFinite(completed) && completed >= Date.parse(dayStartUtc) && completed < Date.parse(dayEndUtc);
        }
        const surface = task.surface_date?.slice(0, 10) ?? null;
        if (!surface || surface > day) return false;
        const due = task.due_date?.slice(0, 10) ?? null;
        return !due || due >= day;
      }).slice(0, limit).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return {
          ...task,
          storedIntendedTime: task.intended_time ?? null,
          intended_time: carried ? null : task.intended_time ?? null,
          isCarriedForward: carried,
          ...taskReadinessFields(getTaskReadiness(task, { tasksById: readinessById })),
        };
      });
      return toolResult(rpc.id, { date: day, status: statusFilter, timeZone, timeZoneSource: zoneInfo.source, tasks });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit','status']) || (args.status !== undefined && !['open','closed','all'].includes(String(args.status)))) return toolError(rpc.id, 'Only limit and status (open, closed or all) are accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      return toolResult(rpc.id, await listJobs(auth.userId, { limit, status: (args.status as 'open' | 'closed' | 'all' | undefined) ?? 'open' }));
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const timedResult = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,planned_date,source,job_id,location_text,lat,lng,notes,summary,updated_at').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (timedResult.error) throw timedResult.error;
      let dayOnlyRows: any[] = [];
      try {
        const dayOnlyResult = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,planned_date,source,job_id,location_text,lat,lng,notes,summary,updated_at').eq('user_id', auth.userId).is('start_time', null).gte('planned_date', args.startDate).lte('planned_date', args.endDate).order('planned_date', { ascending: true }).limit(200);
        if (!dayOnlyResult.error) dayOnlyRows = dayOnlyResult.data ?? [];
      } catch { dayOnlyRows = []; }
      const data = [...(timedResult.data ?? []), ...dayOnlyRows.filter((row) => !(timedResult.data ?? []).some((item) => item.id === row.id))];
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, timeLabel: meeting.start_time ? null : 'No fixed time', titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
      });
      return toolResult(rpc.id, { dateRange: { startDate: args.startDate, endDate: args.endDate }, timeZone: args.timeZone, meetings });
    }
    if (name === 'dokkit_assess_travel_day') {
      if (!hasOnlyKeys(args, ['tripDayId', 'timeZone']) || typeof args.tripDayId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.tripDayId) || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || !args.timeZone.trim() || args.timeZone.length > 100))) return toolError(rpc.id, 'A valid tripDayId is required; an optional timeZone is accepted only as a legacy fallback.');
      const { data: day, error: dayError } = await supabaseAdmin.from('trip_days')
        .select('id,trip_id,date,day_start,day_end,arrival_time,departure_time,drive_from_base_mins,base_lat,base_lng,updated_at')
        .eq('id', args.tripDayId).maybeSingle();
      if (dayError) throw dayError;
      if (!day) return toolError(rpc.id, 'Trip day not found in this workspace.');
      const { data: trip, error: tripError } = await supabaseAdmin.from('trips')
        .select('id,time_zone').eq('id', day.trip_id).eq('user_id', auth.userId).maybeSingle();
      if (tripError) throw tripError;
      if (!trip) return toolError(rpc.id, 'Trip day not found in this workspace.');
      const { data: stops, error: stopsError } = await supabaseAdmin.from('activities')
        .select('id,text,activity_type,estimate_mins,status,order_index,drive_mins_to_next,time_type,fixed_time,stop_kind,presence,lat,lng')
        .eq('trip_day_id', day.id).eq('user_id', auth.userId).neq('status', 'done').order('order_index', { ascending: true });
      if (stopsError) throw stopsError;
      const hasScheduledFlight = (stops ?? []).some((stop) => stop.activity_type === 'flight');
      const dayAnchor = resolveScheduledDayAnchor(day, hasScheduledFlight);
      const dayStartMins = dayAnchor.windowStartMins;
      const dayEndMins = dayAnchor.windowEndMins;
      if (!Number.isFinite(dayStartMins) || !Number.isFinite(dayEndMins) || dayEndMins <= dayStartMins) return toolError(rpc.id, 'This trip day has no valid saved work window. Dokkit cannot assess feasibility without it.');
      const tripTimeZone = typeof trip.time_zone === 'string' && trip.time_zone ? trip.time_zone : args.timeZone as string | undefined;
      if (!tripTimeZone) return toolError(rpc.id, 'This Trip has no saved timezone. Set its timezone before assessing the day.');
      try { new Intl.DateTimeFormat('en-US', { timeZone: tripTimeZone }).format(new Date(0)); }
      catch { return toolError(rpc.id, 'The saved Trip timezone is invalid. Correct it before assessing the day.'); }
      const startUtc = zonedLocalDateTimeToUtc(day.date + 'T00:00', tripTimeZone);
      const nextDate = new Date(day.date + 'T00:00:00.000Z');
      nextDate.setUTCDate(nextDate.getUTCDate() + 1);
      const endUtc = zonedLocalDateTimeToUtc(nextDate.toISOString().slice(0, 10) + 'T00:00', tripTimeZone);
      if (!startUtc || !endUtc) return toolError(rpc.id, 'The saved Trip timezone could not be used to resolve this trip day.');
      const { data: meetings, error: meetingsError } = await supabaseAdmin.from('meetings')
        .select('id,start_time,duration_mins,text,status')
        .eq('user_id', auth.userId).gte('start_time', startUtc).lt('start_time', endUtc)
        .in('status', ['scheduled', 'tentative']).order('start_time', { ascending: true });
      if (meetingsError) throw meetingsError;
      const { data: settings } = await supabaseAdmin.from('user_settings')
        .select('travel_sort_mode').eq('user_id', auth.userId).maybeSingle();
      const sortMode = (settings?.travel_sort_mode || 'manual') as SortMode;
      const referencePoint = day.base_lat != null && day.base_lng != null
        ? { lat: day.base_lat, lng: day.base_lng } : null;
      const orderedStops = sortActivities((stops ?? []).map((stop) => ({
        id: stop.id,
        text: stop.text,
        time_type: stop.time_type,
        fixed_time: stop.fixed_time,
        estimate_mins: stop.estimate_mins ?? 0,
        drive_mins_to_next: stop.drive_mins_to_next ?? 0,
        order_index: stop.order_index,
        lat: stop.lat ?? null,
        lng: stop.lng ?? null,
      })), sortMode, referencePoint);
      const assessed = assessTravelDayWithMeetings({
        dayStartMins,
        dayEndMins,
        baseDriveMins: day.base_lat != null && day.base_lng != null && day.drive_from_base_mins != null && day.drive_from_base_mins > 0 ? day.drive_from_base_mins : null,
        stops: orderedStops.map((stop) => ({
          id: stop.id,
          fixedTime: stop.time_type === 'fixed' ? stop.fixed_time : null,
          durationMins: (stops ?? []).find((row) => row.id === stop.id)?.status === 'done' ? 0 : stop.estimate_mins,
          driveMinsToNext: stop.drive_mins_to_next > 0 ? stop.drive_mins_to_next : null,
          sourceOrderIndex: (stops ?? []).findIndex((source) => source.id === stop.id),
        })),
        meetings: (meetings ?? []).map((meeting) => ({
          id: meeting.id,
          startAt: meeting.start_time,
          startTimeLocal: localClockForInstant(meeting.start_time, tripTimeZone),
          durationMins: meeting.duration_mins ?? 45,
        })),
      });
      const stopById = new Map((stops ?? []).map((stop) => [stop.id, stop]));
      const meetingById = new Map((meetings ?? []).map((meeting) => [meeting.id, meeting]));
      const meetingAssessmentById = new Map(assessed.meetings.map((meeting) => [meeting.id, meeting]));
      const sequence: Array<Record<string, unknown>> = assessed.assessment.stops.flatMap<Record<string, unknown>>((item, sequenceIndex) => {
        const stop = stopById.get(item.id);
        if (stop) return [{
          sequenceIndex,
          kind: 'stop' as const,
          id: stop.id,
          title: stop.text,
          activityType: stop.activity_type,
          status: item.status,
          fixedTime: stop.time_type === 'fixed' ? stop.fixed_time : null,
          durationMins: stop.status === 'done' ? 0 : (stop.estimate_mins ?? 0),
          incomingDriveMins: item.incomingDriveMins,
          earliestArrivalMins: item.earliestArrivalMins,
          slackMins: item.slackMins,
          latestDepartureMins: item.latestDepartureMins,
        }];
        const meeting = meetingById.get(item.id);
        if (!meeting) return [];
        const meetingAssessment = meetingAssessmentById.get(meeting.id);
        return [{
          sequenceIndex,
          kind: 'meeting' as const,
          id: meeting.id,
          title: meeting.text,
          startAt: meeting.start_time,
          startTimeLocal: localClockForInstant(meeting.start_time, tripTimeZone),
          durationMins: meeting.duration_mins ?? 45,
          status: meetingAssessment?.status ?? 'unverifiable',
          incomingDriveMins: item.incomingDriveMins,
          earliestArrivalMins: item.earliestArrivalMins,
          slackMins: meetingAssessment?.slackMins ?? null,
          latestDepartureMins: meetingAssessment?.latestDepartureMins ?? null,
        }];
      });
      return toolResult(rpc.id, {
        tripDay: { id: day.id, tripId: day.trip_id, date: day.date, dayStart: day.day_start, dayEnd: day.day_end, arrivalTime: day.arrival_time, departureTime: day.departure_time, updatedAt: day.updated_at },
        timeZone: tripTimeZone,
        itineraryOrderPreserved: true,
        sortMode,
        persistedRecordsChanged: false,
        sequence,
        transitions: assessed.transitions,
        assessment: assessed.assessment,
        meetings: assessed.meetings,
        evidence: {
          knownDriveMins: assessed.assessment.totalKnownDriveMins,
          unknownLegCount: assessed.assessment.unknownLegCount,
          unknownRoutesRemainUnknown: true,
          note: 'This assessment does not calculate routes or reorder stops. It uses saved route evidence only; unknown transitions remain unverifiable.',
        },
      });
    }
    if (name === 'dokkit_list_travel') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate) return toolError(rpc.id, 'Provide a valid inclusive startDate and endDate (YYYY-MM-DD).');
      const { data: trips, error: tripError } = await supabaseAdmin.from('trips').select('id,name,start_date,end_date,intent,time_zone,updated_at').eq('user_id', auth.userId).lte('start_date', args.endDate).gte('end_date', args.startDate).order('start_date', { ascending: true }).limit(100);
      if (tripError) throw tripError;
      const tripIds = (trips ?? []).map((trip) => trip.id);
      const { data: days, error: dayError } = tripIds.length ? await supabaseAdmin.from('trip_days').select('id,trip_id,date,day_start,day_end,arrival_time,departure_time,notes,base_location_text,base_lat,base_lng,drive_from_base_mins,route_polyline,updated_at').in('trip_id', tripIds).gte('date', args.startDate).lte('date', args.endDate).order('date', { ascending: true }) : { data: [], error: null };
      if (dayError) throw dayError;
      const dayIds = (days ?? []).map((day) => day.id);
      const { data: stops, error: stopError } = dayIds.length ? await supabaseAdmin.from('activities').select('id,trip_day_id,text,activity_type,estimate_mins,presence,status,order_index,location_text,lat,lng,job_id,drive_mins_to_next,time_type,fixed_time,stop_kind,updated_at').eq('user_id', auth.userId).in('trip_day_id', dayIds).order('order_index', { ascending: true }) : { data: [], error: null };
      if (stopError) throw stopError;
      return toolResult(rpc.id, { trips: (trips ?? []).map((trip) => ({ ...trip, days: (days ?? []).filter((day) => day.trip_id === trip.id).map((day) => ({ ...day, stops: (stops ?? []).filter((stop) => stop.trip_day_id === day.id) })) })) });
    }
    const authorization = request.headers.get('authorization') || '';
    const headers = new Headers({ authorization, 'content-type': 'application/json' });
    let response: Response;
    if (name === 'dokkit_preview_day_transfer') {
      if (!hasOnlyKeys(args, ['sourceAt','sourceDate','change','timeZone']) || !args.change || typeof args.change !== 'object' || Array.isArray(args.change)) return toolError(rpc.id, 'A sourceAt instant and fixed commitment change are required.');
      if (args.timeZone !== undefined) { try { new Intl.DateTimeFormat('en', { timeZone: String(args.timeZone) }).format(new Date(0)); } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time zone.', 'timeZone'); } }
      const previewResponse = await previewDayTransfer(new NextRequest(new URL('/app/api/transitions/preview-transfer', request.url), {
        method: 'POST', headers, body: JSON.stringify({ ...(args.sourceAt ? { sourceAt: args.sourceAt } : {}), ...(args.sourceDate ? { sourceDate: args.sourceDate } : {}), ...(args.timeZone ? { timeZone: args.timeZone } : {}), change: args.change }),
      }));
      const previewData = await previewResponse.json().catch(() => ({}));
      if (!previewResponse.ok) return toolError(rpc.id, typeof previewData.error === 'string' ? previewData.error : 'The day transfer could not be assessed.');
      return toolResult(rpc.id, previewData);
    }
    if (name === 'dokkit_preview_job_date_change') {
      if (!hasOnlyKeys(args, ['change']) || !args.change || typeof args.change !== 'object' || Array.isArray(args.change)) return toolError(rpc.id, 'A date-only Job change object is required.');
      const previewResponse = await previewJobDateChange(new NextRequest(new URL('/app/api/transitions/job-date-preview', request.url), {
        method: 'POST', headers, body: JSON.stringify({ change: args.change }),
      }));
      const previewData = await previewResponse.json().catch(() => ({}));
      if (!previewResponse.ok) return toolError(rpc.id, typeof previewData.error === 'string' ? previewData.error : 'The Job date change could not be assessed.');
      return toolResult(rpc.id, previewData);
    }
    if (name === 'dokkit_preview_travel_change') {
      if (!hasOnlyKeys(args, ['change']) || !args.change || typeof args.change !== 'object' || Array.isArray(args.change)) return toolError(rpc.id, 'A Travel change object is required.');
      const previewResponse = await previewTravelTransition(new NextRequest(new URL('/app/api/travel/transition-preview', request.url), {
        method: 'POST', headers, body: JSON.stringify({ change: args.change }),
      }));
      const previewData = await previewResponse.json().catch(() => ({}));
      if (!previewResponse.ok) return toolError(rpc.id, typeof previewData.error === 'string' ? previewData.error : 'The Travel change could not be assessed.');
      return toolResult(rpc.id, previewData);
    }
    if (name === 'dokkit_preview_day_change') {
      if (!hasOnlyKeys(args, ['date', 'timeZone', 'change']) || !validDate(args.date) ||
          typeof args.timeZone !== 'string' || !args.timeZone.trim() || args.timeZone.length > 100 ||
          !args.change || typeof args.change !== 'object' || Array.isArray(args.change)) return toolError(rpc.id, 'A valid date, IANA timeZone and proposed change are required.');
      try { new Intl.DateTimeFormat('en', { timeZone: args.timeZone }).format(new Date(0)); }
      catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const rawChange = args.change as Record<string, unknown>;
      const change: Record<string, unknown> = { ...rawChange };
      // Accept common aliases and clock forms from agents: taskId/meetingId/id,
      // and startMinute as an integer, digits, HH:MM or a 9am-style clock.
      if (change.targetId === undefined) {
        const alias = change.taskId ?? change.meetingId ?? change.commitmentId ?? change.id;
        if (typeof alias === 'string' && alias.trim()) change.targetId = alias.trim();
      }
      delete change.taskId; delete change.meetingId; delete change.commitmentId; delete change.id;
      if (change.operation === undefined && change.targetId !== undefined && change.proposalId === undefined) change.operation = 'update';
      if (change.startMinute === undefined && typeof change.startTime === 'string') change.startMinute = change.startTime;
      delete change.startTime;
      if (change.operation === 'update' && change.kind !== undefined) delete change.kind;
      if (typeof change.startMinute === 'string') {
        const text = change.startMinute.trim().toLowerCase();
        const clock = text.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
        if (clock) {
          let hour = Number(clock[1]);
          const minute = clock[2] === undefined ? 0 : Number(clock[2]);
          if (clock[3] === 'pm' && hour < 12) hour += 12;
          if (clock[3] === 'am' && hour === 12) hour = 0;
          if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) change.startMinute = hour * 60 + minute;
          else if (/^\d+$/.test(text) && minute === 0) change.startMinute = Number(text);
        } else if (/^\d{1,4}$/.test(text)) change.startMinute = Number(text);
      }
      if (change.operation === 'create') {
        if (!hasOnlyKeys(change, ['operation','proposalId','kind','title','startMinute','durationMins','place']) ||
            typeof change.proposalId !== 'string' || !change.proposalId.trim() || change.proposalId.length > 100 ||
            !['task','meeting','calendar'].includes(String(change.kind)) ||
            typeof change.title !== 'string' || !change.title.trim() || change.title.length > 300 ||
            !Number.isInteger(change.startMinute) || Number(change.startMinute) < 0 || Number(change.startMinute) > 1439) return toolError(rpc.id, 'A new commitment preview requires proposalId, kind, title and a local startMinute (minutes from midnight or HH:MM).');
      } else if (change.operation === 'update') {
        if (!hasOnlyKeys(change, ['operation','targetId','title','startMinute','durationMins','place']) ||
            typeof change.targetId !== 'string' || !change.targetId.trim() || change.targetId.length > 100 ||
            !Number.isInteger(change.startMinute) || Number(change.startMinute) < 0 || Number(change.startMinute) > 1439) return toolError(rpc.id, 'A revision preview requires targetId (or taskId/meetingId) and a local startMinute (minutes from midnight or HH:MM).');
      } else return toolError(rpc.id, 'Only create and update previews are supported.');
      if (change.durationMins !== undefined && change.durationMins !== null && (!Number.isFinite(change.durationMins) || Number(change.durationMins) < 0 || Number(change.durationMins) > 1440)) return toolError(rpc.id, 'durationMins must be between 0 and 1440, or null when unknown.');
      if (change.place !== undefined && change.place !== null && (typeof change.place !== 'string' || change.place.length > 500)) return toolError(rpc.id, 'place must be a string, null, or omitted.');
      if (change.title !== undefined && (typeof change.title !== 'string' || change.title.length > 300)) return toolError(rpc.id, 'title must be a string of at most 300 characters.');
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', args.timeZone);
      const dayResponse = await readDay(new NextRequest(url, { headers }));
      if (!dayResponse.ok) {
        const failure = await dayResponse.json().catch(() => ({}));
        return toolError(rpc.id, typeof failure.error === 'string' ? failure.error : 'The workspace day could not be read.');
      }
      const dayData = await dayResponse.json();
      const baseline = assessWorkspaceDayTransitions({ day: dayData.day, timeZone: dayData.timeZone, openWork: dayData.openWork ?? [], commitments: dayData.commitments ?? [], jobs: dayData.jobs ?? [], travel: dayData.travel ?? null });
      try { return toolResult(rpc.id, previewWorkspaceDayChange(baseline, change as never)); }
      catch (error) { return toolError(rpc.id, error instanceof Error ? error.message : 'The proposed change could not be assessed.'); }
    }
    if (name === 'dokkit_assess_daily_mobility') {
      if (!hasOnlyKeys(args, ['date']) || (args.date !== undefined && !validDate(args.date))) return toolError(rpc.id, 'Only an optional valid workspace-local date is accepted.');
      const url = new URL('/app/api/mobility/day-assessment', request.url);
      if (args.date) url.searchParams.set('date', args.date);
      const mobilityResponse = await assessMobilityDay(new NextRequest(url, { headers: { authorization: request.headers.get('authorization') || '' } }));
      const mobilityData = await mobilityResponse.json().catch(() => ({}));
      if (!mobilityResponse.ok) return toolError(rpc.id, typeof mobilityData.error === 'string' ? mobilityData.error : 'Daily mobility could not be assessed.');
      return toolResult(rpc.id, mobilityData);
    }
    if (name === 'dokkit_assess_day_transitions') {
      if (!hasOnlyKeys(args, ['date', 'timeZone']) || !validDate(args.date) || typeof args.timeZone !== 'string' || !args.timeZone.trim() || args.timeZone.length > 100) {
        return toolError(rpc.id, 'A valid date and IANA timeZone are required.');
      }
      try { new Intl.DateTimeFormat('en', { timeZone: args.timeZone }).format(new Date(0)); }
      catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date);
      url.searchParams.set('timeZone', args.timeZone);
      const dayResponse = await readDay(new NextRequest(url, { headers }));
      if (!dayResponse.ok) {
        const failure = await dayResponse.json().catch(() => ({}));
        return toolError(rpc.id, typeof failure.error === 'string' ? failure.error : 'The workspace day could not be read.');
      }
      const dayData = await dayResponse.json();
      const assessment = assessWorkspaceDayTransitions({
        day: dayData.day,
        timeZone: dayData.timeZone,
        openWork: dayData.openWork ?? [],
        commitments: dayData.commitments ?? [],
        jobs: dayData.jobs ?? [],
        travel: dayData.travel ?? null,
        disruptions: (dayData.travel?.disruptions ?? []).map((item: Record<string, unknown>) => ({
          id: item.id, tripId: item.tripId, tripName: dayData.travel?.trip?.name ?? null,
          tripDayId: item.tripDayId, activityId: item.activityId, title: item.title, kind: item.kind,
          status: item.status as 'open' | 'acknowledged', evidenceStatus: item.evidenceStatus as string,
          observedAt: item.observedAt as string,
          impact: item.impact as import('@/lib/travel/travelDisruptionImpact').TravelDisruptionImpact,
        })),
      });
      return toolResult(rpc.id, {
        ...assessment,
        travelContext: dayData.travel ? {
          present: dayData.travel.present === true,
          impact: dayData.travel.impact ?? null,
          trip: dayData.travel.trip ?? null,
          day: dayData.travel.day ?? null,
          stops: dayData.travel.stops ?? [],
          note: 'Use dokkit_assess_travel_day for the saved Trip-local stop sequence and route evidence.',
        } : null,
        authority: 'read_only',
        persistedRecordsChanged: false,
      });
    }
    if (name === 'dokkit_read_day') {
      if (!hasOnlyKeys(args, ['date', 'timeZone']) || !validDate(args.date) || typeof args.timeZone !== 'string') return toolError(rpc.id, 'A valid date and timeZone are required.');
      const url = new URL('/app/api/claude/v1/day', request.url);
      url.searchParams.set('date', args.date); url.searchParams.set('timeZone', args.timeZone);
      response = await readDay(new NextRequest(url, { headers }));
      const dayData = await response.json().catch(() => ({}));
      if (!response.ok) return jsonRpc(rpc.id, { isError: true, content: [{ type: 'text', text: JSON.stringify(dayData) }], structuredContent: dayData });
      const compact = {
        schemaVersion: dayData.schemaVersion,
        authority: dayData.authority,
        day: dayData.day,
        timeZone: dayData.timeZone,
        generatedAt: dayData.generatedAt,
        capacity: dayData.capacity,
        whatNext: dayData.whatNext ?? null,
        waitingOn: dayData.waitingOn ?? null,
        commitments: dayData.commitments ?? [],
                  openWork: (dayData.openWork ?? []).map((task: any) => ({
          id: task.id, title: task.title, status: task.status, remainingEstimateMins: task.remainingEstimateMins,
          durationKnown: task.durationKnown, dueDate: task.dueDate, intendedTime: task.intendedTime,
          timeRole: task.timeRole, surfaceDate: task.surfaceDate, isCarriedForward: task.isCarriedForward,
          isOverdue: task.isOverdue, placementState: task.placementState, job: task.job, place: task.place,
          dependsOnTaskId: task.dependsOnTaskId ?? task.depends_on_task_id ?? null,
          blockingTaskTitle: task.blockingTaskTitle ?? null,
          blocked: Boolean(task.blocked),
          ready: typeof task.ready === 'boolean' ? task.ready : !task.blocked,
          blockedBy: Array.isArray(task.blockedBy) ? task.blockedBy : [],
        })),
        jobs: dayData.jobs ?? [],
        operationalAssessment: dayData.operationalAssessment ? {
          coverage: dayData.operationalAssessment.coverage,
          summary: dayData.operationalAssessment.summary,
          conflicts: dayData.operationalAssessment.conflicts ?? [],
          timeline: dayData.operationalAssessment.timeline ?? [],
          transitions: dayData.operationalAssessment.transitions ?? [],
          dateOnlyJobs: dayData.operationalAssessment.dateOnlyJobs ?? [],
        } : null,
        operationalReasoning: dayData.operationalReasoning ? {
          asOf: dayData.operationalReasoning.asOf,
          v3Day: dayData.operationalReasoning.v3Day,
          consensus: dayData.operationalReasoning.consensus,
        } : null,
        travel: dayData.travel ?? null,
      };
      return toolResult(rpc.id, compact);
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed','impactReviewed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      const taskChanges = args.changes as Record<string, unknown>;
      const changesFixedTime = 'intendedTime' in taskChanges && taskChanges.intendedTime !== null && taskChanges.intendedTime !== undefined;
      const changesClock = 'intendedTime' in taskChanges;
      if ((changesFixedTime || (changesClock && typeof taskChanges.surfaceDate === 'string')) && args.impactReviewed !== true) {
        const { data: currentTask } = await supabaseAdmin.from('tasks').select('intended_time,surface_date').eq('id', args.taskId).eq('user_id', auth.userId).maybeSingle();
        const newTime = taskChanges.intendedTime;
        const newDate = 'surfaceDate' in taskChanges ? taskChanges.surfaceDate : currentTask?.surface_date ?? null;
        const fixedTimeChanges = changesClock && String(newTime ?? '') !== String(currentTask?.intended_time ?? '') && (newTime != null || currentTask?.intended_time != null);
        const fixedDateMoves = String(newDate ?? '') !== String(currentTask?.surface_date ?? '') && (newTime != null || currentTask?.intended_time != null);
        if (fixedTimeChanges || fixedDateMoves) return toolError(rpc.id, 'Preview the fixed-time change with dokkit_preview_day_change or dokkit_preview_day_transfer, review it with the user, then retry with impactReviewed:true and confirmed:true.');
      }
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: Promise.resolve({ taskId: args.taskId }) });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','kind','status','durationMins','startTime','plannedDate','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed','impactReviewed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.kind !== undefined && !['appointment','meeting','call','inspection','event','booking','other'].includes(args.kind)) || (args.status !== undefined && !['scheduled','tentative','completed','cancelled','no_show'].includes(args.status)) || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.plannedDate !== undefined && args.plannedDate !== null && !validDate(args.plannedDate)) || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      if (args.startTime == null && args.plannedDate == null) return toolError(rpc.id, 'A meeting needs a date. Supply startTime with timeZone, or plannedDate for a day-only commitment.');
      const normalizedStartTime = args.startTime == null ? null : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      if (args.startTime != null && args.impactReviewed !== true) return toolError(rpc.id, 'Preview the fixed-time meeting with dokkit_preview_day_change, review it with the user, then retry with impactReviewed:true and confirmed:true.');
      const resolvedPlannedDate = args.plannedDate ?? (normalizedStartTime ? localDateForZone(new Date(normalizedStartTime), args.timeZone) : null);
      if (args.startTime != null && args.plannedDate && resolvedPlannedDate !== args.plannedDate) return toolError(rpc.id, 'plannedDate does not match the date of startTime.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, kind: args.kind, status: args.status, durationMins: args.durationMins, startTime: normalizedStartTime, plannedDate: resolvedPlannedDate, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
      const meetingData = await response.json().catch(() => ({}));
      if (response.ok && normalizedStartTime) {
        const stated = titleClockMinutes(args.text as string);
        const actualClock = localClockForInstant(normalizedStartTime, args.timeZone as string);
        const actual = Number(actualClock.slice(0, 2)) * 60 + Number(actualClock.slice(3, 5));
        if (stated !== null && stated !== actual) {
          meetingData.timeWarning = 'The text says ' + args.text.match(/\b(?:at\s*)?\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)/i)?.[0] + ' but startTime is ' + actualClock + '. Check which time is correct.';
        }
      }
      return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(meetingData) }], structuredContent: meetingData });
    } else if (name === 'dokkit_create_trip') {
      const allowed = ['requestId','name','startDate','endDate','intent','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || (args.intent !== undefined && args.intent !== 'work' && args.intent !== 'personal') || args.confirmed !== true) return toolError(rpc.id, 'A valid requestId, trip name, date range and confirmed:true are required.');
      response = await createTrip(new NextRequest(new URL('/app/api/trips', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, startDate: args.startDate, endDate: args.endDate, intent: args.intent }) }));
    } else if (name === 'dokkit_create_structured_tasks') {
      const uuid = typeof args.requestId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId);
      if (!hasOnlyKeys(args, ['rawText','requestId','proposals','confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || !uuid || !Array.isArray(args.proposals) || args.proposals.length < 1 || args.proposals.length > 100 || args.confirmed !== true) return toolError(rpc.id, 'Structured creation requires rawText evidence, a stable UUID requestId, 1–100 proposals and confirmed:true.');
      const batch = { batchId: args.requestId, source: 'agent', rawText: args.rawText, proposals: args.proposals };
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ batch, source: 'agent', requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'No valid structured proposals were produced. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: Promise.resolve({ proposalId: batchId }) });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else if (name === 'dokkit_create_tasks') {
      const stageOnly = args.stageOnly === true;
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed', 'stageOnly'])) return toolError(rpc.id, 'Unsupported argument for dokkit_create_tasks.', 'arguments');
      if (typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000) return toolError(rpc.id, 'rawText must contain 1–20000 characters.', 'rawText');
      if (args.timeZone !== undefined && typeof args.timeZone !== 'string') return toolError(rpc.id, 'timeZone must be an IANA time zone.', 'timeZone');
      if (typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId)) return toolError(rpc.id, 'requestId must be a stable UUID.', 'requestId');
      if (args.stageOnly !== undefined && typeof args.stageOnly !== 'boolean') return toolError(rpc.id, 'stageOnly must be a boolean.', 'stageOnly');
      if (!stageOnly && args.confirmed !== true) return toolError(rpc.id, 'confirmed:true is required after a direct user instruction.', 'confirmed');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      if (stageOnly) {
        // Staged-but-uncommitted preview: show what each proposal would change
        // against a possible matching open task, and write nothing.
        const possibleMatchIds = staged.proposals
          .map((item: any) => item.possibleMatch?.taskId)
          .filter((id: unknown): id is string => typeof id === 'string' && validUuid(id));
        const existingById = new Map<string, any>();
        if (possibleMatchIds.length > 0) {
          const { data: existingRows, error: existingError } = await supabaseAdmin.from('tasks')
            .select('id,text,surface_date,due_date,intended_time,time_role,trigger_condition,job_id,location_text,estimate_mins,status')
            .eq('user_id', auth.userId).in('id', [...new Set(possibleMatchIds)]);
          if (existingError) throw existingError;
          for (const row of existingRows ?? []) existingById.set(row.id, row);
        }
        const diffFields = ['title','surfaceDate','dueDate','intendedTime','timeRole','jobId','locationText','estimateMins','triggerCondition'];
        const preview = staged.proposals.map((item: any) => {
          const matchId = typeof item.possibleMatch?.taskId === 'string' ? item.possibleMatch.taskId : null;
          const existing = matchId ? existingById.get(matchId) ?? { id: matchId, text: item.possibleMatch?.text, job_id: item.possibleMatch?.jobId ?? null } : null;
          const rawProposed: Record<string, unknown> = {
            title: item.title ?? item.summary ?? null,
            surfaceDate: item.surfaceDate ?? null,
            dueDate: item.dueDate ?? null,
            intendedTime: item.intendedTime ?? null,
            timeRole: item.timeRole ?? null,
            jobId: item.jobId ?? null,
            locationText: item.locationText ?? null,
            estimateMins: item.estimateMins ?? null,
            triggerCondition: item.triggerCondition ?? null,
          };
          const current: Record<string, unknown> = existing ? {
            title: existing.text ?? null,
            surfaceDate: existing.surface_date ?? null,
            dueDate: existing.due_date ?? null,
            intendedTime: existing.intended_time ?? null,
            timeRole: existing.time_role ?? null,
            jobId: existing.job_id ?? null,
            locationText: existing.location_text ?? null,
            estimateMins: existing.estimate_mins ?? null,
            triggerCondition: existing.trigger_condition ?? null,
          } : {};
          // A merge must never empty an existing field. Show the value that
          // would actually be kept so an unchanged field is not a false change.
          const preserve = (field: string, value: unknown) => {
            if (existing && (value === null || value === undefined)) return current[field] ?? null;
            if (existing && field === 'estimateMins' && Number(value) === 0 && Number(current[field]) > 0) return current[field];
            return value ?? null;
          };
          const proposed: Record<string, unknown> = Object.fromEntries(
            diffFields.map((field) => [field, preserve(field, rawProposed[field])]),
          );
          return {
            proposalId: item.proposalId,
            title: proposed.title,
            sourceText: item.sourceText ?? null,
            possibleMatch: item.possibleMatch ?? null,
            diff: diffFields.map((field) => ({
              field,
              existing: existing ? current[field] ?? null : null,
              proposed: proposed[field] ?? null,
              changed: !existing || String(current[field] ?? '') !== String(proposed[field] ?? ''),
            })),
          };
        });
        return toolResult(rpc.id, {
          ...staged,
          committed: false,
          stageOnly: true,
          message: 'Staged only. Nothing has been written. Review the proposals and diff, then commit with confirmed:true and stageOnly omitted.',
          preview,
        });
      }
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: Promise.resolve({ proposalId: batchId }) });
      const committed = await commitResponse.json();
      const possibleMatches = staged.proposals
        .filter((item: any) => item.possibleMatch)
        .map((item: any) => ({ proposalId: item.proposalId, sourceText: item.sourceText ?? null, possibleMatch: item.possibleMatch }));
      const outcome = { batchId, stagedCount: staged.proposals.length, ignored: staged.ignored ?? [], possibleMatches, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else {
      return errorRpc(rpc.id, -32602, 'Unknown tool');
    }
    const data = await response.json();
    return jsonRpc(rpc.id, { isError: !response.ok, content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data });
  } catch (error) {
    if (error instanceof OperationalServiceError) return toolError(rpc.id, error.message);
    console.error('[mcp] tool execution failed', error instanceof Error ? error.message : 'unknown error');
    return toolError(rpc.id, 'Dokkit tool execution failed.');
  }
}