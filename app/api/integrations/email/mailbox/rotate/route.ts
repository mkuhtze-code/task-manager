import { randomBytes } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
export const runtime='nodejs';
export async function POST(request:NextRequest) {
  const auth=await verifyUser(request);
  if(!auth.ok) return NextResponse.json({error:auth.error},{status:auth.status});
  const {error:deactivateError}=await supabaseAdmin.from('inbound_mailboxes').update({active:false,rotated_at:new Date().toISOString()}).eq('user_id',auth.userId).eq('active',true);
  if(deactivateError) return NextResponse.json({error:'Could not rotate mailbox.'},{status:500});
  for(let attempt=0;attempt<3;attempt++) {
    const local_part=randomBytes(8).toString('hex');
    const {data,error}=await supabaseAdmin.from('inbound_mailboxes').insert({user_id:auth.userId,local_part}).select('local_part').single();
    if(data) return NextResponse.json({address:local_part+'@'+(process.env.INBOUND_EMAIL_DOMAIN||'in.dokkit.space')},{status:201});
    if(error?.code!=='23505') break;
  }
  return NextResponse.json({error:'Could not issue a replacement mailbox.'},{status:500});
}
