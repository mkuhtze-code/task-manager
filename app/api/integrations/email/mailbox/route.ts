import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
export const runtime = 'nodejs';
const DOMAIN = (process.env.INBOUND_EMAIL_DOMAIN || 'in.dokkit.space').toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function newLocalPart() { return randomBytes(8).toString('hex'); }
export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({error:auth.error},{status:auth.status});
  const {data,error}=await supabaseAdmin.from('inbound_mailboxes').select('local_part,allow_from,created_at').eq('user_id',auth.userId).eq('active',true).maybeSingle();
  if(error) return NextResponse.json({error:'Could not load inbound mailbox.'},{status:500});
  return NextResponse.json({mailbox:data ? {...data,address:data.local_part+'@'+DOMAIN} : null});
}
export async function POST(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({error:auth.error},{status:auth.status});
  const {data:existing}=await supabaseAdmin.from('inbound_mailboxes').select('local_part').eq('user_id',auth.userId).eq('active',true).maybeSingle();
  if(existing) return NextResponse.json({address:existing.local_part+'@'+DOMAIN});
  for(let attempt=0;attempt<3;attempt++) {
    const {data,error}=await supabaseAdmin.from('inbound_mailboxes').insert({user_id:auth.userId,local_part:newLocalPart()}).select('local_part').single();
    if(data) return NextResponse.json({address:data.local_part+'@'+DOMAIN},{status:201});
    if(error?.code!=='23505') break;
  }
  return NextResponse.json({error:'Could not create an inbound mailbox.'},{status:500});
}
export async function PATCH(request: NextRequest) {
  const auth=await verifyUser(request);
  if(!auth.ok) return NextResponse.json({error:auth.error},{status:auth.status});
  let body: {allowFrom?:unknown}; try {body=await request.json();} catch {return NextResponse.json({error:'Invalid JSON body.'},{status:400});}
  if(body.allowFrom!==null && (!Array.isArray(body.allowFrom) || body.allowFrom.length===0 || body.allowFrom.some((v)=>typeof v!=='string'||!EMAIL.test(v.trim())))) {
    return NextResponse.json({error:'allowFrom must be null or a non-empty list of valid email addresses.'},{status:400});
  }
  const allowFrom=body.allowFrom===null ? null : (body.allowFrom as string[]).map(v=>v.trim().toLowerCase());
  const {data,error}=await supabaseAdmin.from('inbound_mailboxes').update({allow_from:allowFrom}).eq('user_id',auth.userId).eq('active',true).select('local_part').maybeSingle();
  if(error) return NextResponse.json({error:'Could not update mailbox rules.'},{status:500});
  if(!data) return NextResponse.json({error:'Create a mailbox first.'},{status:404});
  return NextResponse.json({allowFrom});
}
