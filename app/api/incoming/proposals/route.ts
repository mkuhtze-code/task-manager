import { NextRequest, NextResponse } from 'next/server';
import { verifyUser } from '@/lib/verifyUser';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { INBOUND_ATTACHMENT_BUCKET } from '@/lib/integrations/inboundEmailAttachments';
import { parseInboundEmail } from '@/lib/integrations/inboundEmailContent';

export const runtime = 'nodejs';

async function withAttachmentLinks(rows: any[]) {
  return Promise.all(rows.map(async (row) => {
    const { data } = await supabaseAdmin.storage.from(INBOUND_ATTACHMENT_BUCKET)
      .createSignedUrl(row.storage_path, 3600, { download: row.content_type === 'text/html' ? row.filename : false });
    return {
      id: row.id,
      filename: row.filename,
      content_type: row.content_type,
      size_bytes: row.size_bytes,
      extraction_status: row.extraction_status,
      extracted_text: row.extracted_text,
      url: data?.signedUrl ?? null,
    };
  }));
}

export async function GET(request: NextRequest) {
  const auth = await verifyUser(request);
  if (!auth.ok) return NextResponse.json({ error: auth.error }, { status: auth.status });

  const summaryOnly = request.nextUrl.searchParams.get('summary') === '1';
  if (summaryOnly) {
    const { data, error } = await supabaseAdmin
      .from('integration_proposals')
      .select('proposals')
      .eq('user_id', auth.userId)
      .in('status', ['needs_review', 'approved'])
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .limit(50);

    if (error) {
      console.error('[incoming] summary load failed', error.message);
      return NextResponse.json({ error: 'Could not load incoming work.' }, { status: 500 });
    }

    const count = (data ?? []).reduce((sum, batch) => {
      const proposals = Array.isArray(batch.proposals) ? batch.proposals : [];
      return sum + proposals.filter((proposal) => {
        if (!proposal || typeof proposal !== 'object' || Array.isArray(proposal)) return false;
        const status = (proposal as { status?: unknown }).status;
        return status !== 'created' && status !== 'excluded';
      }).length;
    }, 0);
    return NextResponse.json({ count });
  }

  const { data, error } = await supabaseAdmin
    .from('integration_proposals')
    .select('id,source,raw_text,proposals,status,created_at,expires_at,approved_at,updated_at')
    .eq('user_id', auth.userId)
    .in('status', ['needs_review', 'approved'])
    .gt('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(50);

  if (error) {
    console.error('[incoming] queue load failed', error.message);
    return NextResponse.json({ error: 'Could not load incoming work.' }, { status: 500 });
  }

  const batches = data ?? [];
  const ids = batches.map((batch) => batch.id);
  const [linkedResult, informationalResult] = await Promise.all([
    ids.length
      ? supabaseAdmin.from('inbound_messages')
          .select('id,proposal_batch_id,from_address,subject,body_text,received_at,status,error')
          .eq('user_id', auth.userId).in('proposal_batch_id', ids)
      : Promise.resolve({ data: [], error: null }),
    supabaseAdmin.from('inbound_messages')
      .select('id,proposal_batch_id,from_address,subject,body_text,received_at,status,error')
      .eq('user_id', auth.userId).eq('status', 'informational')
      .order('received_at', { ascending: false }).limit(50),
  ]);
  if (linkedResult.error || informationalResult.error) {
    return NextResponse.json({ error: 'Could not load incoming email context.' }, { status: 500 });
  }

  const messages = [...(linkedResult.data ?? []), ...(informationalResult.data ?? [])];
  const messageIds = [...new Set(messages.map((row) => row.id))];
  const { data: attachmentRows, error: attachmentError } = messageIds.length
    ? await supabaseAdmin.from('inbound_email_attachments')
        .select('id,inbound_message_id,filename,content_type,size_bytes,storage_path,extraction_status,extracted_text')
        .eq('user_id', auth.userId).in('inbound_message_id', messageIds)
        .order('created_at', { ascending: true })
    : { data: [], error: null };
  if (attachmentError) return NextResponse.json({ error: 'Could not load inbound attachments.' }, { status: 500 });

  const attachmentsByMessage = new Map<string, any[]>();
  for (const row of attachmentRows ?? []) {
    const list = attachmentsByMessage.get(row.inbound_message_id) ?? [];
    list.push(row);
    attachmentsByMessage.set(row.inbound_message_id, list);
  }
  const messagesWithAttachments = await Promise.all(messages.map(async (message) => {
    const parsed = parseInboundEmail({
      subject: message.subject ?? '',
      from: message.from_address ?? '',
      receivedAt: message.received_at ?? null,
      text: message.body_text ?? '',
    });
    return {
      ...message,
      email_title: parsed.title,
      email_summary: parsed.summary,
      email_body: parsed.readableBody,
      attachments: await withAttachmentLinks(attachmentsByMessage.get(message.id) ?? []),
    };
  }));
  const emailByBatch = new Map<string, (typeof messagesWithAttachments)[number]>(
    messagesWithAttachments
      .filter((row) => typeof row.proposal_batch_id === 'string')
      .map((row) => [row.proposal_batch_id as string, row] as const),
  );
  const informationalEmails = messagesWithAttachments.filter((row) => row.status === 'informational');

  return NextResponse.json({
    proposals: batches.map((batch) => ({ ...batch, email: emailByBatch.get(batch.id) ?? null })),
    informationalEmails,
  });
}
