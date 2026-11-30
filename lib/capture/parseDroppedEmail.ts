export type DroppedEmail = {
  title: string;
  notes: string;
  messageUrl: string | null;
  subject: string | null;
  sender: string | null;
  sentAt: string | null;
  attendees: string[];
  body: string;
  rawText: string;
};

function clean(value: string): string {
  return value.replace(/\r/g, '').replace(/[\t ]+/g, ' ').trim();
}

function plainFromHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<[^>]*>/g, ' ');
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('script,style,head').forEach((node) => node.remove());
  return doc.body.textContent ?? '';
}

function pickHeader(text: string, names: string[]): string | null {
  for (const name of names) {
    const match = text.match(new RegExp('(?:^|\\n)\\s*' + name + '\\s*:\\s*([^\\n]+)', 'i'));
    if (match?.[1]) return clean(match[1]);
  }
  return null;
}

export function parseDroppedEmailText(input: { plain?: string; html?: string; uriList?: string }): DroppedEmail | null {
  const plain = input.plain || '';
  const html = input.html || '';
  const uriList = input.uriList || '';
  const raw = (plain || plainFromHtml(html)).replace(/\r/g, '').trim();
  if (!raw && !html.trim() && !uriList.trim()) return null;

  const titleFromHtml = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const subject = pickHeader(raw, ['Subject']) || (titleFromHtml ? clean(plainFromHtml(titleFromHtml)) : null);
  const sender = pickHeader(raw, ['From', 'Sender']);
  const sentAt = pickHeader(raw, ['Date', 'Sent']);
  const recipients = [pickHeader(raw, ['To']), pickHeader(raw, ['Cc'])].filter((value): value is string => !!value);
  const attendees = [...new Set(recipients.flatMap((value) => value.split(/[;,]/).map((name) => clean(name)).filter(Boolean)))];
  const messageUrl = (uriList.split(/\r?\n/).find((line) => /^https?:\/\//i.test(line.trim())) || '').trim() ||
    (raw.match(/https?:\/\/[^\s<>]+/i)?.[0] ?? null);
  const body = raw
    .replace(/^(?:From|Sender|To|Cc|Date|Sent|Subject|Reply-To|Message-ID)\s*:[^\n]*\n?/gim, '')
    .replace(/^--+\s*Original Message\s*--+$/gim, '')
    .replace(/https?:\/\/[^\s<>]+/gi, '')
    .trim();
  const firstLine = body.split(/\n/).map(clean).find(Boolean) || '';
  const title = clean(subject || (sender ? 'Email from ' + sender : firstLine) || 'Email');
  const rawText = [
    subject ? 'Subject: ' + subject : null,
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    attendees.length ? 'To: ' + attendees.join(', ') : null,
    body || null,
    messageUrl ? 'Message link: ' + messageUrl : null,
  ].filter(Boolean).join('\n').slice(0, 20_000);
  const notes = [
    '[Email evidence]',
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    attendees.length ? 'Attendees: ' + attendees.join(', ') : null,
    body ? 'Body: ' + body.slice(0, 5000) : null,
    messageUrl ? 'Message: ' + messageUrl : null,
  ].filter(Boolean).join('\n');
  return { title: title.slice(0, 240), notes, messageUrl, subject, sender, sentAt, attendees, body: body.slice(0, 10_000), rawText };
}

export function parseDroppedEmail(data: DataTransfer): DroppedEmail | null {
  return parseDroppedEmailText({
    plain: data.getData('text/plain') || '',
    html: data.getData('text/html') || '',
    uriList: data.getData('text/uri-list') || '',
  });
}

export async function readDroppedEmail(data: DataTransfer): Promise<DroppedEmail | null> {
  const file = Array.from(data.files ?? []).find((candidate) =>
    candidate.type.toLowerCase() === 'message/rfc822' || candidate.name.toLowerCase().endsWith('.eml')
  );
  if (file) {
    const raw = await file.text();
    const parsed = parseDroppedEmailText({ plain: raw });
    if (parsed) return parsed;
  }
  return parseDroppedEmail(data);
}
