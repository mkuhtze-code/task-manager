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
   let inserted:any=null;
   const data=table==='tasks'?[{id:'task-1',text:'Existing',status:'pending',job_id:null,surface_date:null,due_date:null}]
    :table==='jobs'?[]:table==='saved_places'?[]:{};
   const query:any={
    select:()=>query,eq:()=>query,neq:()=>query,
    insert:(value:any)=>{inserted=value;mocks.insert(table,value);return query;},
    single:async()=>({data:{id:'batch-1',created_at:'now',expires_at:'later'},error:null}),
    then:(resolve:any,reject:any)=>Promise.resolve({data,error:null}).then(resolve,reject),
   };
   if(table==='integration_proposals') query.single=async()=>({data:{id:'batch-1',created_at:'now',expires_at:'later'},error:null});
   return query;
  });
 });
 it('stores an email proposal batch without inserting or updating tasks',async()=>{
  await stageInboundEmail('user-1','Subject: Warranty\nFrom: sender@example.com\nCall Ben tomorrow at 9','Pacific/Auckland');
  expect(mocks.insert).toHaveBeenCalledOnce();
  expect(mocks.insert.mock.calls[0][0]).toBe('integration_proposals');
  expect(mocks.insert.mock.calls[0][1]).toMatchObject({source:'email',status:'needs_review',token_id:null});
  expect(mocks.resolve).toHaveBeenCalledOnce();
 });
 it('does not create a proposal batch when Capture finds no proposal',async()=>{
  mocks.interpret.mockReturnValue({proposals:[]});
  const result=await stageInboundEmail('user-1','Subject: FYI\nFrom: sender@example.com');
  expect(result).toBeNull();
  expect(mocks.insert).not.toHaveBeenCalled();
 });
});
