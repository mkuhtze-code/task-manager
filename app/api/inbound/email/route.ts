import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { verifyResendSignature } from '@/lib/integrations/resendWebhook';
import { stageInboundEmail } from '@/lib/integrations/emailCapture';
import { storeInboundEmailAttachments } from '@/lib/integrations/inboundEmailAttachments';

export const runtime='nodejs';

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_match, code: string) => String.fromCodePoint(parseInt(code, 16)));
}

/** Preserve paragraph boundaries when converting provider HTML to Capture text. */
function plainText(html: string): string {
  return decodeHtmlEntities(html
    .replace(/<\s*(script|style|head)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, ' ')
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*\/(?:p|div|li|tr|h[1-6])\s*>/gi, '\n')
    .replace(/<\s*(?:p|div|li|tr|h[1-6])\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' '))
    .replace(/[\t ]+\n/g, '\n').replace(/\n[\t ]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n').trim();
}

export async function POST(request:NextRequest) {
  const secret=process.env.INBOUND_EMAIL_WEBHOOK_SECRET;
  // Resolve environment configuration at request time. Module-level capture
  // makes tests (and warm serverless instances) retain a stale domain value.
  const domain=(process.env.INBOUND_EMAIL_DOMAIN||'in.dokkit.space').toLowerCase();
  if(!secret) return NextResponse.json({error:'Webhook is not configured.'},{status:503});
  const raw=await request.text();
  if(!verifyResendSignature(raw,request.headers,secret)) return NextResponse.json({error:'Invalid signature.'},{status:401});
  let event:any; try {event=JSON.parse(raw);} catch {return NextResponse.json({error:'Invalid event.'},{status:400});}
  if(event?.type!=='email.received') return NextResponse.json({received:true});
  const meta=event.data??{};
  const to=Array.isArray(meta.to)?meta.to:typeof meta.to==='string'?[meta.to]:[];
  const recipient=to.find((v:string)=>typeof v==='string'&&v.toLowerCase().endsWith('@'+domain));
  const localPart=typeof recipient==='string'?recipient.slice(0,-domain.length-1).toLowerCase():'';
  const from=typeof meta.from==='string'?meta.from.toLowerCase():'';
  const providerId=String(meta.email_id||meta.message_id||'').slice(0,500);
  if(!localPart||!providerId) return NextResponse.json({received:true});
  const {data:mailbox}=await supabaseAdmin.from('inbound_mailboxes').select('id,user_id,allow_from').eq('local_part',localPart).eq('active',true).maybeSingle();
  if(!mailbox) return NextResponse.json({received:true});
  const {data:prior}=await supabaseAdmin.from('inbound_messages').select('id,status').eq('mailbox_id',mailbox.id).eq('provider_message_id',providerId).maybeSingle();
  if(prior) return NextResponse.json({received:true,status:prior.status});
  const receivedAt=event.created_at||new Date().toISOString();
  const sender=from.replace(/^.*<([^>]+)>.*$/,'$1').trim();
  if(mailbox.allow_from && !mailbox.allow_from.map((v:string)=>v.toLowerCase()).includes(sender)) {
    await supabaseAdmin.from('inbound_messages').insert({user_id:mailbox.user_id,mailbox_id:mailbox.id,provider_message_id:providerId,from_address:from,subject:meta.subject||'',received_at:receivedAt,status:'ignored'});
    return NextResponse.json({received:true,status:'ignored'});
  }
  const {count}=await supabaseAdmin.from('inbound_messages').select('id',{count:'exact',head:true})
    .eq('mailbox_id',mailbox.id).gte('created_at',new Date(Date.now()-3600000).toISOString())
    .in('status',['received','staged','informational']);
  if((count??0)>=30) {
    await supabaseAdmin.from('inbound_messages').insert({user_id:mailbox.user_id,mailbox_id:mailbox.id,provider_message_id:providerId,from_address:from,subject:meta.subject||'',received_at:receivedAt,status:'failed',error:'Mailbox hourly message limit reached.'});
    return NextResponse.json({received:true,status:'failed'});
  }
  const {data:message,error:insertError}=await supabaseAdmin.from('inbound_messages').insert({
    user_id:mailbox.user_id,mailbox_id:mailbox.id,provider_message_id:providerId,
    from_address:from,subject:meta.subject||'',received_at:receivedAt,status:'received',
  }).select('id').single();
  if(insertError) {
    if(insertError.code==='23505') return NextResponse.json({received:true});
    return NextResponse.json({received:true,status:'failed'});
  }

  try {
    const apiKey=process.env.RESEND_API_KEY;
    if(!apiKey) throw new Error('Resend API key is not configured.');
    const response=await fetch('https://api.resend.com/emails/receiving/'+encodeURIComponent(String(meta.email_id)),{
      headers:{Authorization:'Bearer '+apiKey},
    });
    if(!response.ok) throw new Error('Could not retrieve received email content from Resend.');
    const result=await response.json();
    const email=result.data??result;
    const body=typeof email.text==='string'&&email.text.trim()?email.text
      :typeof email.html==='string'?plainText(email.html):'';
    const subject=String(email.subject??meta.subject??'').slice(0,1000);

    // Attachment failures must not discard the email itself. Successfully
    // downloaded files remain private evidence linked to this message, and
    // the plain note below travels into the captured item's Info section.
    let attachmentWarning:string|null=null;
    let storedAttachments:Awaited<ReturnType<typeof storeInboundEmailAttachments>>['attachments']=[];
    try {
      const stored=await storeInboundEmailAttachments({emailId:String(meta.email_id),userId:mailbox.user_id,inboundMessageId:message.id,apiKey});
      storedAttachments=stored.attachments;
      if(stored.failures.length) attachmentWarning=stored.failures.join('; ');
    } catch(error) {
      attachmentWarning=error instanceof Error?error.message:'Attachment processing failed.';
    }

    const readableAttachmentText=storedAttachments
      .map((item)=>item.extracted_text.trim())
      .filter(Boolean)
      .join('\n\n');
    const bodyText=body.slice(0,20000);
    if(!body.trim() && !readableAttachmentText) {
      await supabaseAdmin.from('inbound_messages').update({
        status:'informational',body_text:'',subject,error:attachmentWarning?.slice(0,300)??null,
      }).eq('id',message.id);
      return NextResponse.json({received:true,status:'informational'});
    }

    const rawText=('Subject: '+subject+'\nFrom: '+from+'\n\n'+body).slice(0,20000);
    const receivedInstant = new Date(receivedAt);
    const staged=await stageInboundEmail(mailbox.user_id,rawText,undefined,receivedInstant,{
      subject,from,receivedAt,text:body.trim()?body:readableAttachmentText,
      attachments:storedAttachments,
      attachmentWarning,
    });
    if(!staged) {
      await supabaseAdmin.from('inbound_messages').update({
        status:'informational',body_text:bodyText,subject,error:attachmentWarning?.slice(0,300)??null,
      }).eq('id',message.id);
      return NextResponse.json({received:true,status:'informational'});
    }
    await supabaseAdmin.from('inbound_messages').update({
      status:'staged',body_text:bodyText,subject,proposal_batch_id:staged.id,
      error:attachmentWarning?.slice(0,300)??null,
    }).eq('id',message.id);
    return NextResponse.json({received:true,status:'staged'});
  } catch(error) {
    const reason=error instanceof Error?error.message:'Inbound processing failed.';
    await supabaseAdmin.from('inbound_messages').update({status:'failed',error:reason.slice(0,300)}).eq('id',message.id);
    return NextResponse.json({received:true,status:'failed'});
  }
}
