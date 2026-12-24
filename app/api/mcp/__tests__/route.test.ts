import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const {auth,readDay,stage,commit,createJob,createMeeting,createTrip,reviseTask,reviseTripTimezone,dbFrom,approveInbox,loadWaitingOn}=vi.hoisted(()=>({auth:vi.fn(),readDay:vi.fn(),stage:vi.fn(),commit:vi.fn(),createJob:vi.fn(),createMeeting:vi.fn(),createTrip:vi.fn(),reviseTask:vi.fn(),reviseTripTimezone:vi.fn(),dbFrom:vi.fn(),approveInbox:vi.fn(),loadWaitingOn:vi.fn()}));
vi.mock('@/lib/operations/operationalService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/operations/operationalService')>();
  return { ...actual, approveInboxProposals: (...args: unknown[]) => approveInbox(...args) };
});
vi.mock('@/lib/supabaseAdmin',()=>({supabaseAdmin:{from:(...args:unknown[])=>dbFrom(...args)}}));
vi.mock('@/lib/claudeAuth',()=>({authenticateClaudeRequest:(...args:unknown[])=>auth(...args)}));
vi.mock('@/app/api/claude/v1/day/route',()=>({GET:(...args:unknown[])=>readDay(...args)}));
vi.mock('@/app/api/claude/v1/proposals/route',()=>({POST:(...args:unknown[])=>stage(...args)}));
vi.mock('@/app/api/claude/v1/proposals/[proposalId]/commit/route',()=>({POST:(...args:unknown[])=>commit(...args)}));
vi.mock('@/app/api/jobs/route',()=>({POST:(...args:unknown[])=>createJob(...args)}));
vi.mock('@/app/api/meetings/route',()=>({POST:(...args:unknown[])=>createMeeting(...args)}));
vi.mock('@/app/api/trips/route',()=>({POST:(...args:unknown[])=>createTrip(...args)}));
vi.mock('@/app/api/trips/[tripId]/timezone/route',()=>({PATCH:(...args:unknown[])=>reviseTripTimezone(...args)}));
vi.mock('@/app/api/claude/v1/tasks/[taskId]/revise/route',()=>({POST:(...args:unknown[])=>reviseTask(...args)}));
vi.mock('@/lib/intelligence/waitingOnServer',()=>({loadWaitingOn:(...args:unknown[])=>loadWaitingOn(...args),localDateInZone:()=> '2026-12-19'}));

import { POST } from '@/app/api/mcp/route';

const bearer='Bearer dkt_live_'+'a'.repeat(44);
function request(body:unknown) {
 return new NextRequest('https://dokkit.space/app/api/mcp',{method:'POST',headers:{authorization:bearer,'content-type':'application/json'},body:JSON.stringify(body)});
}
describe('remote MCP transport',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read','tasks:read','tasks:manage','jobs:read','jobs:manage','meetings:read','meetings:manage','travel:read','travel:manage','inbox:read','inbox:manage']});
  readDay.mockResolvedValue(new Response(JSON.stringify({day:'ok'}),{headers:{'content-type':'application/json'}}));
  stage.mockResolvedValue(new Response(JSON.stringify({proposalId:'batch-claude-1',proposals:[{proposalId:'task-1',title:'Call Ben'}],message:'Staged'}),{status:201,headers:{'content-type':'application/json'}}));
  commit.mockResolvedValue(new Response(JSON.stringify({status:'committed',committed:1,results:[{proposalId:'task-1',status:'created',taskId:'task-db-1'}]}),{status:200,headers:{'content-type':'application/json'}}));
  createJob.mockResolvedValue(new Response(JSON.stringify({job:{id:'job-1',name:'Riverside'}}),{status:201,headers:{'content-type':'application/json'}}));
  createMeeting.mockResolvedValue(new Response(JSON.stringify({id:'meeting-1'}),{status:200,headers:{'content-type':'application/json'}}));
  createTrip.mockResolvedValue(new Response(JSON.stringify({trip:{tripId:'trip-1',daysCreated:3,alreadyExisted:false}}),{status:201,headers:{'content-type':'application/json'}}));
  reviseTask.mockResolvedValue(new Response(JSON.stringify({updated:true,taskId:'task-1',updatedAt:'2026-12-02T10:30:00.000Z'}),{status:200,headers:{'content-type':'application/json'}}));
  dbFrom.mockImplementation((table:string)=>{
   const query:any={select:vi.fn(()=>query),eq:vi.fn(()=>query),gt:vi.fn(()=>query),order:vi.fn(()=>query),limit:vi.fn(()=>Promise.resolve({data:[{id:'batch-1',source:'email',raw_text:'Subject: Quote',proposals:[],status:'needs_review'}],count:1,error:null})),in:vi.fn(()=>table==='inbound_messages'?Promise.resolve({data:[{id:'mail-1',proposal_batch_id:'batch-1',subject:'Quote',from_address:'builder@example.com',status:'staged'}],error:null}):query)};
   return query;
  });
 });
 it('lists only tools covered by the credential scopes',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read']});
  const response=await POST(request({jsonrpc:'2.0',id:1,method:'tools/list'}));
  const body=await response.json();
  expect(body.result.tools.map((tool:{name:string})=>tool.name)).toEqual(['dokkit_read_day','dokkit_assess_daily_mobility','dokkit_assess_day_transitions','dokkit_preview_day_change','dokkit_preview_day_transfer','dokkit_read_week','dokkit_read_day_compact','dokkit_what_next','dokkit_waiting_on']);
 });
 it('exposes Trip-local change previews only with travel:read scope',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['travel:read']});
  const response=await POST(request({jsonrpc:'2.0',id:2,method:'tools/list'}));
  const body=await response.json();
  expect(body.result.tools.map((tool:{name:string})=>tool.name)).toContain('dokkit_preview_travel_change');
  expect(body.result.tools.map((tool:{name:string})=>tool.name)).toContain('dokkit_assess_travel_recovery');
 });
 it('exposes date-only Job previews only with jobs:read scope',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['jobs:read']});
  const response=await POST(request({jsonrpc:'2.0',id:3,method:'tools/list'}));
  const body=await response.json();
  expect(body.result.tools.map((tool:{name:string})=>tool.name)).toContain('dokkit_preview_job_date_change');
 });
 it('previews a proposed day change read-only with the today:read scope',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read']});
  readDay.mockResolvedValue(new Response(JSON.stringify({
   day:'2026-12-06',timeZone:'Pacific/Auckland',openWork:[],commitments:[],jobs:[],travel:null,
  }),{headers:{'content-type':'application/json'}}));
  const response=await POST(request({jsonrpc:'2.0',id:4,method:'tools/call',params:{
   name:'dokkit_preview_day_change',
   arguments:{date:'2026-12-06',timeZone:'Pacific/Auckland',change:{
    operation:'create',proposalId:'proposal-1',kind:'meeting',title:'Supplier call',startMinute:600,durationMins:30,
   }},
  }}));
  const body=await response.json();
  expect(body.result.isError).not.toBe(true);
  expect(body.result.structuredContent).toMatchObject({authority:'preview_only',persistedRecordsChanged:false});
  expect(readDay).toHaveBeenCalledTimes(1);
  expect(stage).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
 });
 it('returns the shared what-next line through the read-only tool',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read']});
  const whatNext={hasSuggestion:true,taskId:'task-1',title:'Quote Henderson',message:'Next: Quote Henderson — Due today.',whyLine:'Due today',windowLabel:'09:00–09:30',tier:'due',jobName:null,confident:true,uncertain:false};
  const timing=[{kind:'email',label:'Reply email',normalDays:4,source:'learned',sampleCount:3,rangeMinDays:2,rangeMaxDays:5,wideVariation:false}];
  const waitingOn={line:'Nothing is waiting on anyone.',items:[],closed:[{id:'wait-1',line:'Quote — closed by a reply email today. Next on this job: Send invoice.',unblocked:'Next on this job: Send invoice.'}],empty:true,today:'2026-12-16',timing};
  readDay.mockResolvedValueOnce(new Response(JSON.stringify({day:'2026-12-16',timeZone:'Pacific/Auckland',whatNext,waitingOn}),{headers:{'content-type':'application/json'}}));
  const response=await POST(request({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'dokkit_what_next',arguments:{date:'2026-12-16',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).not.toBe(true);
  expect(body.result.structuredContent).toMatchObject({day:'2026-12-16',timeZone:'Pacific/Auckland',whatNext,waitingOn});
  expect(readDay).toHaveBeenCalledTimes(1);
  expect(stage).not.toHaveBeenCalled();
 });
 it('returns the shared waiting-on answer through the read-only tool',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read']});
  const timing=[{kind:'email',label:'Reply email',normalDays:4,source:'learned',sampleCount:3,rangeMinDays:2,rangeMaxDays:5,wideVariation:false}];
  const waitingOn={line:'Nothing is waiting on anyone.',items:[],empty:true,today:'2026-12-19',timing};
  loadWaitingOn.mockResolvedValueOnce(waitingOn);
  const response=await POST(request({jsonrpc:'2.0',id:6,method:'tools/call',params:{name:'dokkit_waiting_on',arguments:{date:'2026-12-19',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).not.toBe(true);
  expect(body.result.structuredContent).toMatchObject({date:'2026-12-19',timeZone:'Pacific/Auckland',waitingOn});
  expect(loadWaitingOn).toHaveBeenCalledWith('user-1',{today:'2026-12-19',timeZone:'Pacific/Auckland'});
  expect(stage).not.toHaveBeenCalled();
 });
 it('rejects calls outside the credential scopes before dispatch',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read']});
  const response=await POST(request({jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'dokkit_create_tasks',arguments:{rawText:'Call Ben tomorrow at 9',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0].text).toContain('tasks:manage');
  expect(stage).not.toHaveBeenCalled();
 });
 it('lists only the bounded operational tools granted to a fully scoped credential',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:3,method:'tools/list'}));
  const body=await response.json();
  expect(body.result.tools.map((tool:{name:string})=>tool.name)).toEqual([
   'dokkit_read_day','dokkit_assess_daily_mobility','dokkit_assess_day_transitions','dokkit_preview_day_change','dokkit_preview_travel_change','dokkit_preview_job_date_change','dokkit_preview_day_transfer','dokkit_revise_job','dokkit_list_jobs','dokkit_read_job','dokkit_close_job','dokkit_reopen_job','dokkit_create_job','dokkit_promote_meeting_action','dokkit_create_meeting','dokkit_list_tasks','dokkit_read_working_context','dokkit_revise_task','dokkit_create_tasks','dokkit_create_structured_tasks','dokkit_list_subtasks','dokkit_create_subtask','dokkit_revise_subtask','dokkit_start_task','dokkit_stop_task','dokkit_complete_task','dokkit_list_inbox','dokkit_revise_inbox_proposal','dokkit_dismiss_inbox_proposals','dokkit_approve_inbox_proposals','dokkit_revise_meeting','dokkit_list_meetings','dokkit_set_trip_timezone','dokkit_revise_trip_day','dokkit_revise_travel_activity','dokkit_list_travel','dokkit_list_travel_records','dokkit_create_travel_record','dokkit_revise_travel_record','dokkit_assess_travel_recovery','dokkit_list_travel_disruptions','dokkit_report_travel_disruption','dokkit_update_travel_disruption','dokkit_assess_travel_day','dokkit_create_trip','dokkit_read_task','dokkit_reschedule_task','dokkit_set_task_status','dokkit_reopen_task','dokkit_append_task_note','dokkit_set_task_dependency','dokkit_record_constraint','dokkit_create_wait','dokkit_resolve_wait','dokkit_read_meeting','dokkit_reschedule_meeting','dokkit_cancel_meeting','dokkit_search_tasks','dokkit_search_meetings','dokkit_read_week','dokkit_read_day_compact','dokkit_what_next','dokkit_waiting_on','dokkit_suggest_reschedule','dokkit_list_trips','dokkit_read_trip','dokkit_push_task_to_team',
  ]);
  const byName=new Map(body.result.tools.map((tool:{name:string;inputSchema:{required?:string[]}})=>[tool.name,tool]));
  for (const name of ['dokkit_start_task','dokkit_stop_task','dokkit_complete_task']) {
   expect(byName.get(name)?.inputSchema.required).toContain('expectedUpdatedAt');
  }
  expect(byName.get('dokkit_create_meeting')?.inputSchema.properties).toHaveProperty('kind');
  expect(byName.get('dokkit_revise_meeting')?.inputSchema.properties).toHaveProperty('changes');
  expect(byName.get('dokkit_revise_inbox_proposal')?.inputSchema.required).toContain('confirmed');
  expect(byName.get('dokkit_dismiss_inbox_proposals')?.inputSchema.required).toContain('confirmed');
  expect(body.result.tools.every((tool:{name:string})=>!/(account|profile|preference|security|billing|entitlement|connection)/i.test(tool.name))).toBe(true);
 });

 it('exposes the shared workspace-day transition assessment through today:read',async()=>{
  readDay.mockResolvedValueOnce(new Response(JSON.stringify({
   day:'2026-12-05',
   timeZone:'Pacific/Auckland',
   openWork:[{
    id:'task-1',title:'Prepare quote',status:'open',intendedTime:'09:00',timeRole:'act',
    surfaceDate:'2026-12-05',isCarriedForward:false,placementState:'timed',
    remainingEstimateMins:30,durationKnown:true,
    job:{id:'job-1',name:'Riverside',location:'12 River Road'},place:null,
   }],
   commitments:[{
    id:'meeting-1',type:'meeting',title:'Site inspection',
    startAt:'2026-12-04T21:00:00.000Z',endAt:'2026-12-04T21:45:00.000Z',
    allDay:false,jobId:'job-1',place:null,
   }],
   jobs:[{id:'job-1',name:'Riverside',location:'12 River Road',scheduledDate:'2026-12-05'}],
   travel:{
    present:true,
    trip:{id:'trip-1',name:'North Island',timeZone:'Pacific/Auckland',localDate:'2026-12-05'},
    day:{id:'trip-day-1',date:'2026-12-05',baseDriveMins:0},
    stops:[
     {id:'stop-1',title:'Collect materials',status:'pending',estimateMins:15,timeType:'fixed',fixedTime:'11:00',driveMinsToNext:20,orderIndex:0,location:'Depot'},
     {id:'stop-2',title:'Riverside site',status:'pending',estimateMins:30,timeType:'fixed',fixedTime:'12:00',driveMinsToNext:null,orderIndex:1,location:'12 River Road'},
    ],
    impact:{blockedMins:45},
   },
  }),{headers:{'content-type':'application/json'}}));
  const response=await POST(request({jsonrpc:'2.0',id:40,method:'tools/call',params:{name:'dokkit_assess_day_transitions',arguments:{date:'2026-12-05',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.transitions).toHaveLength(4);
  expect(body.result.structuredContent.sequence.map((item:{id:string})=>item.id)).toEqual(['task-1','meeting-1','stop-1','stop-2']);
  expect(body.result.structuredContent.sequence[1].jobContext).toMatchObject({id:'job-1',name:'Riverside'});
  expect(body.result.structuredContent.dateOnlyJobs).toEqual([{id:'job-1',name:'Riverside',location:'12 River Road',scheduledDate:'2026-12-05'}]);
  expect(body.result.structuredContent.transitions[3].evidence).toMatchObject({status:'known',source:'saved_itinerary',durationMins:20});
  expect(body.result.structuredContent.travelContext.stops).toHaveLength(2);
  expect(body.result.structuredContent.persistedRecordsChanged).toBe(false);
  expect(readDay).toHaveBeenCalledOnce();
 });
 it('exposes a confirmed trip-local timezone revision through the travel:manage scope',async()=>{
  reviseTripTimezone.mockResolvedValue(new Response(JSON.stringify({trip:{id:'trip-1',time_zone:'Europe/London',updated_at:'2026-12-05T02:00:00.000Z'},verified:true}),{status:200,headers:{'content-type':'application/json'}}));
  const response=await POST(request({jsonrpc:'2.0',id:30,method:'tools/call',params:{name:'dokkit_set_trip_timezone',arguments:{tripId:'11111111-1111-4111-8111-111111111111',expectedUpdatedAt:'2026-12-05T01:00:00.000Z',timeZone:'Europe/London',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.trip.time_zone).toBe('Europe/London');
  expect(reviseTripTimezone).toHaveBeenCalledTimes(1);
 });
 it('uses the saved Trip timezone rather than a caller-supplied workspace timezone',async()=>{
  const day={id:'day-1',trip_id:'trip-1',date:'2026-12-05',day_start:'08:00',day_end:'18:00',drive_from_base_mins:15,base_lat:-36.8,base_lng:174.7,updated_at:'2026-12-01T00:00:00.000Z'};
  const stop={id:'stop-1',text:'Harbour site',activity_type:'stop',estimate_mins:30,status:'pending',order_index:0,drive_mins_to_next:20,time_type:'fixed',fixed_time:'12:00',stop_kind:'work',presence:'duration'};
  const meeting={id:'meeting-1',text:'Supplier review',start_time:'2026-12-05T09:30:00.000Z',duration_mins:45,status:'scheduled'};
  dbFrom.mockImplementation((table:string)=>{
   const query:any={
    select:vi.fn(()=>query),eq:vi.fn(()=>query),neq:vi.fn(()=>query),gte:vi.fn(()=>query),lt:vi.fn(()=>query),in:vi.fn(()=>query),
    maybeSingle:vi.fn(()=>Promise.resolve({data:table==='trip_days'?day:table==='trips'?{id:'trip-1',time_zone:'Europe/London'}:null,error:null})),
    order:vi.fn(()=>Promise.resolve({data:table==='activities'?[stop]:table==='meetings'?[meeting]:[],error:null})),
    limit:vi.fn(()=>Promise.resolve({data:[],error:null})),
   };
   return query;
  });
  const response=await POST(request({jsonrpc:'2.0',id:31,method:'tools/call',params:{name:'dokkit_assess_travel_day',arguments:{tripDayId:'11111111-1111-4111-8111-111111111111',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.sequence.map((item:{kind:string;id:string})=>[item.kind,item.id])).toEqual([
   ['meeting','meeting-1'],['stop','stop-1'],
  ]);
  expect(body.result.structuredContent.sequence[0]).toMatchObject({
   title:'Supplier review',startTimeLocal:'09:30',status:'unverifiable',latestDepartureMins:null,
  });
  expect(body.result.structuredContent.persistedRecordsChanged).toBe(false);
  expect(body.result.structuredContent.transitions).toHaveLength(2);
  expect(body.result.structuredContent.transitions[0]).toMatchObject({
   id:'day-base->meeting-1', status:'unverifiable',
   evidence:{status:'unknown',source:'unknown',durationMins:null},
  });
 });

 it('requires explicit confirmation for task lifecycle operations',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:19,method:'tools/call',params:{name:'dokkit_start_task',arguments:{taskId:'11111111-1111-4111-8111-111111111111',requestId:'22222222-2222-4222-8222-222222222222',expectedUpdatedAt:'2026-12-05T00:00:00.000Z'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0].text).toContain('confirmed:true');
  expect(dbFrom).not.toHaveBeenCalled();
 });
 it("requires the caller task version token before lifecycle dispatch",async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:21,method:'tools/call',params:{name:'dokkit_start_task',arguments:{taskId:'11111111-1111-4111-8111-111111111111',requestId:'22222222-2222-4222-8222-222222222222',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0].text).toContain('expectedUpdatedAt');
  expect(dbFrom).not.toHaveBeenCalled();
 });
 it('requires explicit confirmation for Incoming revision and dismissal',async()=>{
  const revision=await POST(request({jsonrpc:'2.0',id:22,method:'tools/call',params:{name:'dokkit_revise_inbox_proposal',arguments:{batchId:'11111111-1111-4111-8111-111111111111',proposalId:'p-1',expectedUpdatedAt:'2026-12-05T00:00:00.000Z',changes:{summary:'Revised'}}}}));
  const dismissal=await POST(request({jsonrpc:'2.0',id:23,method:'tools/call',params:{name:'dokkit_dismiss_inbox_proposals',arguments:{batchId:'11111111-1111-4111-8111-111111111111',expectedUpdatedAt:'2026-12-05T00:00:00.000Z',proposalIds:['p-1']}}}));
  expect((await revision.json()).result.isError).toBe(true);
  expect((await dismissal.json()).result.isError).toBe(true);
  expect(dbFrom).not.toHaveBeenCalled();
 });
 it('requires explicit confirmation and a fresh version token for entity revisions',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:20,method:'tools/call',params:{name:'dokkit_revise_job',arguments:{jobId:'11111111-1111-4111-8111-111111111111',expectedUpdatedAt:'2026-12-04T08:00:00.000Z',changes:{name:'Revised job'}}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0].text).toContain('confirmed:true');
  expect(dbFrom).not.toHaveBeenCalled();
 });
 it('does not expose job reads to a credential without jobs:read',async()=>{
  auth.mockImplementation(async (_request:unknown, scope:string)=>scope==='today:read'?{ok:false,status:403,error:'missing'}:scope==='jobs:read'?{ok:false,status:403,error:'missing'}:{ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read']});
  const response=await POST(request({jsonrpc:'2.0',id:8,method:'tools/call',params:{name:'dokkit_list_jobs',arguments:{}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
 });
 it('returns the exact active Inbox count and linked email metadata without mutation',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:11,method:'tools/call',params:{name:'dokkit_list_inbox',arguments:{}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.inboxCount).toBe(1);
  expect(body.result.structuredContent.batches[0].source).toBe('email');
  expect(body.result.structuredContent.emailMessages[0].subject).toBe('Quote');
  expect(dbFrom).toHaveBeenCalledWith('integration_proposals');
  expect(dbFrom).toHaveBeenCalledWith('inbound_messages');
 });
 it('suppresses stale carried-task times in the task-list projection',async()=>{
  const settings:any={select:vi.fn(()=>settings),eq:vi.fn(()=>settings),maybeSingle:vi.fn().mockResolvedValue({data:{timezone:'Pacific/Auckland'},error:null})};
  const tasks:any={select:vi.fn(()=>tasks),eq:vi.fn(()=>tasks),order:vi.fn(()=>tasks),limit:vi.fn().mockResolvedValue({data:[{id:'task-1',text:'Chase quote',status:'pending',surface_date:'2026-12-02',intended_time:'15:00',updated_at:'2026-12-02T00:00:00.000Z'}],error:null})};
  dbFrom.mockImplementation((table:string)=>table==='user_settings'?settings:tasks);
  const response=await POST(request({jsonrpc:'2.0',id:23,method:'tools/call',params:{name:'dokkit_list_tasks',arguments:{date:'2026-12-03',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.structuredContent.tasks[0]).toMatchObject({intended_time:null,storedIntendedTime:'15:00',isCarriedForward:true});
 });

 it('returns measured work history and descriptive estimate patterns without treating missing actuals as zero',async()=>{
  const rows=[
   {id:'task-1',text:'Install flashing',estimate_mins:30,actual_mins:40,logged_mins:40,task_type_id:'type-1',job_id:'job-1',created_at:'2026-11-01T00:00:00Z',completed_at:'2026-11-02T00:00:00Z'},
   {id:'task-2',text:'Call supplier',estimate_mins:20,actual_mins:null,logged_mins:20,task_type_id:'type-1',job_id:'job-1',created_at:'2026-11-03T00:00:00Z',completed_at:'2026-11-04T00:00:00Z'},
   {id:'task-3',text:'Review quote',estimate_mins:15,actual_mins:null,logged_mins:0,task_type_id:null,job_id:null,created_at:'2026-11-05T00:00:00Z',completed_at:'2026-11-06T00:00:00Z'},
  ];
  const tasks:any={select:vi.fn(()=>tasks),eq:vi.fn(()=>tasks),not:vi.fn(()=>tasks),gte:vi.fn(()=>tasks),order:vi.fn(()=>tasks),limit:vi.fn().mockResolvedValue({data:rows,error:null})};
  const jobs:any={select:vi.fn(()=>jobs),eq:vi.fn(()=>jobs),in:vi.fn().mockResolvedValue({data:[{id:'job-1',name:'Riverside',client:'Resi Build'}],error:null})};
  const types:any={select:vi.fn(()=>types),eq:vi.fn(()=>types),in:vi.fn().mockResolvedValue({data:[{id:'type-1',name:'Site work'}],error:null})};
  dbFrom.mockImplementation((table:string)=>table==='tasks'?tasks:table==='jobs'?jobs:types);
  const response=await POST(request({jsonrpc:'2.0',id:25,method:'tools/call',params:{name:'dokkit_read_working_context',arguments:{days:90,limit:50}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.totals).toMatchObject({completedCount:3,measuredCount:2,estimateComparisonCount:2,averageEstimateMins:25,averageActualMins:30,averageVarianceMins:5});
  expect(body.result.structuredContent.byJob[0]).toMatchObject({id:'job-1',name:'Riverside',completedCount:2,measuredCount:2});
  expect(body.result.structuredContent.byTaskType[0]).toMatchObject({id:'type-1',name:'Site work',completedCount:2});
  expect(body.result.structuredContent.recentCompleted[2].actualMins).toBe(null);
  expect(body.result.structuredContent.interpretation).toContain('Descriptive history only');
  expect(tasks.not).toHaveBeenCalledWith('completed_at','is',null);
 });
 it('reads meetings in workspace-local dates and flags title clock conflicts',async()=>{
  const meeting:any={select:vi.fn(()=>meeting),eq:vi.fn(()=>meeting),gte:vi.fn(()=>meeting),lt:vi.fn(()=>meeting),order:vi.fn(()=>meeting),limit:vi.fn().mockResolvedValue({data:[{id:'meeting-1',text:'LiDar meeting 10am',duration_mins:60,start_time:'2026-12-03T20:00:00.000Z',source:'manual',job_id:null,location_text:null,notes:null}],error:null})};
  const attendees:any={select:vi.fn(()=>attendees),eq:vi.fn(()=>attendees),in:vi.fn().mockResolvedValue({data:[],error:null})};
  dbFrom.mockImplementation((table:string)=>table==='meetings'?meeting:attendees);
  const response=await POST(request({jsonrpc:'2.0',id:24,method:'tools/call',params:{name:'dokkit_list_meetings',arguments:{startDate:'2026-12-04',endDate:'2026-12-04',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.structuredContent.meetings[0]).toMatchObject({startTimeLocal:'09:00',titleTimeMismatch:true});
 });

 it('assesses an owned Travel day with local meetings through the shared deterministic engine',async()=>{
  const day={id:'11111111-1111-4111-8111-111111111111',trip_id:'22222222-2222-4222-8222-222222222222',date:'2026-12-06',day_start:'08:00',day_end:'18:00',drive_from_base_mins:0,updated_at:'2026-12-01T00:00:00.000Z'};
  const tables:any={
   trip_days:{data:day},
   trips:{data:{id:day.trip_id,time_zone:'Pacific/Auckland'}},
   activities:{data:[{id:'stop-1',time_type:'fixed',fixed_time:'13:00',estimate_mins:30,status:'pending',drive_mins_to_next:null,order_index:0}]},
   meetings:{data:[{id:'meeting-1',start_time:'2026-12-05T21:00:00.000Z',duration_mins:45,text:'Site appointment',status:'scheduled'}]},
  };
  dbFrom.mockImplementation((table:string)=>{
   const q:any={select:vi.fn(()=>q),eq:vi.fn(()=>q),neq:vi.fn(()=>q),gte:vi.fn(()=>q),lt:vi.fn(()=>q),in:vi.fn(()=>q),order:vi.fn(()=>q),then:(resolve:any,reject:any)=>Promise.resolve({data:tables[table]?.data??[],error:null}).then(resolve,reject),limit:vi.fn(()=>Promise.resolve({data:tables[table]?.data??[],error:null})),maybeSingle:vi.fn(()=>Promise.resolve({data:tables[table]?.data??null,error:null}))};
   return q;
  });
  const response=await POST(request({jsonrpc:'2.0',id:42,method:'tools/call',params:{name:'dokkit_assess_travel_day',arguments:{tripDayId:day.id,timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.persistedRecordsChanged).toBe(false);
  expect(body.result.structuredContent.meetings[0]).toMatchObject({id:'meeting-1',status:'unverifiable',slackMins:null});
  expect(body.result.structuredContent.evidence.unknownRoutesRemainUnknown).toBe(true);
  expect(dbFrom).toHaveBeenCalledWith('trip_days');
  expect(dbFrom).toHaveBeenCalledWith('trips');
 });
 it('does not expose the retired generic proposal stage or commit tools',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:5,method:'tools/call',params:{name:'dokkit_commit_approved_proposals',arguments:{proposalId:'p-1',confirmed:true}}}));
  const body=await response.json();
  expect(body.error.code).toBe(-32602);
 });
 it('revises one confirmed open task through the scoped revision route',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:22,method:'tools/call',params:{name:'dokkit_revise_task',arguments:{
   taskId:'67748a3d-caa8-4adf-ac97-189e0e2a3e0d',
   requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',
   expectedUpdatedAt:'2026-12-02T10:00:00.000Z',
   changes:{estimateMins:60,locationText:'897 Ridge Road, Riverhead',timeRole:'act'},
   confirmed:true,
  }}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(reviseTask).toHaveBeenCalledOnce();
  expect(await reviseTask.mock.calls[0][0].json()).toMatchObject({requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',expectedUpdatedAt:'2026-12-02T10:00:00.000Z',changes:{estimateMins:60,locationText:'897 Ridge Road, Riverhead',timeRole:'act'},confirmed:true});
 });

 it('creates directly requested tasks through Capture and commits them in the same MCP action',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:12,method:'tools/call',params:{name:'dokkit_create_tasks',arguments:{rawText:'Call Ben tomorrow at 9',timeZone:'Pacific/Auckland',requestId:'4f2a94b8-90d7-4d28-a8d5-76a3b57d9b31',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(stage).toHaveBeenCalledOnce();
  expect(commit).toHaveBeenCalledOnce();
  expect(body.result.structuredContent.status).toBe('committed');
  expect(body.result.structuredContent.committed).toBe(1);
 });
 it('creates structured agent tasks without passing natural language through Capture interpretation',async()=>{
  const proposals=[{proposalId:'agent-task-1',operation:'create',summary:'Call Jordan about warranty',estimateMins:30,jobId:'22222222-2222-4222-8222-222222222222',locationText:'Mellons Bay'}];
  const response=await POST(request({jsonrpc:'2.0',id:31,method:'tools/call',params:{name:'dokkit_create_structured_tasks',arguments:{rawText:'Call Jordan about warranty at Mellons Bay',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',proposals,confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(stage).toHaveBeenCalledOnce();
  const stagedRequest=stage.mock.calls[0][0] as NextRequest;
  const stagedBody=await stagedRequest.json();
  expect(stagedBody).toMatchObject({source:'agent',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',batch:{source:'agent',rawText:'Call Jordan about warranty at Mellons Bay',proposals}});
  expect(commit).toHaveBeenCalledOnce();
 });
 it('rejects structured agent task writes without confirmation',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:32,method:'tools/call',params:{name:'dokkit_create_structured_tasks',arguments:{rawText:'Call Jordan',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',proposals:[{proposalId:'p1',operation:'create',summary:'Call Jordan'}]}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(stage).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
 });
 it('creates a genuine subtask under an owner-scoped open task with idempotent identity',async()=>{
  const task:any={select:vi.fn(()=>task),eq:vi.fn(()=>task),maybeSingle:vi.fn().mockResolvedValue({data:{id:'11111111-1111-4111-8111-111111111111',status:'pending'},error:null})};
  const subtask:any={select:vi.fn(()=>subtask),eq:vi.fn(()=>subtask),order:vi.fn(()=>subtask),limit:vi.fn(()=>subtask),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null}),insert:vi.fn(()=>subtask),single:vi.fn().mockResolvedValue({data:{id:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',task_id:'11111111-1111-4111-8111-111111111111',text:'Measure flashing',mins:20,done:false,order_index:0,created_at:'2026-12-03T00:00:00Z'},error:null})};
  dbFrom.mockImplementation((table:string)=>table==='tasks'?task:subtask);
  subtask.maybeSingle.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:null,error:null});
  subtask.single.mockResolvedValue({data:{id:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',task_id:'11111111-1111-4111-8111-111111111111',text:'Measure flashing',mins:20,done:false,order_index:0,created_at:'2026-12-03T00:00:00Z'},error:null});
  dbFrom.mockImplementation((table:string)=>table==='tasks'?task:subtask);
  const response=await POST(request({jsonrpc:'2.0',id:33,method:'tools/call',params:{name:'dokkit_create_subtask',arguments:{taskId:'11111111-1111-4111-8111-111111111111',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',text:'Measure flashing',mins:20,confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(body.result.structuredContent.subtask).toMatchObject({task_id:'11111111-1111-4111-8111-111111111111',text:'Measure flashing',mins:20});
  expect(subtask.insert).toHaveBeenCalledWith(expect.objectContaining({id:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',user_id:'user-1',task_id:'11111111-1111-4111-8111-111111111111'}));
 });
 it('does not expose job creation without jobs:manage',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read','jobs:read']});
  const response=await POST(request({jsonrpc:'2.0',id:17,method:'tools/call',params:{name:'dokkit_create_job',arguments:{name:'Riverside',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(createJob).not.toHaveBeenCalled();
 });
 it('does not expose meeting creation without meetings:manage',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read','meetings:read']});
  const response=await POST(request({jsonrpc:'2.0',id:18,method:'tools/call',params:{name:'dokkit_create_meeting',arguments:{text:'Inspection',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(createMeeting).not.toHaveBeenCalled();
 });
 it('creates an explicitly requested job through the existing job API',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:15,method:'tools/call',params:{name:'dokkit_create_job',arguments:{name:'Riverside',client:'Resi Build',scheduledDate:'2026-12-03',requestId:'4f2a94b8-90d7-4d28-a8d5-76a3b57d9b31',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(createJob).toHaveBeenCalledOnce();
  expect(await createJob.mock.calls[0][0].json()).toMatchObject({requestId:'4f2a94b8-90d7-4d28-a8d5-76a3b57d9b31'});
  expect(body.result.structuredContent.job.id).toBe('job-1');
 });
 it('records an explicitly requested meeting using the workspace-local wall clock',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:16,method:'tools/call',params:{name:'dokkit_create_meeting',arguments:{text:'Riverside inspection',durationMins:60,startTime:'2026-12-03T10:00',timeZone:'Pacific/Auckland',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',impactReviewed:true,confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(createMeeting).toHaveBeenCalledOnce();
  expect(await createMeeting.mock.calls[0][0].json()).toMatchObject({requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',startTime:'2026-12-02T21:00:00.000Z'});
  expect(body.result.structuredContent.id).toBe('meeting-1');
 });
 it('rejects timed meeting creation without an explicit workspace timezone',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:21,method:'tools/call',params:{name:'dokkit_create_meeting',arguments:{text:'Riverside inspection',startTime:'2026-12-03T10:00',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0].text).toContain('IANA timeZone');
  expect(createMeeting).not.toHaveBeenCalled();
 });
 it.each([
  {toolName:'dokkit_create_job',args:{name:'Riverside',confirmed:true}},
  {toolName:'dokkit_create_job',args:{name:'Riverside',requestId:'not-a-uuid',confirmed:true}},
  {toolName:'dokkit_create_meeting',args:{text:'Inspection',confirmed:true}},
  {toolName:'dokkit_create_meeting',args:{text:'Inspection',requestId:'not-a-uuid',confirmed:true}},
 ])('rejects $toolName when requestId is missing or malformed before domain dispatch',async ({toolName,args})=>{
  const response=await POST(request({jsonrpc:'2.0',id:20,method:'tools/call',params:{name:toolName,arguments:args}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(createJob).not.toHaveBeenCalled();
  expect(createMeeting).not.toHaveBeenCalled();
 });
 it('creates a trip and its calendar days through the atomic travel API',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:19,method:'tools/call',params:{name:'dokkit_create_trip',arguments:{requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',name:'Auckland site visits',startDate:'2026-12-03',endDate:'2026-12-05',intent:'work',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(createTrip).toHaveBeenCalledOnce();
  expect(body.result.structuredContent.trip.tripId).toBe('trip-1');
 });
 it('does not expose trip creation without travel:manage',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['today:read','travel:read']});
  const response=await POST(request({jsonrpc:'2.0',id:20,method:'tools/call',params:{name:'dokkit_create_trip',arguments:{requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',name:'Auckland site visits',startDate:'2026-12-03',endDate:'2026-12-05',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(createTrip).not.toHaveBeenCalled();
 });
 it('never stages or writes a task without explicit creation confirmation',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:13,method:'tools/call',params:{name:'dokkit_create_tasks',arguments:{rawText:'Call Ben tomorrow at 9'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(stage).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
 });
 it('accepts a valid calendar date and forwards the requested date and time zone',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:9,method:'tools/call',params:{name:'dokkit_read_day',arguments:{date:'2026-12-01',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  expect(readDay).toHaveBeenCalledOnce();
  const forwarded=readDay.mock.calls[0][0] as NextRequest;
  expect(forwarded.nextUrl.searchParams.get('date')).toBe('2026-12-01');
  expect(forwarded.nextUrl.searchParams.get('timeZone')).toBe('Pacific/Auckland');
 });
 it('rejects impossible calendar dates before calling the day route',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:10,method:'tools/call',params:{name:'dokkit_read_day',arguments:{date:'2026-02-30',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(body.result.content[0].text).toContain('valid date');
  expect(readDay).not.toHaveBeenCalled();
 });
 it('rejects user identifiers and unrecognised arguments',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:6,method:'tools/call',params:{name:'dokkit_read_day',arguments:{date:'2026-12-01',timeZone:'Pacific/Auckland',userId:'other'}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(readDay).not.toHaveBeenCalled();
 });
 it('never exposes a permanent-delete tool',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:14,method:'tools/call',params:{name:'dokkit_delete_task',arguments:{taskId:'task-1'}}}));
  const body=await response.json();
  expect(body.error.code).toBe(-32602);
  expect(stage).not.toHaveBeenCalled();
  expect(commit).not.toHaveBeenCalled();
 });
 it('does not expose administrative tools even when asked by name',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'dokkit_update_preferences',arguments:{timezone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.error.code).toBe(-32602);
 });
 it('creates a day-only meeting with plannedDate and no default 60 minutes',async()=>{
  createMeeting.mockResolvedValue(new Response(JSON.stringify({id:'meeting-day',planned_date:'2026-12-22',duration_mins:0}),{status:200,headers:{'content-type':'application/json'}}));
  const response=await POST(request({jsonrpc:'2.0',id:50,method:'tools/call',params:{name:'dokkit_create_meeting',arguments:{text:'Day-only appointment',plannedDate:'2026-12-22',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(false);
  const bodySent=await createMeeting.mock.calls[0][0].json();
  expect(bodySent).toMatchObject({plannedDate:'2026-12-22',startTime:null});
  expect(bodySent).not.toHaveProperty('durationMins');
  expect(body.result.structuredContent.planned_date).toBe('2026-12-22');
 });
 it('rejects an undated meeting',async()=>{
  const response=await POST(request({jsonrpc:'2.0',id:51,method:'tools/call',params:{name:'dokkit_create_meeting',arguments:{text:'No date',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',confirmed:true}}}));
  const body=await response.json();
  expect(body.result.isError).toBe(true);
  expect(createMeeting).not.toHaveBeenCalled();
 });
 it('warns when the text clock disagrees with startTime',async()=>{
  createMeeting.mockResolvedValue(new Response(JSON.stringify({id:'meeting-1'}),{status:200,headers:{'content-type':'application/json'}}));
  const response=await POST(request({jsonrpc:'2.0',id:52,method:'tools/call',params:{name:'dokkit_create_meeting',arguments:{text:'MCP Test inspection at 3pm',startTime:'2026-12-22T09:00',timeZone:'Pacific/Auckland',requestId:'7e57b5e4-3c6d-4c5b-8a2f-2e9c2a8f31c7',impactReviewed:true,confirmed:true}}}));
  const body=await response.json();
  expect(body.result.structuredContent.timeWarning).toContain('09:00');
 });
 it('does not report committed when inbox commit only partially succeeds',async()=>{
  approveInbox.mockResolvedValue({ batchId: '11111111-1111-4111-8111-111111111111', alreadyApproved: false, alreadyCommitted: false });
  commit.mockResolvedValue(new Response(JSON.stringify({ status: 'partially_committed', committed: 1, message: 'Some items failed.' }), { status: 207, headers: { 'content-type': 'application/json' } }));
  const batchQuery:any={select:vi.fn(()=>batchQuery),eq:vi.fn(()=>batchQuery),maybeSingle:vi.fn().mockResolvedValue({data:{id:'11111111-1111-4111-8111-111111111111',status:'approved',proposals:[]},error:null})};
  dbFrom.mockImplementation(()=>batchQuery);
  const result=await POST(request({jsonrpc:'2.0',id:53,method:'tools/call',params:{name:'dokkit_approve_inbox_proposals',arguments:{batchId:'11111111-1111-4111-8111-111111111111',expectedUpdatedAt:'2026-12-05T00:00:00.000Z',proposalIds:['p-1'],confirmed:true}}}));
  const body=await result.json();
  expect(body.result.structuredContent).toMatchObject({ approved: true, committed: false });
  expect(body.result.isError).toBe(true);
 });
 it('filters list_tasks by date and status',async()=>{
  const tasks:any={select:vi.fn(()=>tasks),eq:vi.fn(()=>tasks),order:vi.fn(()=>tasks),limit:vi.fn().mockResolvedValue({data:[
   {id:'t1',text:'On day',status:'pending',surface_date:'2026-12-20',due_date:'2026-12-20',intended_time:'14:00'},
   {id:'t2',text:'Carried',status:'pending',surface_date:'2026-12-19',due_date:null,intended_time:'09:00'},
   {id:'t3',text:'Undated',status:'pending',surface_date:null,due_date:null},
   {id:'t4',text:'Tomorrow',status:'pending',surface_date:'2026-12-21',due_date:'2026-12-21'},
   {id:'t5',text:'Done today',status:'done',surface_date:'2026-12-20',due_date:null,completed_at:'2026-12-20T01:00:00.000Z'},
  ],error:null})};
  tasks.maybeSingle=vi.fn().mockResolvedValue({data:{timezone:'Pacific/Auckland'},error:null});
  dbFrom.mockImplementation((table:string)=>tasks);
  const response=await POST(request({jsonrpc:'2.0',id:54,method:'tools/call',params:{name:'dokkit_list_tasks',arguments:{date:'2026-12-20',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  expect(body.result.structuredContent.tasks.map((t:any)=>t.id)).toEqual(['t1','t2']);
  const done=await POST(request({jsonrpc:'2.0',id:55,method:'tools/call',params:{name:'dokkit_list_tasks',arguments:{date:'2026-12-20',status:'done',timeZone:'Pacific/Auckland'}}}));
  expect((await done.json()).result.structuredContent.tasks.map((t:any)=>t.id)).toEqual(['t5']);
 });
 it('returns the shared ready and blocked answer with blocker names from list_tasks',async()=>{
  const tasks:any={select:vi.fn(()=>tasks),eq:vi.fn(()=>tasks),order:vi.fn(()=>tasks),limit:vi.fn().mockResolvedValue({data:[
   {id:'blocker-1',text:'Get roof quote approved',status:'pending',surface_date:'2026-12-20',due_date:null,time_role:'act',depends_on_task_id:null},
   {id:'dependent-1',text:'Order roofing iron',status:'pending',surface_date:'2026-12-20',due_date:null,time_role:null,depends_on_task_id:'blocker-1'},
   {id:'independent-1',text:'Call supplier',status:'pending',surface_date:'2026-12-20',due_date:null,time_role:'act',depends_on_task_id:null},
  ],error:null})};
  tasks.maybeSingle=vi.fn().mockResolvedValue({data:{timezone:'Pacific/Auckland'},error:null});
  dbFrom.mockImplementation(()=>tasks);
  const response=await POST(request({jsonrpc:'2.0',id:56,method:'tools/call',params:{name:'dokkit_list_tasks',arguments:{date:'2026-12-20',timeZone:'Pacific/Auckland'}}}));
  const body=await response.json();
  const dependent=body.result.structuredContent.tasks.find((task:any)=>task.id==='dependent-1');
  const independent=body.result.structuredContent.tasks.find((task:any)=>task.id==='independent-1');
  expect(dependent).toMatchObject({ready:false,blocked:true,blockedBy:['Get roof quote approved'],blockingTaskTitle:'Get roof quote approved',dependsOnTaskId:'blocker-1'});
  expect(independent).toMatchObject({ready:true,blocked:false,blockedBy:[]});
 });
 it('rejects malformed recovery candidates before loading Trip data',async()=>{
  auth.mockResolvedValue({ok:true,userId:'user-1',tokenId:'token-1',scopes:['travel:read']});
  const response=await POST(request({jsonrpc:'2.0',id:42,method:'tools/call',params:{
   name:'dokkit_assess_travel_recovery',
   arguments:{tripId:'00000000-0000-4000-8000-000000000001',disruptionId:'00000000-0000-4000-8000-000000000002',options:[{id:'x',label:'Bad',proposedArrivalAt:null,nextFixedAt:'2026-12-10T12:00:00.000Z'}]},
  }}));
  const body=await response.json();
  expect(body.error.code).toBe(-32602);
  expect(dbFrom).not.toHaveBeenCalled();
 });

});
