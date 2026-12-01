import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
export const runtime = 'nodejs';
const DOMAIN = (process.env.INBOUND_EMAIL_DOMAIN || 'in.dokkit.space').toLowerCase();
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCAL_PART = /^(?=.{1,30}$)[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;
const RESERVED = new Set(['admin','abuse','billing','help','info','mail','mailer-daemon','noreply','no-reply','postmaster','root','security','support','webmaster']);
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
  let body: { localPart?: unknown } = {};
  try { body = await request.json(); } catch { return NextResponse.json({error:'Invalid JSON body.'},{status:400}); }
  const requested = body.localPart === undefined ? '' : typeof body.localPart === 'string' ? body.localPart.trim().toLowerCase() : null;
  if (requested === null) return NextResponse.json({error:'Address name must be text.'},{status:400});
  if (requested && (!LOCAL_PART.test(requested) || RESERVED.has(requested))) {
    return NextResponse.json({error:'Use 1–30 letters, numbers, dots or hyphens; do not use a reserved address.'},{status:400});
  }
  const {data:existing}=await supabaseAdmin.from('inbound_mailboxes').select('local_part').eq('user_id',auth.userId).eq('active',true).maybeSingle();
  if(existing) return NextResponse.json({address:existing.local_part+'@'+DOMAIN});
  for(let attempt=0;attempt<(requested ? 1 : 3);attempt++) {
    const local_part = requested || newLocalPart();
    const {data,error}=await supabaseAdmin.from('inbound_mailboxes').insert({user_id:auth.userId,local_part}).select('local_part').single();
    if(data) return NextResponse.json({address:data.local_part+'@'+DOMAIN},{status:201});
    if(error?.code==='23505' && requested) return NextResponse.json({error:'That Dokkit address is already in use. Choose another name.'},{status:409});
    if(error?.code!=='23505') break;
  }
  return NextResponse.json({error:'Could not create an inbound mailbox.'},{status:500});
}

export async function PATCH(request: NextRequest) {
  const auth=await verifyUser(request);
  if(!auth.ok) return NextResponse.json({error:auth.error},{status:auth.status});
  let body: {allowFrom?:unknown; localPart?:unknown}; try {body=await request.json();} catch {return NextResponse.json({error:'Invalid JSON body.'},{status:400});}
  const hasAllowFrom = Object.prototype.hasOwnProperty.call(body, 'allowFrom');
  const hasLocalPart = Object.prototype.hasOwnProperty.call(body, 'localPart');
  if (!hasAllowFrom && !hasLocalPart) return NextResponse.json({error:'Provide allowFrom or localPart.'},{status:400});
  if(hasAllowFrom && body.allowFrom!==null && (!Array.isArray(body.allowFrom) || body.allowFrom.length===0 || body.allowFrom.some((v)=>typeof v!=='string'||!EMAIL.test(v.trim())))) {
    return NextResponse.json({error:'allowFrom must be null or a non-empty list of valid email addresses.'},{status:400});
  }
  let localPart: string | undefined;
  if (hasLocalPart) {
    if (typeof body.localPart !== 'string') return NextResponse.json({error:'Address name must be text.'},{status:400});
    localPart = body.localPart.trim().toLowerCase();
    if (!LOCAL_PART.test(localPart) || RESERVED.has(localPart)) return NextResponse.json({error:'Use 1–30 letters, numbers, dots or hyphens; do not use a reserved address.'},{status:400});
  }
  const update: { allow_from?: string[] | null; local_part?: string } = {};
  if (hasAllowFrom) update.allow_from = body.allowFrom===null ? null : (body.allowFrom as string[]).map(v=>v.trim().toLowerCase());
  if (localPart) update.local_part = localPart;
  const {data,error}=await supabaseAdmin.from('inbound_mailboxes').update(update).eq('user_id',auth.userId).eq('active',true).select('local_part,allow_from').maybeSingle();
  if(error?.code === '23505') return NextResponse.json({error:'That Dokkit address is already in use. Choose another name.'},{status:409});
  if(error) return NextResponse.json({error:'Could not update mailbox settings.'},{status:500});
  if(!data) return NextResponse.json({error:'Create a mailbox first.'},{status:404});
  return NextResponse.json({allowFrom:data.allow_from,address:data.local_part+'@'+DOMAIN,localPart:data.local_part});
}
