import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks=vi.hoisted(()=>({from:vi.fn(),interpret:vi.fn(),resolve:vi.fn(),insert:vi.fn()}));
vi.mock('@/lib/supabaseAdmin',()=>({supabaseAdmin:{from:mocks.from}}));
vi.mock('@/lib/capture/interpret',()=>({interpretCapture:mocks.interpret}));
vi.mock('@/lib/capture/resolve',()=>({resolveCaptureProposals:mocks.resolve}));
import { stageInboundEmail } from '../emailCapture';

describe('stageInboundEmail',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  const proposal={proposalId:'proposal-1',operation:'create',summary:'Call Ben',sourceText:'Call Ben tomorrow at 9',confidence:0.9};
  mocks.interpret.mockReturnValue({proposals:[proposal]});
  mocks.resolve.mockReturnValue([proposal]);
  mocks.from.mockImplementation((table:string)=>{
   const data=table==='tasks'?[{id:'task-1',text:'Existing',status:'pending',job_id:null,surface_date:null,due_date:null}]
    :table==='jobs'||table==='saved_places'?[]:table==='user_settings'?{timezone:'Pacific/Auckland'}:{};
   const query:any={
    select:()=>query,eq:()=>query,neq:()=>query,
    insert:(value:any)=>{mocks.insert(table,value);return query;},
    single:async()=>({data:{id:'batch-1',created_at:'now',expires_at:'later'},error:null}),
    maybeSingle:async()=>({data,error:null}),
    then:(resolve:any,reject:any)=>Promise.resolve({data,error:null}).then(resolve,reject),
   };
   if(table==='integration_proposals') query.single=async()=>({data:{id:'batch-1',created_at:'now',expires_at:'later'},error:null});
   return query;
  });
 });
 it('stores an email proposal batch without inserting or updating tasks',async()=>{
  await stageInboundEmail('user-1','Subject: Warranty\nFrom: sender@example.com\n\nCall Ben tomorrow at 9');
  expect(mocks.insert).toHaveBeenCalledOnce();
  expect(mocks.insert.mock.calls[0][0]).toBe('integration_proposals');
  expect(mocks.insert.mock.calls[0][1]).toMatchObject({source:'email',status:'needs_review',token_id:null});
  expect(mocks.resolve).toHaveBeenCalledOnce();
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({todayIso:expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)}));
  expect(mocks.from).toHaveBeenCalledWith('user_settings');
 });
 it('normalises clear polite email requests before shared Capture interpretation',async()=>{
  const raw='Subject: Warranty\\nFrom: sender@example.com\\n\\nCould you please send through the material warranty documents by Friday?';
  await stageInboundEmail('user-1',raw);
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({
   text:expect.stringContaining('send through the material warranty documents by Friday'),
  }));
  expect(mocks.insert.mock.calls[0][1].raw_text).toBe(raw);
 });\n it('uses the Auckland calendar date when UTC is still on the previous day',async()=>{\n  vi.useFakeTimers();\n  vi.setSystemTime(new Date('2026-11-30T12:30:00.000Z'));\n  await stageInboundEmail('user-1','Call Ben tomorrow');\n  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({todayIso:'2026-12-01'}));\n  vi.useRealTimers();\n });\n it('uses an explicit valid timezone when supplied',async()=>{
  await stageInboundEmail('user-1','Call Ben tomorrow','Pacific/Auckland');
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({todayIso:expect.any(String)}));
 });
 it('falls back safely when the stored timezone is invalid',async()=>{
  mocks.from.mockImplementation((table:string)=>{
   const data=table==='user_settings'?{timezone:'Not/A_Zone'}:table==='tasks'||table==='jobs'||table==='saved_places'?[]:{};
   const query:any={select:()=>query,eq:()=>query,neq:()=>query,insert:()=>query,single:async()=>({data:{id:'batch-1',created_at:'now',expires_at:'later'},error:null}),maybeSingle:async()=>({data,error:null}),then:(resolve:any,reject:any)=>Promise.resolve({data,error:null}).then(resolve,reject)};
   return query;
  });
  await stageInboundEmail('user-1','Call Ben tomorrow');
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({todayIso:expect.any(String)}));
 });
 it('does not create a proposal batch when Capture finds no proposal',async()=>{
  mocks.interpret.mockReturnValue({proposals:[]});
  const result=await stageInboundEmail('user-1','Subject: FYI\nFrom: sender@example.com');
  expect(result).toBeNull();
  expect(mocks.insert).not.toHaveBeenCalled();
 });
});
