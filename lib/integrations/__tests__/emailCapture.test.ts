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
 it('uses only the newest authored reply and preserves the complete original evidence',async()=>{
  const raw='Subject: Quote\nFrom: sender@example.com\n\nPlease send the revised quote by Friday.\n\nOn Monday, Alex wrote:\n> Call Ben tomorrow.';
  await stageInboundEmail('user-1',raw);
  // Polite imperative normalisation intentionally removes the email politeness
  // prefix before Capture sees the authored action.
  expect(mocks.interpret.mock.calls[0][0].text).toBe('send the revised quote by Friday.');
  expect(mocks.interpret.mock.calls[0][0].text).not.toContain('Call Ben tomorrow');
  expect(mocks.interpret.mock.calls[0][0].text).not.toContain('Subject: Quote');
  expect(mocks.resolve.mock.calls[0][0].rawText).toBe('send the revised quote by Friday.');
  expect(mocks.insert.mock.calls[0][1].raw_text).toBe(raw);
 });
 it('uses the real subject and body, never the phone footer, for one task',async()=>{
  const proposal={proposalId:'proposal-1',operation:'create',summary:'Get Outlook for Android',sourceText:'Get Outlook for Android',confidence:0.9};
  mocks.interpret.mockReturnValue({proposals:[proposal]});
  mocks.resolve.mockReturnValue([proposal]);
  await stageInboundEmail('user-1','Subject: Fwd: Roof leak\nFrom: owner@example.com\n\nFYI\n\nGet Outlook for Android',undefined,new Date('2026-12-17T08:43:00.000Z'),{
   subject:'Fwd: Roof leak',from:'owner@example.com',receivedAt:'2026-12-17T08:43:00.000Z',
   text:'FYI\n\nGet Outlook for Android\n\n---------- Forwarded message ---------\nSubject: Roof repair at 42 Main St\n\nCould you please inspect the roof leak and send a quote by Friday?\n\nSent from my iPhone',
  });
  expect(mocks.interpret.mock.calls[0][0].text).toContain('inspect the roof leak and send a quote by Friday');
  expect(mocks.interpret.mock.calls[0][0].text).not.toMatch(/Get Outlook|Sent from my iPhone|FYI/);
  expect(mocks.insert.mock.calls[0][1].proposals[0]).toMatchObject({
   summary:'Roof repair at 42 Main St',
   info:expect.stringContaining('inspect the roof leak'),
  });
  expect(mocks.insert.mock.calls[0][1].proposals[0].info).not.toMatch(/Get Outlook|Sent from my iPhone|FYI/i);
 });
 it('keeps separate body titles when one email contains several actions',async()=>{
  const first={proposalId:'proposal-1',operation:'create',summary:'Call Ben',sourceText:'Call Ben',confidence:0.9};
  const second={proposalId:'proposal-2',operation:'create',summary:'Send quote',sourceText:'Send quote',confidence:0.9};
  mocks.interpret.mockReturnValue({proposals:[first,second]});
  mocks.resolve.mockReturnValue([first,second]);
  await stageInboundEmail('user-1','Subject: Site work\nFrom: owner@example.com\n\nCall Ben.\nSend quote.',undefined,new Date(),{
   subject:'Site work',from:'owner@example.com',text:'Call Ben.\nSend quote.'
  });
  expect(mocks.insert.mock.calls[0][1].proposals.map((item:any)=>item.summary)).toEqual(['Call Ben','Send quote']);
 });
 it('keeps sender commitments visible but not preselected as user work',async()=>{
  const senderCommitment={proposalId:'proposal-2',operation:'create',summary:'Send revised quote',sourceText:"I'll send the revised quote by Friday",confidence:0.9};
  mocks.interpret.mockReturnValue({proposals:[senderCommitment]});
  mocks.resolve.mockReturnValue([senderCommitment]);
  const result=await stageInboundEmail('user-1','Subject: Quote\nFrom: sender@example.com\n\nI will send the revised quote by Friday.');
  expect(result?.proposals[0]).toMatchObject({selected:false,legacyFields:{emailTriage:{intent:'sender_commitment',responsibility:'sender'}}});
 });
 it('does not preselect an item when its original action evidence is missing',async()=>{
  const proposal={proposalId:'proposal-3',operation:'create',summary:'Send revised quote',confidence:0.9};
  mocks.interpret.mockReturnValue({proposals:[proposal]});
  mocks.resolve.mockReturnValue([proposal]);
  const result=await stageInboundEmail('user-1','Subject: Quote\nFrom: sender@example.com\n\nThe quote is ready.');
  expect(result?.proposals[0]).toMatchObject({selected:false,legacyFields:{emailTriage:{intent:'unclear',responsibility:'unclear'} }});
 });
 it('normalises clear polite email requests before shared Capture interpretation',async()=>{
  const raw='Subject: Warranty\nFrom: sender@example.com\n\nCould you please send through the material warranty documents by Friday?';
  await stageInboundEmail('user-1',raw);
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({
   text:expect.stringContaining('send through the material warranty documents by Friday'),
  }));
  expect(mocks.insert.mock.calls[0][1].raw_text).toBe(raw);
 });
 it('uses the Auckland calendar date when UTC is still on the previous day',async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-30T12:30:00.000Z'));
  await stageInboundEmail('user-1','Call Ben tomorrow');
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({todayIso:'2026-12-01'}));
  vi.useRealTimers();
 });
 it('anchors relative dates to the received email timestamp, not processing time',async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-02T12:30:00.000Z'));
  await stageInboundEmail(
   'user-1',
   'Subject: Warranty\nFrom: sender@example.com\n\nCall Ben tomorrow at 9',
   undefined,
   new Date('2026-11-30T12:30:00.000Z'),
  );
  expect(mocks.interpret).toHaveBeenCalledWith(expect.objectContaining({todayIso:'2026-12-01'}));
  vi.useRealTimers();
 });
 it('uses an explicit valid timezone when supplied',async()=>{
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
 it('passes readable PDF text into understanding and records the attachment in Info',async()=>{
  await stageInboundEmail('user-1','Subject: Quote\nFrom: sender@example.com\n\nSee attached.',undefined,new Date(),{
   subject:'Quote',from:'sender@example.com',text:'See attached.',
   attachments:[{
    filename:'quote.pdf',content_type:'application/pdf',extraction_status:'extracted',
    extracted_text:'Call Ben about the roof quote',
   }],
  });
  expect(mocks.interpret.mock.calls[0][0].text).toBe('See attached.\n\nAttachment quote.pdf:\nCall Ben about the roof quote');
  const proposal=mocks.insert.mock.calls[0][1].proposals[0];
  expect(proposal.info).toContain('Captured from: Email');
  expect(proposal.info).toContain('Attachment: quote.pdf (stored; text used for understanding)');
 });
 it('saves the capture with a plain Info note when an attachment cannot be read',async()=>{
  await stageInboundEmail('user-1','Subject: Site visit\nFrom: sender@example.com\n\nCall Ben tomorrow at 9',undefined,new Date(),{
   subject:'Site visit',from:'sender@example.com',text:'Call Ben tomorrow at 9',
   attachments:[{
    filename:'scan.pdf',content_type:'application/pdf',extraction_status:'unsupported',extracted_text:'',
   }],
  });
  expect(mocks.interpret.mock.calls[0][0].text).toBe('Call Ben tomorrow at 9');
  const proposal=mocks.insert.mock.calls[0][1].proposals[0];
  expect(proposal.info).toContain('Attachment: scan.pdf (stored; text could not be read, so no text was used)');
 });
});
