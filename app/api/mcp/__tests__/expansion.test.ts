import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  auth: vi.fn(),
  readDay: vi.fn(),
  reviseTask: vi.fn(),
  readJob: vi.fn(),
  listJobs: vi.fn(),
  setJobLifecycle: vi.fn(),
  readTask: vi.fn(),
  appendTaskNote: vi.fn(),
  setTaskStatus: vi.fn(),
  reopenTask: vi.fn(),
  readMeeting: vi.fn(),
  rescheduleMeeting: vi.fn(),
  cancelMeeting: vi.fn(),
  searchTasks: vi.fn(),
  searchMeetings: vi.fn(),
  readWeek: vi.fn(),
  listTrips: vi.fn(),
  readTrip: vi.fn(),
  deleteAgentTask: vi.fn(),
  undoAgentTaskDelete: vi.fn(),
  workspaceTimeZone: vi.fn(),
}));

vi.mock('@/lib/claudeAuth', () => ({ authenticateClaudeRequest: (...a: unknown[]) => m.auth(...a) }));
vi.mock('@/lib/supabaseAdmin', () => ({ supabaseAdmin: { from: vi.fn() } }));
vi.mock('@/app/api/claude/v1/day/route', () => ({ GET: (...a: unknown[]) => m.readDay(...a) }));
vi.mock('@/app/api/claude/v1/tasks/[taskId]/revise/route', () => ({ POST: (...a: unknown[]) => m.reviseTask(...a) }));
vi.mock('@/app/api/claude/v1/proposals/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/claude/v1/proposals/[proposalId]/commit/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/jobs/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/meetings/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/meetings/actions/[actionId]/promote/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/trips/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/travel/transition-preview/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/transitions/job-date-preview/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/transitions/preview-transfer/route', () => ({ POST: vi.fn() }));
vi.mock('@/app/api/trips/[tripId]/timezone/route', () => ({ PATCH: vi.fn() }));
vi.mock('@/app/api/mobility/day-assessment/route', () => ({ GET: vi.fn() }));
vi.mock('@/lib/travel/travelDaySequence', () => ({ assessTravelDayWithMeetings: vi.fn() }));
vi.mock('@/lib/travel/travelRecordOperations', () => ({ createTravelRecord: vi.fn(), listTravelRecords: vi.fn(), reviseTravelRecord: vi.fn() }));
vi.mock('@/lib/travel/travelDisruptionOperations', () => ({ assessTravelDisruptionRecovery: vi.fn(), createTravelDisruption: vi.fn(), listTravelDisruptions: vi.fn(), updateTravelDisruptionStatus: vi.fn() }));
vi.mock('@/lib/operations/mcpExpansion', () => ({
  readJob: (...a: unknown[]) => m.readJob(...a),
  listJobs: (...a: unknown[]) => m.listJobs(...a),
  setJobLifecycle: (...a: unknown[]) => m.setJobLifecycle(...a),
  readTask: (...a: unknown[]) => m.readTask(...a),
  appendTaskNote: (...a: unknown[]) => m.appendTaskNote(...a),
  setTaskStatus: (...a: unknown[]) => m.setTaskStatus(...a),
  reopenTask: (...a: unknown[]) => m.reopenTask(...a),
  readMeeting: (...a: unknown[]) => m.readMeeting(...a),
  rescheduleMeeting: (...a: unknown[]) => m.rescheduleMeeting(...a),
  cancelMeeting: (...a: unknown[]) => m.cancelMeeting(...a),
  searchTasks: (...a: unknown[]) => m.searchTasks(...a),
  searchMeetings: (...a: unknown[]) => m.searchMeetings(...a),
  readWeek: (...a: unknown[]) => m.readWeek(...a),
  listTrips: (...a: unknown[]) => m.listTrips(...a),
  readTrip: (...a: unknown[]) => m.readTrip(...a),
  deleteAgentTask: (...a: unknown[]) => m.deleteAgentTask(...a),
  undoAgentTaskDelete: (...a: unknown[]) => m.undoAgentTaskDelete(...a),
  workspaceTimeZone: (...a: unknown[]) => m.workspaceTimeZone(...a),
}));

import { POST } from '@/app/api/mcp/route';

const bearer = 'Bearer dkt_live_' + 'a'.repeat(44);
const ID = '11111111-1111-4111-8111-111111111111';
const REQ = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-18T10:00:00.000Z';
const FULL_SCOPES = ['today:read','tasks:read','tasks:manage','jobs:read','jobs:manage','meetings:read','meetings:manage','travel:read','travel:manage','inbox:read','inbox:manage'];

function request(body: unknown) {
  return new NextRequest('https://dokkit.space/app/api/mcp', {
    method: 'POST', headers: { authorization: bearer, 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
}
async function call(name: string, args: Record<string, unknown>) {
  const response = await POST(request({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }));
  return response.json();
}

describe('MCP expansion tools', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    m.auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: FULL_SCOPES, authMethod: 'integration_token' });
    m.readJob.mockResolvedValue({ job: { id: ID, status: 'open' }, tasks: [], meetings: [], counts: { openTasks: 0, doneTasks: 0, meetings: 0 } });
    m.listJobs.mockResolvedValue({ jobs: [{ id: ID, status: 'open' }], status: 'open' });
    m.setJobLifecycle.mockResolvedValue({ job: { id: ID, status: 'closed' }, verified: true });
    m.readTask.mockResolvedValue({ task: { id: ID, notes: 'Existing note', subtasks: [] } });
    m.appendTaskNote.mockResolvedValue({ notes: 'Existing note\nNew note', task: { id: ID }, verified: true });
    m.setTaskStatus.mockResolvedValue({ task: { id: ID, status: 'pending' }, verified: true });
    m.reopenTask.mockResolvedValue({ task: { id: ID, status: 'pending' }, verified: true });
    m.readMeeting.mockResolvedValue({ meeting: { id: ID, participants: ['Sam'] } });
    m.rescheduleMeeting.mockResolvedValue({ record: { id: ID }, rescheduled: true, verified: true });
    m.cancelMeeting.mockResolvedValue({ record: { id: ID, status: 'cancelled' }, cancelled: true, verified: true });
    m.searchTasks.mockResolvedValue({ tasks: [], count: 0 });
    m.searchMeetings.mockResolvedValue({ meetings: [], count: 0 });
    m.readWeek.mockResolvedValue({ startDate: '2026-12-14', endDate: '2026-12-20', days: [] });
    m.listTrips.mockResolvedValue({ trips: [] });
    m.readTrip.mockResolvedValue({ trip: { id: ID }, days: [], meetings: [] });
    m.deleteAgentTask.mockResolvedValue({ deleted: true, deletionId: ID, taskId: ID, auditRecorded: true, undoAvailable: true });
    m.undoAgentTaskDelete.mockResolvedValue({ restored: true, deletionId: ID, taskId: ID, task: { id: ID } });
    m.workspaceTimeZone.mockResolvedValue({ timeZone: 'Pacific/Auckland', source: 'workspace' });
    m.readDay.mockResolvedValue(new Response(JSON.stringify({
      day: '2026-12-18', timeZone: 'Pacific/Auckland', capacity: { freeMins: 120 },
      commitments: [{ id: 'm1', type: 'meeting', title: 'Call Sam', startAt: '2026-12-17T21:00:00.000Z' }],
      openWork: [{ id: 't1', title: 'Quote', status: 'open', remainingEstimateMins: 30 }],
      operationalAssessment: { conflicts: [{ summary: 'Overlap at 09:00' }] }, operationalReasoning: { consensus: { warnings: [] } },
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    m.reviseTask.mockResolvedValue(new Response(JSON.stringify({ updated: true, taskId: ID }), { status: 200, headers: { 'content-type': 'application/json' } }));
  });

  it('keeps tasks:delete off the default scope list and tool list', async () => {
    const response = await POST(request({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    const body = await response.json();
    const names = body.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).not.toContain('dokkit_delete_agent_task');
    expect(names).not.toContain('dokkit_undo_agent_task_delete');
    expect(names).toContain('dokkit_read_week');
  });

  it('lists delete and undo only with explicit tasks:delete scope', async () => {
    m.auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: [...FULL_SCOPES, 'tasks:delete'], authMethod: 'integration_token' });
    const response = await POST(request({ jsonrpc: '2.0', id: 1, method: 'tools/list' }));
    const body = await response.json();
    const names = body.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).toContain('dokkit_delete_agent_task');
    expect(names).toContain('dokkit_undo_agent_task_delete');
  });

  it('reads one job and closes or reopens it with confirmation', async () => {
    expect((await call('dokkit_read_job', { jobId: ID })).result.isError).toBe(false);
    expect(m.readJob).toHaveBeenCalledWith('user-1', { jobId: ID });
    const closed = await call('dokkit_close_job', { jobId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirmed: true });
    expect(closed.result.isError).toBe(false);
    expect(m.setJobLifecycle).toHaveBeenCalledWith('user-1', { jobId: ID, expectedUpdatedAt: NOW, action: 'close' });
    const reopened = await call('dokkit_reopen_job', { jobId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirmed: true });
    expect(reopened.result.isError).toBe(false);
    expect(m.setJobLifecycle).toHaveBeenLastCalledWith('user-1', { jobId: ID, expectedUpdatedAt: NOW, action: 'reopen' });
  });

  it('lists jobs by status and refuses bad status', async () => {
    const result = await call('dokkit_list_jobs', { status: 'closed', limit: 10 });
    expect(result.result.isError).toBe(false);
    expect(m.listJobs).toHaveBeenCalledWith('user-1', { limit: 10, status: 'closed' });
    const bad = await call('dokkit_list_jobs', { status: 'deleted' });
    expect(bad.result.isError).toBe(true);
    expect(m.listJobs).toHaveBeenCalledTimes(1);
  });

  it('refuses job close without confirmation and makes no write', async () => {
    const body = await call('dokkit_close_job', { jobId: ID, requestId: REQ, expectedUpdatedAt: NOW });
    expect(body.result.isError).toBe(true);
    expect(m.setJobLifecycle).not.toHaveBeenCalled();
  });

  it('reads a task and dispatches reschedule through the shared revision route', async () => {
    expect((await call('dokkit_read_task', { taskId: ID })).result.isError).toBe(false);
    const body = await call('dokkit_reschedule_task', {
      taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, surfaceDate: '2026-12-20', intendedTime: '09:00', impactReviewed: true, confirmed: true,
    });
    expect(body.result.isError).toBe(false);
    expect(m.reviseTask).toHaveBeenCalledOnce();
    expect(await m.reviseTask.mock.calls[0][0].json()).toMatchObject({ requestId: REQ, changes: { surfaceDate: '2026-12-20', intendedTime: '09:00' } });
  });

  it('refuses a fixed-time task reschedule without preview review', async () => {
    const body = await call('dokkit_reschedule_task', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, intendedTime: '09:00', confirmed: true });
    expect(body.result.isError).toBe(true);
    expect(m.reviseTask).not.toHaveBeenCalled();
  });

  it('sets task status, reopens and keeps reopen idempotent at the route', async () => {
    const done = await call('dokkit_set_task_status', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, status: 'done', confirmed: true });
    expect(done.result.isError).toBe(false);
    expect(m.setTaskStatus).toHaveBeenCalledWith('user-1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, status: 'done' });
    const reopened = await call('dokkit_reopen_task', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirmed: true });
    expect(reopened.result.isError).toBe(false);
    expect(m.reopenTask).toHaveBeenCalledWith('user-1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW });
    const bad = await call('dokkit_set_task_status', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, status: 'cancelled', confirmed: true });
    expect(bad.result.isError).toBe(true);
    expect(m.setTaskStatus).toHaveBeenCalledTimes(1);
  });

  it('appends a task note only with a note and confirmation', async () => {
    const ok = await call('dokkit_append_task_note', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, note: 'New note', confirmed: true });
    expect(ok.result.isError).toBe(false);
    expect(m.appendTaskNote).toHaveBeenCalledWith('user-1', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, note: 'New note' });
    const refused = await call('dokkit_append_task_note', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, note: '   ', confirmed: true });
    expect(refused.result.isError).toBe(true);
    expect(m.appendTaskNote).toHaveBeenCalledTimes(1);
  });

  it('reads, reschedules and cancels one meeting', async () => {
    expect((await call('dokkit_read_meeting', { meetingId: ID })).result.isError).toBe(false);
    const rescheduled = await call('dokkit_reschedule_meeting', {
      meetingId: ID, requestId: REQ, expectedUpdatedAt: NOW, startTime: '2026-12-20T09:00', timeZone: 'Pacific/Auckland', impactReviewed: true, confirmed: true,
    });
    expect(rescheduled.result.isError).toBe(false);
    expect(m.rescheduleMeeting).toHaveBeenCalledWith('user-1', expect.objectContaining({ meetingId: ID, startTime: '2026-12-20T09:00', timeZone: 'Pacific/Auckland' }));
    const cancelled = await call('dokkit_cancel_meeting', { meetingId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirmed: true });
    expect(cancelled.result.isError).toBe(false);
    expect(m.cancelMeeting).toHaveBeenCalledWith('user-1', { meetingId: ID, expectedUpdatedAt: NOW, requestId: REQ });
  });

  it('refuses undated meeting reschedule and missing preview review', async () => {
    const undated = await call('dokkit_reschedule_meeting', { meetingId: ID, expectedUpdatedAt: NOW, confirmed: true });
    expect(undated.result.isError).toBe(true);
    const noPreview = await call('dokkit_reschedule_meeting', { meetingId: ID, expectedUpdatedAt: NOW, startTime: '2026-12-20T09:00', timeZone: 'Pacific/Auckland', confirmed: true });
    expect(noPreview.result.isError).toBe(true);
    expect(m.rescheduleMeeting).not.toHaveBeenCalled();
  });

  it('searches tasks and meetings with scoped filters', async () => {
    const tasks = await call('dokkit_search_tasks', { query: 'quote', status: 'open', fromDate: '2026-12-14', toDate: '2026-12-20' });
    expect(tasks.result.isError).toBe(false);
    expect(m.searchTasks).toHaveBeenCalledWith('user-1', expect.objectContaining({ query: 'quote', status: 'open' }));
    const meetings = await call('dokkit_search_meetings', { query: 'Sam', kind: 'call', limit: 10 });
    expect(meetings.result.isError).toBe(false);
    expect(m.searchMeetings).toHaveBeenCalledWith('user-1', expect.objectContaining({ query: 'Sam', kind: 'call', limit: 10 }));
    const bad = await call('dokkit_search_tasks', { query: 'quote', fromDate: '2026-12-20', toDate: '2026-12-14' });
    expect(bad.result.isError).toBe(true);
    expect(m.searchTasks).toHaveBeenCalledTimes(1);
  });

  it('reads a week with token scopes and a compact day with the workspace time zone', async () => {
    m.auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: ['today:read','tasks:read'], authMethod: 'integration_token' });
    const week = await call('dokkit_read_week', { startDate: '2026-12-14' });
    expect(week.result.isError).toBe(false);
    expect(m.readWeek).toHaveBeenCalledWith('user-1', { startDate: '2026-12-14', timeZone: undefined, scopes: ['today:read','tasks:read'] });
    const compact = await call('dokkit_read_day_compact', { date: '2026-12-18' });
    expect(compact.result.isError).toBe(false);
    expect(compact.result.structuredContent.capacity).toEqual({ freeMins: 120 });
    expect(compact.result.structuredContent.warnings).toContain('Overlap at 09:00');
    expect(compact.result.structuredContent.openWork[0].title).toBe('Quote');
    expect(m.workspaceTimeZone).toHaveBeenCalledWith('user-1', undefined);
  });

  it('lists trips and reads one trip through travel:read', async () => {
    expect((await call('dokkit_list_trips', { limit: 20 })).result.isError).toBe(false);
    expect(m.listTrips).toHaveBeenCalledWith('user-1', { limit: 20 });
    expect((await call('dokkit_read_trip', { tripId: ID })).result.isError).toBe(false);
    expect(m.readTrip).toHaveBeenCalledWith('user-1', { tripId: ID });
    const bad = await call('dokkit_read_trip', { tripId: 'nope' });
    expect(bad.result.isError).toBe(true);
    expect(m.readTrip).toHaveBeenCalledTimes(1);
  });

  it('refuses delete unless the explicit tasks:delete scope and tasks:manage are both present', async () => {
    m.auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: FULL_SCOPES, authMethod: 'integration_token' });
    const noScope = await call('dokkit_delete_agent_task', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirm: true, confirmed: true });
    expect(noScope.result.isError).toBe(true);
    expect(m.deleteAgentTask).not.toHaveBeenCalled();

    m.auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: ['tasks:delete'], authMethod: 'integration_token' });
    const noManage = await call('dokkit_delete_agent_task', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirm: true, confirmed: true });
    expect(noManage.result.isError).toBe(true);
    expect(noManage.result.content[0].text).toContain('tasks:manage');
    expect(m.deleteAgentTask).not.toHaveBeenCalled();
  });

  it('requires both confirm flags and confirmation for agent-task delete and undo', async () => {
    m.auth.mockResolvedValue({ ok: true, userId: 'user-1', tokenId: 'token-1', scopes: [...FULL_SCOPES, 'tasks:delete'], authMethod: 'integration_token' });
    const noConfirm = await call('dokkit_delete_agent_task', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, confirmed: true });
    expect(noConfirm.result.isError).toBe(true);
    expect(m.deleteAgentTask).not.toHaveBeenCalled();

    const ok = await call('dokkit_delete_agent_task', { taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, reason: 'Duplicate', confirm: true, confirmed: true });
    expect(ok.result.isError).toBe(false);
    expect(m.deleteAgentTask).toHaveBeenCalledWith('user-1', expect.objectContaining({ taskId: ID, requestId: REQ, expectedUpdatedAt: NOW, reason: 'Duplicate', tokenId: 'token-1', authMethod: 'integration_token' }));

    const undoBad = await call('dokkit_undo_agent_task_delete', { deletionId: ID, requestId: REQ, confirmed: true });
    expect(undoBad.result.isError).toBe(true);
    expect(m.undoAgentTaskDelete).not.toHaveBeenCalled();
    const undo = await call('dokkit_undo_agent_task_delete', { deletionId: ID, requestId: REQ, confirm: true, confirmed: true });
    expect(undo.result.isError).toBe(false);
    expect(m.undoAgentTaskDelete).toHaveBeenCalledWith('user-1', expect.objectContaining({ deletionId: ID, requestId: REQ }));
  });

  it('does not expose the old generic delete tool name', async () => {
    const response = await POST(request({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'dokkit_delete_task', arguments: { taskId: ID } } }));
    const body = await response.json();
    expect(body.error.code).toBe(-32602);
    expect(m.deleteAgentTask).not.toHaveBeenCalled();
  });
});
