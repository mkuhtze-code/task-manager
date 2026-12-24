import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const mocks=vi.hoisted(()=>({from:vi.fn(),verify:vi.fn(),stage:vi.fn(),mailbox:null as any,prior:null as any,insert:vi.fn(),update:vi.fn(),upload:vi.fn()}));
vi.mock('@/lib/supabaseAdmin',()=>({supabaseAdmin:{from:(...args:unknown[])=>mocks.from(...args),storage:{from:()=>({upload:(...args:unknown[])=>mocks.upload(...args)})}}}));
vi.mock('@/lib/integrations/resendWebhook',()=>({verifyResendSignature:(...args:unknown[])=>mocks.verify(...args)}));
vi.mock('@/lib/integrations/emailCapture',()=>({stageInboundEmail:(...args:unknown[])=>mocks.stage(...args)}));
import { POST } from '@/app/api/inbound/email/route';

function request() {
 const payload={type:'email.received',created_at:new Date().toISOString(),data:{email_id:'resend-email-1',from:'other@example.com',to:['randompart@in.dokkit.space'],subject:'Call Ben tomorrow at 9'}};
 return new NextRequest('https://dokkit.space/app/api/inbound/email',{method:'POST',headers:{'content-type':'application/json','svix-id':'id','svix-timestamp':String(Math.floor(Date.now()/1000)),'svix-signature':'v1,signature'},body:JSON.stringify(payload)});
}
describe('inbound email webhook gates',()=>{
 beforeEach(()=>{
  vi.clearAllMocks();
  process.env.INBOUND_EMAIL_WEBHOOK_SECRET='whsec_test';
  process.env.INBOUND_EMAIL_DOMAIN='in.dokkit.space';
  process.env.RESEND_API_KEY='re_test_webhook';
  mocks.verify.mockReturnValue(true);
  mocks.stage.mockResolvedValue({id:'proposal-batch-1'});
  mocks.prior=null;
  mocks.upload.mockResolvedValue({data:{path:'stored'},error:null});
  mocks.from.mockImplementation((table:string)=>{
   const q:any={
    select:()=>q,eq:()=>q,gte:()=>q,in:()=>q,insert:(value:any)=>{mocks.insert(table,value);return q;},
    maybeSingle:async()=>({data:table==='inbound_mailboxes'?mocks.mailbox:mocks.prior,error:null}),
    single:async()=>({data:{id:'message-1'},error:null}),
    update:(value:any)=>{mocks.update(table,value);return q;},
    then:(resolve:any,reject:any)=>Promise.resolve({data:null,error:null,count:0}).then(resolve,reject),
   };
   return q;
  });
 });
 it('rejects an invalid signature before parsing or looking up a mailbox',async()=>{
  mocks.verify.mockReturnValue(false);
  const response=await POST(request());
  expect(response.status).toBe(401);
  expect(mocks.from).not.toHaveBeenCalled();
 });
 it('acknowledges an unknown mailbox without staging a proposal',async()=>{
  mocks.mailbox=null;
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.insert).not.toHaveBeenCalled();
 });
 it('records allowlist mismatches as ignored without staging',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:['allowed@example.com']};
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.insert).toHaveBeenCalledWith('inbound_messages',expect.objectContaining({status:'ignored'}));
  expect(mocks.stage).not.toHaveBeenCalled();
 });
 it('retrieves the body and stages complete source text with a header/body boundary',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({data:{subject:'Warranty',text:'Call Ben tomorrow at 9'}}),{status:200,headers:{'content-type':'application/json'}})));
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.stage).toHaveBeenCalledWith('user-1',expect.stringMatching(/Subject: Warranty\nFrom: other@example\.com\n\nCall Ben tomorrow at 9/),undefined,expect.any(Date),expect.objectContaining({subject:'Warranty',from:'other@example.com',text:'Call Ben tomorrow at 9'}));
  expect(mocks.insert).toHaveBeenCalledWith('inbound_messages',expect.objectContaining({status:'received'}));
  expect(mocks.update).toHaveBeenCalledWith('inbound_messages',expect.objectContaining({status:'staged',proposal_batch_id:'proposal-batch-1'}));
  vi.unstubAllGlobals();
 });
 it('converts HTML to readable paragraphs and decodes entities before staging',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({data:{subject:'Warranty',html:'<p>Please send the warranty &amp; compliance documents.</p><p>By Friday.</p>'}}),{status:200,headers:{'content-type':'application/json'}})));
  await POST(request());
  expect(mocks.stage).toHaveBeenCalledWith('user-1',expect.stringContaining('Please send the warranty & compliance documents.\nBy Friday.'),undefined,expect.any(Date),expect.objectContaining({subject:'Warranty',text:'Please send the warranty & compliance documents.\nBy Friday.'}));
  vi.unstubAllGlobals();
 });
 it('retains subject-only email as informational instead of ignoring it',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({data:{subject:'Call Ben tomorrow at 9',text:''}}),{status:200,headers:{'content-type':'application/json'}})));
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.update).toHaveBeenCalledWith('inbound_messages',expect.objectContaining({status:'informational',body_text:''}));
  vi.unstubAllGlobals();
 });
 it('returns the prior status for duplicate provider message ids',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  mocks.prior={id:'prior-message',status:'staged'};
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.stage).not.toHaveBeenCalled();
  expect(mocks.insert).not.toHaveBeenCalled();
 });
 it('keeps a message in Information when Capture finds no actionable proposal',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  mocks.stage.mockResolvedValueOnce(null);
  vi.stubGlobal('fetch',vi.fn(async()=>new Response(JSON.stringify({data:{subject:'Monthly update',text:'For your records, the inspection is complete.'}}),{status:200,headers:{'content-type':'application/json'}})));
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.update).toHaveBeenCalledWith('inbound_messages',expect.objectContaining({status:'informational',body_text:'For your records, the inspection is complete.'}));
  vi.unstubAllGlobals();
 });
 it('stores a supported text attachment privately and links its extracted text to the email',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  const responses=[
   new Response(JSON.stringify({data:{subject:'Invoice',text:'Please see the attached invoice.'}}),{status:200,headers:{'content-type':'application/json'}}),
   new Response(JSON.stringify({data:[{id:'att-1',filename:'invoice.txt',content_type:'text/plain',size:13,download_url:'https://files.resend.com/invoice.txt'}]}),{status:200,headers:{'content-type':'application/json'}}),
   new Response('Invoice 12345',{status:200}),
  ];
  vi.stubGlobal('fetch',vi.fn(async()=>responses.shift()!));
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.upload).toHaveBeenCalledOnce();
  expect(mocks.insert).toHaveBeenCalledWith('inbound_email_attachments',expect.objectContaining({
   inbound_message_id:'message-1',filename:'invoice.txt',extraction_status:'extracted',extracted_text:'Invoice 12345',
  }));
  expect(mocks.stage.mock.calls[0][4]).toMatchObject({ attachments:[expect.objectContaining({filename:'invoice.txt',extraction_status:'extracted'})] });
  vi.unstubAllGlobals();
 });
 it('still saves the email and records a plain note when an attachment cannot be downloaded',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  const responses=[
   new Response(JSON.stringify({data:{subject:'Quote',text:'Call Ben tomorrow at 9'}}),{status:200,headers:{'content-type':'application/json'}}),
   new Response(JSON.stringify({data:[{id:'att-1',filename:'quote.pdf',content_type:'application/pdf',size:13,download_url:'https://files.resend.com/quote.pdf'}]}),{status:200,headers:{'content-type':'application/json'}}),
   new Response('unavailable',{status:500}),
  ];
  vi.stubGlobal('fetch',vi.fn(async()=>responses.shift()!));
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.stage).toHaveBeenCalledOnce();
  expect(mocks.stage.mock.calls[0][4]).toMatchObject({
   attachments:[],
   attachmentWarning:expect.stringContaining('quote.pdf'),
  });
  expect(mocks.update).toHaveBeenCalledWith('inbound_messages',expect.objectContaining({
   status:'staged',
   error:expect.stringContaining('quote.pdf'),
  }));
  vi.unstubAllGlobals();
 });
 it('stages a bodyless email when its attachment has readable text',async()=>{
  mocks.mailbox={id:'mailbox-1',user_id:'user-1',allow_from:null};
  const responses=[
   new Response(JSON.stringify({data:{subject:'Site task',text:''}}),{status:200,headers:{'content-type':'application/json'}}),
   new Response(JSON.stringify({data:[{id:'att-1',filename:'task.txt',content_type:'text/plain',size:22,download_url:'https://files.resend.com/task.txt'}]}),{status:200,headers:{'content-type':'application/json'}}),
   new Response('Call Ben tomorrow at 9',{status:200}),
  ];
  vi.stubGlobal('fetch',vi.fn(async()=>responses.shift()!));
  const response=await POST(request());
  expect(response.status).toBe(200);
  expect(mocks.stage).toHaveBeenCalledWith('user-1',expect.stringContaining('Subject: Site task'),undefined,expect.any(Date),expect.objectContaining({
   text:'Call Ben tomorrow at 9',
   attachments:[expect.objectContaining({filename:'task.txt',extraction_status:'extracted'})],
  }));
  vi.unstubAllGlobals();
 });
});
