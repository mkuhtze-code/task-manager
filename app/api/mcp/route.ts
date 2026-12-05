import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { authenticateClaudeRequest } from '@/lib/claudeAuth';
import { GET as readDay } from '@/app/api/claude/v1/day/route';
import { POST as stageProposals } from '@/app/api/claude/v1/proposals/route';
import { POST as commitProposals } from '@/app/api/claude/v1/proposals/[proposalId]/commit/route';
import { POST as createJob } from '@/app/api/jobs/route';
import { POST as createMeeting } from '@/app/api/meetings/route';
import { POST as promoteMeetingAction } from '@/app/api/meetings/actions/[actionId]/promote/route';
import { POST as createTrip } from '@/app/api/trips/route';
import { PATCH as reviseTripTimeZone } from '@/app/api/trips/[tripId]/timezone/route';
import { POST as reviseTask } from '@/app/api/claude/v1/tasks/[taskId]/revise/route';
import type { CaptureProposalItem } from '@/lib/capture/proposal';
import { applyTaskLifecycle, approveInboxProposals, createSubtask, dismissInboxProposals, OperationalServiceError, reviseInboxProposal, reviseSubtask, reviseJob, reviseMeeting, reviseTripDay, reviseTravelActivity } from '@/lib/operations/operationalService';
import { assessTravelDayWithMeetings } from '@/lib/travel/travelDaySequence';
import { sortActivities, type SortMode } from '@/lib/travelSort';
import { resolveScheduledDayAnchor } from '@/lib/travel/travelContext';
import { assessWorkspaceDayTransitions } from '@/lib/transitions/workspaceDayTransitions';
import { previewWorkspaceDayChange } from '@/lib/transitions/transitionImpactPreview';

export const runtime = 'nodejs';
const RESOURCE_METADATA_URL = 'https://www.dokkit.space/app/.well-known/oauth-protected-resource/api/mcp';
type McpScope = 'today:read' | 'tasks:read' | 'tasks:manage' | 'jobs:read' | 'jobs:manage' | 'meetings:read' | 'meetings:manage' | 'travel:read' | 'travel:manage' | 'inbox:read' | 'inbox:manage';
type McpTool = { name: string; requiredScope: McpScope; description: string; inputSchema: Record<string, unknown> };

// Explicit allow-list. Administrative, account, security and preference APIs are never proxied.
const tools: McpTool[] = [
  { name: 'dokkit_read_day', requiredScope: 'today:read', description: 'Read Today, open work, meetings/calendar commitments, travel presence and supported capacity.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, timeZone: { type: 'string' } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_assess_day_transitions', requiredScope: 'today:read', description: 'Assess the fixed-time workspace day across explicit Tasks, Meetings and Calendar commitments using Dokkit’s shared deterministic transition engine. Includes linked Job context and date-only Jobs without inventing appointment times. Saved Trip-local route legs are reused only when explicit and adjacent in both itinerary order and the merged day sequence; use dokkit_assess_travel_day for the full Trip-local work-window assessment. Read-only.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\\\d{4}-\\\\d{2}-\\\\d{2}
  { name: 'dokkit_revise_job', requiredScope: 'jobs:manage', description: 'Revise an existing Job using its expectedUpdatedAt concurrency token. Supports name, client, location, coordinates and scheduled date; returns the verified saved Job. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { name: { type: 'string' }, client: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, scheduledDate: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['jobId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location and scheduled date.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_create_job', requiredScope: 'jobs:manage', description: 'Create a job the user has explicitly asked you to create, using Dokkit’s existing job API and entitlement checks. This is a real write. Require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_promote_meeting_action', requiredScope: 'tasks:manage', description: 'Promote one recorded meeting action into the canonical task ledger, linked back to its meeting and related Job. The action ID is the stable task identity, so retries cannot create duplicate tasks. Requires a direct user instruction and confirmed:true. This is a real task write.', inputSchema: { type: 'object', properties: { actionId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['actionId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Create a universal commitment (appointment, meeting, call, inspection, event or booking) the user has explicitly asked you to record, using Dokkit’s existing meeting API and entitlement checks. For timed meetings, supply startTime as a workspace-local YYYY-MM-DDTHH:mm wall clock (no UTC offset) and timeZone as an IANA zone; Dokkit converts it to UTC. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DDTHH:mm wall clock, without a UTC offset.' }, timeZone: { type: 'string', description: 'IANA time zone, for example Pacific/Auckland.' }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks. intended_time is the effective time for the requested workspace-local day; storedIntendedTime preserves the original stored value, and carried tasks have no effective time. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 }, date: { type: 'string' }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_read_working_context', requiredScope: 'tasks:read', description: 'Read an evidence-based summary of completed work from the authenticated workspace: recent completed tasks, measured time versus estimates, and patterns by Job and task type. Read-only; it does not expose account preferences or security settings.', inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 30, maximum: 365 }, limit: { type: 'integer', minimum: 1, maximum: 200 }, jobId: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_revise_task', requiredScope: 'tasks:manage', description: 'Revise one open task through Dokkit Capture’s shared commit writer after explicit user confirmation. Requires taskId, stable UUID requestId, current updatedAt and allow-listed changes. Supports title, estimate, dates, intended time, action/event role, location, Job and trigger condition. Cannot change status, start/stop work or delete tasks.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, estimateMins: { type: 'integer', minimum: 0, maximum: 1440 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, locationText: { type: ['string','null'], maxLength: 500 }, jobId: { type: ['string','null'] }, triggerCondition: { type: ['string','null'], maxLength: 500 } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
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
  { name: 'dokkit_revise_meeting', requiredScope: 'meetings:manage', description: 'Revise a Dokkit-owned commitment category, lifecycle, title, duration, start time, Job link, location or notes. Uses expectedUpdatedAt to reject stale writes and returns the verified saved Meeting. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, durationMins: { type: 'integer' }, startAt: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, notes: { type: ['string','null'] }, summary: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['meetingId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_set_trip_timezone', requiredScope: 'travel:manage', description: 'Set the authoritative IANA timezone for a Trip. This controls the local clock used for trip days and linked commitments; existing appointment instants are not changed. Uses expectedUpdatedAt and requires a direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100 }, confirmed: { type: 'boolean', const: true } }, required: ['tripId','expectedUpdatedAt','timeZone','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_trip_day', requiredScope: 'travel:manage', description: 'Revise a Trip day date, work window, notes, base location or arrival/departure times. Date must remain within the parent Trip. Uses expectedUpdatedAt and returns the verified saved Trip day. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { date: { type: 'string' }, dayStart: { type: 'string' }, dayEnd: { type: 'string' }, notes: { type: ['string','null'] }, baseLocationText: { type: ['string','null'] }, baseLat: { type: ['number','null'] }, baseLng: { type: ['number','null'] }, driveFromBaseMins: { type: ['integer','null'] }, arrivalTime: { type: ['string','null'] }, departureTime: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['tripDayId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_travel_activity', requiredScope: 'travel:manage', description: 'Revise a Trip activity title, type, estimate, order, location, status, time, presence or Job link. Uses expectedUpdatedAt and returns the verified saved activity. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { activityId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, activityType: { type: 'string', enum: ['stop','drive','flight','other'] }, estimateMins: { type: 'integer' }, driveMinsToNext: { type: 'integer' }, locationText: { type: ['string','null'] }, orderIndex: { type: 'integer' }, status: { type: 'string', enum: ['pending','done'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, timeType: { type: 'string', enum: ['flexible','fixed'] }, fixedTime: { type: ['string','null'] }, stopKind: { type: 'string', enum: ['work','leisure','food','stay','other'] }, presence: { type: 'string', enum: ['all_day','work_hours','fixed','duration'] }, jobId: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['activityId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_assess_travel_day', requiredScope: 'travel:read', description: 'Run Dokkit’s deterministic Travel day-sequence assessment for one owned trip day, including linked itinerary stops and meetings interpreted in the Trip’s saved local timezone. Returns the exact ordered stop/meeting sequence with per-item timing, route confidence, latest departure and slack where evidence supports them, plus day-level feasibility. Missing route evidence remains unknown; this tool is read-only and never reorders or changes the itinerary.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100, description: 'Optional legacy fallback; the saved Trip timezone is authoritative.' } }, required: ['tripDayId'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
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
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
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
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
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
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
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
      const response = await promoteMeetingAction(promotionRequest, { params: { actionId: args.actionId } });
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
      const timezoneResponse = await reviseTripTimeZone(timezoneRequest, { params: { tripId: args.tripId } });
      const timezoneResult = await timezoneResponse.json();
      if (!timezoneResponse.ok) return toolError(rpc.id, typeof timezoneResult.error === 'string' ? timezoneResult.error : 'Trip timezone could not be saved.');
      return toolResult(rpc.id, timezoneResult);
    }
    if (['dokkit_revise_job','dokkit_revise_meeting','dokkit_revise_trip_day','dokkit_revise_travel_activity'].includes(name)) {
      const idKey = name === 'dokkit_revise_job' ? 'jobId' : name === 'dokkit_revise_meeting' ? 'meetingId' : name === 'dokkit_revise_trip_day' ? 'tripDayId' : 'activityId';
      if (!hasOnlyKeys(args, [idKey,'expectedUpdatedAt','changes','confirmed']) || typeof args[idKey] !== 'string' || !/^[0-9a-f-]{36}$/i.test(args[idKey]) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || args.confirmed !== true) return toolError(rpc.id, 'Entity revision requires its id, expectedUpdatedAt, changes and confirmed:true after a direct user instruction.');
      const changes = args.changes as Record<string, unknown>;
      const allowed = name === 'dokkit_revise_job'
        ? ['name','client','locationText','lat','lng','scheduledDate']
        : name === 'dokkit_revise_meeting'
          ? ['text','kind','status','durationMins','startAt','jobId','locationText','lat','lng','notes','summary']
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
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(approved.batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: approved.batchId } });
      const result = await response.json();
      const { data: verifiedBatch, error: batchReadError } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,updated_at,proposals,committed_at').eq('id', approved.batchId).eq('user_id', auth.userId).maybeSingle();
      if (batchReadError) throw batchReadError;
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: response.ok, committed: response.ok, batchId: approved.batchId, batch: verifiedBatch, commitResult: result }, content: [{ type: 'text', text: JSON.stringify({ approved: response.ok, committed: response.ok, batch: verifiedBatch, commitResult: result }) }] });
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,lat,lng,scheduled_date,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,source,job_id,location_text,lat,lng,notes,summary,updated_at').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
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
    if (name === 'dokkit_preview_day_change') {
      if (!hasOnlyKeys(args, ['date', 'timeZone', 'change']) || !validDate(args.date) ||
          typeof args.timeZone !== 'string' || !args.timeZone.trim() || args.timeZone.length > 100 ||
          !args.change || typeof args.change !== 'object' || Array.isArray(args.change)) return toolError(rpc.id, 'A valid date, IANA timeZone and proposed change are required.');
      try { new Intl.DateTimeFormat('en', { timeZone: args.timeZone }).format(new Date(0)); }
      catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const change = args.change as Record<string, unknown>;
      if (change.operation === 'create') {
        if (!hasOnlyKeys(change, ['operation','proposalId','kind','title','startMinute','durationMins','place']) ||
            typeof change.proposalId !== 'string' || !change.proposalId.trim() || change.proposalId.length > 100 ||
            !['task','meeting','calendar'].includes(String(change.kind)) ||
            typeof change.title !== 'string' || !change.title.trim() || change.title.length > 300 ||
            !Number.isInteger(change.startMinute) || Number(change.startMinute) < 0 || Number(change.startMinute) > 1439) return toolError(rpc.id, 'A new commitment preview requires proposalId, kind, title and a local startMinute.');
      } else if (change.operation === 'update') {
        if (!hasOnlyKeys(change, ['operation','targetId','title','startMinute','durationMins','place']) ||
            typeof change.targetId !== 'string' || !change.targetId.trim() || change.targetId.length > 100 ||
            !Number.isInteger(change.startMinute) || Number(change.startMinute) < 0 || Number(change.startMinute) > 1439) return toolError(rpc.id, 'A revision preview requires targetId and a local startMinute.');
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','kind','status','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.kind !== undefined && !['appointment','meeting','call','inspection','event','booking','other'].includes(args.kind)) || (args.status !== undefined && !['scheduled','tentative','completed','cancelled','no_show'].includes(args.status)) || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, kind: args.kind, status: args.status, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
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
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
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
} }, timeZone: { type: 'string', minLength: 1, maxLength: 100 } }, required: ['date', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_preview_day_change', requiredScope: 'today:read', description: 'Preview the downstream transition impact of one proposed fixed-time Task, Meeting or Calendar commitment creation/revision. Deterministic and read-only; no writes, reordering or invented routes. Location changes and broken itinerary adjacency invalidate affected saved route evidence. Use the result for review before a separately authorized mutation.', inputSchema: { type: 'object', properties: { date: { type: 'string', pattern: '^\\\\d{4}-\\\\d{2}-\\\\d{2}
  { name: 'dokkit_revise_job', requiredScope: 'jobs:manage', description: 'Revise an existing Job using its expectedUpdatedAt concurrency token. Supports name, client, location, coordinates and scheduled date; returns the verified saved Job. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { name: { type: 'string' }, client: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, scheduledDate: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['jobId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location and scheduled date.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_create_job', requiredScope: 'jobs:manage', description: 'Create a job the user has explicitly asked you to create, using Dokkit’s existing job API and entitlement checks. This is a real write. Require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_promote_meeting_action', requiredScope: 'tasks:manage', description: 'Promote one recorded meeting action into the canonical task ledger, linked back to its meeting and related Job. The action ID is the stable task identity, so retries cannot create duplicate tasks. Requires a direct user instruction and confirmed:true. This is a real task write.', inputSchema: { type: 'object', properties: { actionId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['actionId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Create a universal commitment (appointment, meeting, call, inspection, event or booking) the user has explicitly asked you to record, using Dokkit’s existing meeting API and entitlement checks. For timed meetings, supply startTime as a workspace-local YYYY-MM-DDTHH:mm wall clock (no UTC offset) and timeZone as an IANA zone; Dokkit converts it to UTC. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DDTHH:mm wall clock, without a UTC offset.' }, timeZone: { type: 'string', description: 'IANA time zone, for example Pacific/Auckland.' }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks. intended_time is the effective time for the requested workspace-local day; storedIntendedTime preserves the original stored value, and carried tasks have no effective time. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 }, date: { type: 'string' }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_read_working_context', requiredScope: 'tasks:read', description: 'Read an evidence-based summary of completed work from the authenticated workspace: recent completed tasks, measured time versus estimates, and patterns by Job and task type. Read-only; it does not expose account preferences or security settings.', inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 30, maximum: 365 }, limit: { type: 'integer', minimum: 1, maximum: 200 }, jobId: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_revise_task', requiredScope: 'tasks:manage', description: 'Revise one open task through Dokkit Capture’s shared commit writer after explicit user confirmation. Requires taskId, stable UUID requestId, current updatedAt and allow-listed changes. Supports title, estimate, dates, intended time, action/event role, location, Job and trigger condition. Cannot change status, start/stop work or delete tasks.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, estimateMins: { type: 'integer', minimum: 0, maximum: 1440 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, locationText: { type: ['string','null'], maxLength: 500 }, jobId: { type: ['string','null'] }, triggerCondition: { type: ['string','null'], maxLength: 500 } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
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
  { name: 'dokkit_revise_meeting', requiredScope: 'meetings:manage', description: 'Revise a Dokkit-owned commitment category, lifecycle, title, duration, start time, Job link, location or notes. Uses expectedUpdatedAt to reject stale writes and returns the verified saved Meeting. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, durationMins: { type: 'integer' }, startAt: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, notes: { type: ['string','null'] }, summary: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['meetingId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_set_trip_timezone', requiredScope: 'travel:manage', description: 'Set the authoritative IANA timezone for a Trip. This controls the local clock used for trip days and linked commitments; existing appointment instants are not changed. Uses expectedUpdatedAt and requires a direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100 }, confirmed: { type: 'boolean', const: true } }, required: ['tripId','expectedUpdatedAt','timeZone','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_trip_day', requiredScope: 'travel:manage', description: 'Revise a Trip day date, work window, notes, base location or arrival/departure times. Date must remain within the parent Trip. Uses expectedUpdatedAt and returns the verified saved Trip day. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { date: { type: 'string' }, dayStart: { type: 'string' }, dayEnd: { type: 'string' }, notes: { type: ['string','null'] }, baseLocationText: { type: ['string','null'] }, baseLat: { type: ['number','null'] }, baseLng: { type: ['number','null'] }, driveFromBaseMins: { type: ['integer','null'] }, arrivalTime: { type: ['string','null'] }, departureTime: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['tripDayId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_travel_activity', requiredScope: 'travel:manage', description: 'Revise a Trip activity title, type, estimate, order, location, status, time, presence or Job link. Uses expectedUpdatedAt and returns the verified saved activity. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { activityId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, activityType: { type: 'string', enum: ['stop','drive','flight','other'] }, estimateMins: { type: 'integer' }, driveMinsToNext: { type: 'integer' }, locationText: { type: ['string','null'] }, orderIndex: { type: 'integer' }, status: { type: 'string', enum: ['pending','done'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, timeType: { type: 'string', enum: ['flexible','fixed'] }, fixedTime: { type: ['string','null'] }, stopKind: { type: 'string', enum: ['work','leisure','food','stay','other'] }, presence: { type: 'string', enum: ['all_day','work_hours','fixed','duration'] }, jobId: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['activityId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_assess_travel_day', requiredScope: 'travel:read', description: 'Run Dokkit’s deterministic Travel day-sequence assessment for one owned trip day, including linked itinerary stops and meetings interpreted in the Trip’s saved local timezone. Returns the exact ordered stop/meeting sequence with per-item timing, route confidence, latest departure and slack where evidence supports them, plus day-level feasibility. Missing route evidence remains unknown; this tool is read-only and never reorders or changes the itinerary.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100, description: 'Optional legacy fallback; the saved Trip timezone is authoritative.' } }, required: ['tripDayId'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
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
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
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
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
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
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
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
      const response = await promoteMeetingAction(promotionRequest, { params: { actionId: args.actionId } });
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
      const timezoneResponse = await reviseTripTimeZone(timezoneRequest, { params: { tripId: args.tripId } });
      const timezoneResult = await timezoneResponse.json();
      if (!timezoneResponse.ok) return toolError(rpc.id, typeof timezoneResult.error === 'string' ? timezoneResult.error : 'Trip timezone could not be saved.');
      return toolResult(rpc.id, timezoneResult);
    }
    if (['dokkit_revise_job','dokkit_revise_meeting','dokkit_revise_trip_day','dokkit_revise_travel_activity'].includes(name)) {
      const idKey = name === 'dokkit_revise_job' ? 'jobId' : name === 'dokkit_revise_meeting' ? 'meetingId' : name === 'dokkit_revise_trip_day' ? 'tripDayId' : 'activityId';
      if (!hasOnlyKeys(args, [idKey,'expectedUpdatedAt','changes','confirmed']) || typeof args[idKey] !== 'string' || !/^[0-9a-f-]{36}$/i.test(args[idKey]) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || args.confirmed !== true) return toolError(rpc.id, 'Entity revision requires its id, expectedUpdatedAt, changes and confirmed:true after a direct user instruction.');
      const changes = args.changes as Record<string, unknown>;
      const allowed = name === 'dokkit_revise_job'
        ? ['name','client','locationText','lat','lng','scheduledDate']
        : name === 'dokkit_revise_meeting'
          ? ['text','kind','status','durationMins','startAt','jobId','locationText','lat','lng','notes','summary']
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
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(approved.batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: approved.batchId } });
      const result = await response.json();
      const { data: verifiedBatch, error: batchReadError } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,updated_at,proposals,committed_at').eq('id', approved.batchId).eq('user_id', auth.userId).maybeSingle();
      if (batchReadError) throw batchReadError;
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: response.ok, committed: response.ok, batchId: approved.batchId, batch: verifiedBatch, commitResult: result }, content: [{ type: 'text', text: JSON.stringify({ approved: response.ok, committed: response.ok, batch: verifiedBatch, commitResult: result }) }] });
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,lat,lng,scheduled_date,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,source,job_id,location_text,lat,lng,notes,summary,updated_at').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','kind','status','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.kind !== undefined && !['appointment','meeting','call','inspection','event','booking','other'].includes(args.kind)) || (args.status !== undefined && !['scheduled','tentative','completed','cancelled','no_show'].includes(args.status)) || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, kind: args.kind, status: args.status, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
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
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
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
} }, timeZone: { type: 'string', minLength: 1, maxLength: 100 }, change: { type: 'object', properties: { operation: { type: 'string', enum: ['create','update'] }, proposalId: { type: 'string', minLength: 1, maxLength: 100 }, kind: { type: 'string', enum: ['task','meeting','calendar'] }, targetId: { type: 'string', minLength: 1, maxLength: 100 }, title: { type: 'string', maxLength: 300 }, startMinute: { type: 'integer', minimum: 0, maximum: 1439 }, durationMins: { type: ['integer','null'], minimum: 0, maximum: 1440 }, place: { type: ['string','null'], maxLength: 500 } }, required: ['operation','startMinute'], additionalProperties: false } }, required: ['date','timeZone','change'], additionalProperties: false } },
  { name: 'dokkit_revise_job', requiredScope: 'jobs:manage', description: 'Revise an existing Job using its expectedUpdatedAt concurrency token. Supports name, client, location, coordinates and scheduled date; returns the verified saved Job. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { jobId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { name: { type: 'string' }, client: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, scheduledDate: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['jobId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_jobs', requiredScope: 'jobs:read', description: 'List the authenticated user’s jobs with client, location and scheduled date.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } }, additionalProperties: false } },
  { name: 'dokkit_create_job', requiredScope: 'jobs:manage', description: 'Create a job the user has explicitly asked you to create, using Dokkit’s existing job API and entitlement checks. This is a real write. Require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, client: { type: 'string', maxLength: 200 }, locationText: { type: 'string', maxLength: 500 }, lat: { type: 'number', minimum: -90, maximum: 90 }, lng: { type: 'number', minimum: -180, maximum: 180 }, scheduledDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, confirmed: { type: 'boolean', const: true } }, required: ['name','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_promote_meeting_action', requiredScope: 'tasks:manage', description: 'Promote one recorded meeting action into the canonical task ledger, linked back to its meeting and related Job. The action ID is the stable task identity, so retries cannot create duplicate tasks. Requires a direct user instruction and confirmed:true. This is a real task write.', inputSchema: { type: 'object', properties: { actionId: { type: 'string' }, confirmed: { type: 'boolean', const: true } }, required: ['actionId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_meeting', requiredScope: 'meetings:manage', description: 'Create a universal commitment (appointment, meeting, call, inspection, event or booking) the user has explicitly asked you to record, using Dokkit’s existing meeting API and entitlement checks. For timed meetings, supply startTime as a workspace-local YYYY-MM-DDTHH:mm wall clock (no UTC offset) and timeZone as an IANA zone; Dokkit converts it to UTC. Validate any linked job belongs to this workspace. This is a real write; require confirmed:true only after a direct user instruction. No delete operation is available.', inputSchema: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, durationMins: { type: 'integer', minimum: 1, maximum: 1440 }, startTime: { type: ['string','null'], description: 'Workspace-local YYYY-MM-DDTHH:mm wall clock, without a UTC offset.' }, timeZone: { type: 'string', description: 'IANA time zone, for example Pacific/Auckland.' }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'], minimum: -90, maximum: 90 }, lng: { type: ['number','null'], minimum: -180, maximum: 180 }, notes: { type: ['string','null'] }, participants: { type: 'array', maxItems: 30, items: { type: 'string', maxLength: 120 } }, confirmed: { type: 'boolean', const: true } }, required: ['text','requestId','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_tasks', requiredScope: 'tasks:read', description: 'List the authenticated workspace’s tasks. intended_time is the effective time for the requested workspace-local day; storedIntendedTime preserves the original stored value, and carried tasks have no effective time. Read-only.', inputSchema: { type: 'object', properties: { limit: { type: 'integer', minimum: 1, maximum: 200 }, date: { type: 'string' }, timeZone: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_read_working_context', requiredScope: 'tasks:read', description: 'Read an evidence-based summary of completed work from the authenticated workspace: recent completed tasks, measured time versus estimates, and patterns by Job and task type. Read-only; it does not expose account preferences or security settings.', inputSchema: { type: 'object', properties: { days: { type: 'integer', minimum: 30, maximum: 365 }, limit: { type: 'integer', minimum: 1, maximum: 200 }, jobId: { type: 'string' } }, additionalProperties: false } },
  { name: 'dokkit_revise_task', requiredScope: 'tasks:manage', description: 'Revise one open task through Dokkit Capture’s shared commit writer after explicit user confirmation. Requires taskId, stable UUID requestId, current updatedAt and allow-listed changes. Supports title, estimate, dates, intended time, action/event role, location, Job and trigger condition. Cannot change status, start/stop work or delete tasks.', inputSchema: { type: 'object', properties: { taskId: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, estimateMins: { type: 'integer', minimum: 0, maximum: 1440 }, surfaceDate: { type: ['string','null'] }, dueDate: { type: ['string','null'] }, intendedTime: { type: ['string','null'] }, timeRole: { type: 'string', enum: ['act','event','deadline','arrival','conditional','unknown'] }, locationText: { type: ['string','null'], maxLength: 500 }, jobId: { type: ['string','null'] }, triggerCondition: { type: ['string','null'], maxLength: 500 } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['taskId','requestId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_create_tasks', requiredScope: 'tasks:manage', description: 'Create the tasks the user has explicitly asked you to create. Send the request through Dokkit Capture, resolve against the live workspace, then commit the resulting Claude-originated proposals immediately. This is a real task write; require confirmed:true only when the user directly instructed creation. Ambiguous or blocked items remain uncommitted and must be clarified. No Incoming approval is required for this directly authorised action.', inputSchema: { type: 'object', properties: { rawText: { type: 'string', minLength: 1, maxLength: 20000 }, timeZone: { type: 'string' }, requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, confirmed: { type: 'boolean', const: true } }, required: ['rawText', 'requestId', 'confirmed'], additionalProperties: false } },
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
  { name: 'dokkit_revise_meeting', requiredScope: 'meetings:manage', description: 'Revise a Dokkit-owned commitment category, lifecycle, title, duration, start time, Job link, location or notes. Uses expectedUpdatedAt to reject stale writes and returns the verified saved Meeting. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { meetingId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['appointment','meeting','call','inspection','event','booking','other'] }, status: { type: 'string', enum: ['scheduled','tentative','completed','cancelled','no_show'] }, durationMins: { type: 'integer' }, startAt: { type: ['string','null'] }, jobId: { type: ['string','null'] }, locationText: { type: ['string','null'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, notes: { type: ['string','null'] }, summary: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['meetingId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_meetings', requiredScope: 'meetings:read', description: 'List meetings and attendees for an inclusive workspace-local date range. Supply an IANA timeZone; each result includes the local start time and whether the title clock conflicts with the stored meeting time.', inputSchema: { type: 'object', properties: { startDate: { type: 'string' }, endDate: { type: 'string' }, timeZone: { type: 'string' } }, required: ['startDate', 'endDate', 'timeZone'], additionalProperties: false } },
  { name: 'dokkit_set_trip_timezone', requiredScope: 'travel:manage', description: 'Set the authoritative IANA timezone for a Trip. This controls the local clock used for trip days and linked commitments; existing appointment instants are not changed. Uses expectedUpdatedAt and requires a direct user instruction plus confirmed:true.', inputSchema: { type: 'object', properties: { tripId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100 }, confirmed: { type: 'boolean', const: true } }, required: ['tripId','expectedUpdatedAt','timeZone','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_trip_day', requiredScope: 'travel:manage', description: 'Revise a Trip day date, work window, notes, base location or arrival/departure times. Date must remain within the parent Trip. Uses expectedUpdatedAt and returns the verified saved Trip day. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { date: { type: 'string' }, dayStart: { type: 'string' }, dayEnd: { type: 'string' }, notes: { type: ['string','null'] }, baseLocationText: { type: ['string','null'] }, baseLat: { type: ['number','null'] }, baseLng: { type: ['number','null'] }, driveFromBaseMins: { type: ['integer','null'] }, arrivalTime: { type: ['string','null'] }, departureTime: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['tripDayId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_revise_travel_activity', requiredScope: 'travel:manage', description: 'Revise a Trip activity title, type, estimate, order, location, status, time, presence or Job link. Uses expectedUpdatedAt and returns the verified saved activity. Requires direct user instruction and confirmed:true.', inputSchema: { type: 'object', properties: { activityId: { type: 'string' }, expectedUpdatedAt: { type: 'string' }, changes: { type: 'object', properties: { text: { type: 'string' }, activityType: { type: 'string', enum: ['stop','drive','flight','other'] }, estimateMins: { type: 'integer' }, driveMinsToNext: { type: 'integer' }, locationText: { type: ['string','null'] }, orderIndex: { type: 'integer' }, status: { type: 'string', enum: ['pending','done'] }, lat: { type: ['number','null'] }, lng: { type: ['number','null'] }, timeType: { type: 'string', enum: ['flexible','fixed'] }, fixedTime: { type: ['string','null'] }, stopKind: { type: 'string', enum: ['work','leisure','food','stay','other'] }, presence: { type: 'string', enum: ['all_day','work_hours','fixed','duration'] }, jobId: { type: ['string','null'] } }, additionalProperties: false }, confirmed: { type: 'boolean', const: true } }, required: ['activityId','expectedUpdatedAt','changes','confirmed'], additionalProperties: false } },
  { name: 'dokkit_list_travel', requiredScope: 'travel:read', description: 'List trips, trip days and stops for an inclusive date range.', inputSchema: { type: 'object', properties: { startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' } }, required: ['startDate', 'endDate'], additionalProperties: false } },
  { name: 'dokkit_assess_travel_day', requiredScope: 'travel:read', description: 'Run Dokkit’s deterministic Travel day-sequence assessment for one owned trip day, including linked itinerary stops and meetings interpreted in the Trip’s saved local timezone. Returns the exact ordered stop/meeting sequence with per-item timing, route confidence, latest departure and slack where evidence supports them, plus day-level feasibility. Missing route evidence remains unknown; this tool is read-only and never reorders or changes the itinerary.', inputSchema: { type: 'object', properties: { tripDayId: { type: 'string' }, timeZone: { type: 'string', minLength: 1, maxLength: 100, description: 'Optional legacy fallback; the saved Trip timezone is authoritative.' } }, required: ['tripDayId'], additionalProperties: false } },
  { name: 'dokkit_create_trip', requiredScope: 'travel:manage', description: 'Create a trip and all calendar days atomically through Dokkit’s travel API. Use only after a direct user instruction. Supply a stable UUID requestId so retries cannot duplicate the trip. No delete operation is available.', inputSchema: { type: 'object', properties: { requestId: { type: 'string', pattern: '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$' }, name: { type: 'string', minLength: 1, maxLength: 200 }, startDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, endDate: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, intent: { type: 'string', enum: ['work','personal'] }, confirmed: { type: 'boolean', const: true } }, required: ['requestId','name','startDate','endDate','confirmed'], additionalProperties: false } },
];

async function authenticateAnyScope(request: NextRequest) {
  for (const scope of ['today:read', 'tasks:read', 'tasks:manage', 'jobs:read', 'jobs:manage', 'meetings:read', 'meetings:manage', 'travel:read', 'travel:manage', 'inbox:read', 'inbox:manage'] as const) {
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
function containsForbidden(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) => /(token|sql|userid|user_id)/i.test(key) || containsForbidden(child));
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
function toolError(id: unknown, message: string) {
  return jsonRpc(id, { isError: true, content: [{ type: 'text', text: message }] });
}
function toolResult(id: unknown, data: unknown) {
  return jsonRpc(id, { isError: false, structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] });
}

export async function POST(request: NextRequest) {
  const auth = await authenticateAnyScope(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: challenge() });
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
  const args = rpc.params?.arguments ?? {};
  if (containsForbidden(args)) return toolError(rpc.id, 'Arguments must not include credentials, SQL, or user identifiers.');

  try {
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
      const response = await promoteMeetingAction(promotionRequest, { params: { actionId: args.actionId } });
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
      const timezoneResponse = await reviseTripTimeZone(timezoneRequest, { params: { tripId: args.tripId } });
      const timezoneResult = await timezoneResponse.json();
      if (!timezoneResponse.ok) return toolError(rpc.id, typeof timezoneResult.error === 'string' ? timezoneResult.error : 'Trip timezone could not be saved.');
      return toolResult(rpc.id, timezoneResult);
    }
    if (['dokkit_revise_job','dokkit_revise_meeting','dokkit_revise_trip_day','dokkit_revise_travel_activity'].includes(name)) {
      const idKey = name === 'dokkit_revise_job' ? 'jobId' : name === 'dokkit_revise_meeting' ? 'meetingId' : name === 'dokkit_revise_trip_day' ? 'tripDayId' : 'activityId';
      if (!hasOnlyKeys(args, [idKey,'expectedUpdatedAt','changes','confirmed']) || typeof args[idKey] !== 'string' || !/^[0-9a-f-]{36}$/i.test(args[idKey]) || typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) || !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) || args.confirmed !== true) return toolError(rpc.id, 'Entity revision requires its id, expectedUpdatedAt, changes and confirmed:true after a direct user instruction.');
      const changes = args.changes as Record<string, unknown>;
      const allowed = name === 'dokkit_revise_job'
        ? ['name','client','locationText','lat','lng','scheduledDate']
        : name === 'dokkit_revise_meeting'
          ? ['text','kind','status','durationMins','startAt','jobId','locationText','lat','lng','notes','summary']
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
      const response = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(approved.batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: approved.batchId } });
      const result = await response.json();
      const { data: verifiedBatch, error: batchReadError } = await supabaseAdmin.from('integration_proposals')
        .select('id,status,updated_at,proposals,committed_at').eq('id', approved.batchId).eq('user_id', auth.userId).maybeSingle();
      if (batchReadError) throw batchReadError;
      return jsonRpc(rpc.id, { isError: !response.ok, structuredContent: { approved: response.ok, committed: response.ok, batchId: approved.batchId, batch: verifiedBatch, commitResult: result }, content: [{ type: 'text', text: JSON.stringify({ approved: response.ok, committed: response.ok, batch: verifiedBatch, commitResult: result }) }] });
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
      if (!hasOnlyKeys(args, ['limit', 'date', 'timeZone']) ||
          (args.date !== undefined && !validDate(args.date)) ||
          (args.timeZone !== undefined && typeof args.timeZone !== 'string')) return toolError(rpc.id, 'Only limit, a valid local date and an IANA timeZone are accepted.');
      const limit = args.limit === undefined ? 100 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) return toolError(rpc.id, 'limit must be an integer from 1 to 200.');
      const { data: settings, error: settingsError } = await supabaseAdmin.from('user_settings').select('timezone').eq('user_id', auth.userId).maybeSingle();
      if (settingsError) throw settingsError;
      const timeZone = (args.timeZone as string | undefined) || settings?.timezone || 'UTC';
      let day: string;
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        day = (args.date as string | undefined) || localDateForZone(new Date(), timeZone);
      } catch { return toolError(rpc.id, 'timeZone must be a valid IANA time-zone name.'); }
      const { data, error } = await supabaseAdmin.from('tasks').select('id,text,status,surface_date,due_date,intended_time,time_role,estimate_mins,logged_mins,job_id,location_text,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      const tasks = (data ?? []).map((task) => {
        const carried = !!task.surface_date && task.surface_date.slice(0, 10) < day;
        return { ...task, storedIntendedTime: task.intended_time ?? null, intended_time: carried ? null : task.intended_time ?? null, isCarriedForward: carried };
      });
      return toolResult(rpc.id, { date: day, timeZone, timeZoneSource: args.timeZone ? 'request' : settings?.timezone ? 'workspace' : 'UTC_fallback', tasks });
    }
    if (name === 'dokkit_list_jobs') {
      if (!hasOnlyKeys(args, ['limit'])) return toolError(rpc.id, 'Only limit is accepted.');
      const limit = args.limit === undefined ? 50 : args.limit;
      if (!Number.isInteger(limit) || limit < 1 || limit > 100) return toolError(rpc.id, 'limit must be an integer from 1 to 100.');
      const { data, error } = await supabaseAdmin.from('jobs').select('id,name,client,location_text,lat,lng,scheduled_date,created_at,updated_at').eq('user_id', auth.userId).order('created_at', { ascending: false }).limit(limit);
      if (error) throw error;
      return toolResult(rpc.id, { jobs: data ?? [] });
    }
    if (name === 'dokkit_list_meetings') {
      if (!hasOnlyKeys(args, ['startDate', 'endDate', 'timeZone']) || !validDate(args.startDate) || !validDate(args.endDate) || args.endDate < args.startDate || typeof args.timeZone !== 'string') return toolError(rpc.id, 'Provide a valid inclusive date range and IANA timeZone.');
      const nextDay = new Date(args.endDate + 'T00:00:00.000Z'); nextDay.setUTCDate(nextDay.getUTCDate() + 1);
      const start = zonedLocalDateTimeToUtc(args.startDate + 'T00:00', args.timeZone);
      const end = zonedLocalDateTimeToUtc(nextDay.toISOString().slice(0, 10) + 'T00:00', args.timeZone);
      if (!start || !end) return toolError(rpc.id, 'The date range or IANA timeZone could not be resolved.');
      const { data, error } = await supabaseAdmin.from('meetings').select('id,text,kind,status,duration_mins,start_time,source,job_id,location_text,lat,lng,notes,summary,updated_at').eq('user_id', auth.userId).gte('start_time', start).lt('start_time', end).order('start_time', { ascending: true }).limit(200);
      if (error) throw error;
      const ids = (data ?? []).map((meeting) => meeting.id);
      const { data: attendees, error: attendeeError } = ids.length ? await supabaseAdmin.from('meeting_participants').select('meeting_id,name').eq('user_id', auth.userId).in('meeting_id', ids) : { data: [], error: null };
      if (attendeeError) throw attendeeError;
      const meetings = (data ?? []).map((meeting) => {
        const startTimeLocal = meeting.start_time ? localClockForInstant(meeting.start_time, args.timeZone as string) : null;
        const titleMinutes = titleClockMinutes(meeting.text);
        const actualMinutes = startTimeLocal ? Number(startTimeLocal.slice(0, 2)) * 60 + Number(startTimeLocal.slice(3, 5)) : null;
        return { ...meeting, startTimeLocal, timeZone: args.timeZone, titleTimeMismatch: titleMinutes !== null && actualMinutes !== null ? titleMinutes !== actualMinutes : null, participants: (attendees ?? []).filter((person) => person.meeting_id === meeting.id).map((person) => person.name) };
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
    } else if (name === 'dokkit_revise_task') {
      const allowed = ['taskId','requestId','expectedUpdatedAt','changes','confirmed'];
      const requestIdValid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) ||
          typeof args.taskId !== 'string' || !/^[0-9a-f-]{36}$/i.test(args.taskId) ||
          !requestIdValid ||
          typeof args.expectedUpdatedAt !== 'string' || !Number.isFinite(Date.parse(args.expectedUpdatedAt)) ||
          !args.changes || typeof args.changes !== 'object' || Array.isArray(args.changes) ||
          args.confirmed !== true) return toolError(rpc.id, 'Task revision requires taskId, current expectedUpdatedAt, supported changes and confirmed:true.');
      response = await reviseTask(new NextRequest(new URL('/app/api/claude/v1/tasks/' + encodeURIComponent(args.taskId) + '/revise', request.url), {
        method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, expectedUpdatedAt: args.expectedUpdatedAt, changes: args.changes, confirmed: true }),
      }), { params: { taskId: args.taskId } });
    } else if (name === 'dokkit_create_job') {
      const allowed = ['name','client','locationText','lat','lng','scheduledDate','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.name !== 'string' || !args.name.trim() || args.name.length > 200 || args.confirmed !== true || (args.client !== undefined && (typeof args.client !== 'string' || args.client.length > 200)) || (args.locationText !== undefined && (typeof args.locationText !== 'string' || args.locationText.length > 500)) || (args.lat !== undefined && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.scheduledDate !== undefined && !validDate(args.scheduledDate))) return toolError(rpc.id, 'A valid job name and confirmed:true are required; optional fields must be valid.');
      response = await createJob(new NextRequest(new URL('/app/api/jobs', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, name: args.name, client: args.client, locationText: args.locationText, lat: args.lat, lng: args.lng, scheduledDate: args.scheduledDate }) }));
    } else if (name === 'dokkit_create_meeting') {
      const allowed = ['text','kind','status','durationMins','startTime','timeZone','jobId','locationText','lat','lng','notes','participants','requestId','confirmed'];
      const uuid = typeof args.requestId === 'string' && /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/.test(args.requestId);
      if (!hasOnlyKeys(args, allowed) || !uuid || typeof args.text !== 'string' || !args.text.trim() || args.text.length > 500 || args.confirmed !== true || (args.kind !== undefined && !['appointment','meeting','call','inspection','event','booking','other'].includes(args.kind)) || (args.status !== undefined && !['scheduled','tentative','completed','cancelled','no_show'].includes(args.status)) || (args.durationMins !== undefined && (!Number.isInteger(args.durationMins) || args.durationMins < 1 || args.durationMins > 1440)) || (args.startTime !== undefined && args.startTime !== null && typeof args.startTime !== 'string') || (args.timeZone !== undefined && (typeof args.timeZone !== 'string' || args.timeZone.length > 100)) || (args.jobId !== undefined && args.jobId !== null && (typeof args.jobId !== 'string' || !args.jobId.trim())) || (args.locationText !== undefined && args.locationText !== null && typeof args.locationText !== 'string') || (args.lat !== undefined && args.lat !== null && (typeof args.lat !== 'number' || !Number.isFinite(args.lat) || Math.abs(args.lat) > 90)) || (args.lng !== undefined && args.lng !== null && (typeof args.lng !== 'number' || !Number.isFinite(args.lng) || Math.abs(args.lng) > 180)) || (args.notes !== undefined && args.notes !== null && typeof args.notes !== 'string') || (args.participants !== undefined && (!Array.isArray(args.participants) || args.participants.length > 30 || args.participants.some((person: unknown) => typeof person !== 'string' || person.length > 120)))) return toolError(rpc.id, 'Meeting details are invalid or confirmed:true is missing.');
      const normalizedStartTime = args.startTime == null ? args.startTime : zonedLocalDateTimeToUtc(args.startTime, args.timeZone);
      if (args.startTime != null && !normalizedStartTime) return toolError(rpc.id, 'Timed meetings require a valid workspace-local startTime and IANA timeZone.');
      response = await createMeeting(new NextRequest(new URL('/app/api/meetings', request.url), { method: 'POST', headers, body: JSON.stringify({ requestId: args.requestId, text: args.text, kind: args.kind, status: args.status, durationMins: args.durationMins, startTime: normalizedStartTime, jobId: args.jobId, locationText: args.locationText, lat: args.lat, lng: args.lng, notes: args.notes, participants: args.participants }) }));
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
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
      return jsonRpc(rpc.id, { isError: !commitResponse.ok, structuredContent: outcome, content: [{ type: 'text', text: JSON.stringify(outcome) }] });
    } else if (name === 'dokkit_create_tasks') {
      if (!hasOnlyKeys(args, ['rawText', 'timeZone', 'requestId', 'confirmed']) || typeof args.rawText !== 'string' || !args.rawText.trim() || args.rawText.length > 20000 || (args.timeZone !== undefined && typeof args.timeZone !== 'string') || typeof args.requestId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(args.requestId) || args.confirmed !== true) return toolError(rpc.id, 'Creation requires rawText, a stable UUID requestId, optional timeZone, and confirmed:true after a direct user instruction.');
      const stageResponse = await stageProposals(new NextRequest(new URL('/app/api/claude/v1/proposals', request.url), { method: 'POST', headers, body: JSON.stringify({ rawText: args.rawText, timeZone: args.timeZone, requestId: args.requestId }) }));
      const staged = await stageResponse.json();
      if (!stageResponse.ok || typeof staged.proposalId !== 'string') return jsonRpc(rpc.id, { isError: true, structuredContent: staged, content: [{ type: 'text', text: JSON.stringify(staged) }] });
      if (!Array.isArray(staged.proposals) || staged.proposals.length === 0) return toolResult(rpc.id, { ...staged, committed: false, message: staged.message || 'Dokkit needs more information. Nothing was written.' });
      const batchId = staged.proposalId;
      const commitResponse = await commitProposals(new NextRequest(new URL('/app/api/claude/v1/proposals/' + encodeURIComponent(batchId) + '/commit', request.url), { method: 'POST', headers, body: JSON.stringify({ confirmed: true }) }), { params: { proposalId: batchId } });
      const committed = await commitResponse.json();
      const outcome = { batchId, stagedCount: staged.proposals.length, ...committed };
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