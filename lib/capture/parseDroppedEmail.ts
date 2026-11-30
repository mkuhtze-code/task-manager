export type DroppedEmailKind = 'task' | 'meeting' | 'job';

export type DroppedEmail = {
  title: string;
  notes: string;
  messageUrl: string | null;
  subject: string;
  sender: string | null;
  sentAt: string | null;
  recipients: string[];
  attendees: string[];
  body: string;
  captureText: string;
  suggestedKind: DroppedEmailKind;
  jobName: string;
  clientName: string;
  locationHint: string | null;
};

function clean(value: string): string {
  return value.replace(/\r/g, '').replace(/[\t ]+/g, ' ').trim();
}

function plainFromHtml(html: string): string {
  if (typeof DOMParser === 'undefined') return html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]*>/gi, ' ');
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

function unfoldHeaders(value: string): string {
  return value.replace(/\r?\n[ \t]+/g, ' ').replace(/\r/g, '');
}

function decodeQuotedPrintable(value: string): string {
  const normalized = value.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let i = 0; i < normalized.length; i += 1) {
    if (normalized[i] === '=' && /^[0-9a-f]{2}$/i.test(normalized.slice(i + 1, i + 3))) {
      bytes.push(parseInt(normalized.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = normalized.charCodeAt(i);
      if (code <= 0x7f) bytes.push(code);
      else bytes.push(...new TextEncoder().encode(normalized[i]));
    }
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(new Uint8Array(bytes));
}

function decodeBase64(value: string): string {
  const compact = value.replace(/\s+/g, '');
  try {
    const binary = atob(compact);
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  } catch {
    return value;
  }
}

function parseMimeMessage(raw: string): { headers: string; body: string; calendar: string } {
  const split = raw.match(/\r?\n\r?\n/);
  if (!split || split.index == null) return { headers: raw, body: '', calendar: '' };
  const headers = unfoldHeaders(raw.slice(0, split.index));
  const body = raw.slice(split.index + split[0].length);
  const contentType = pickHeader(headers, ['Content-Type']) ?? '';
  const boundary = contentType.match(/boundary="?([^";]+)"?/i)?.[1];
  const escapedBoundary = boundary?.replace(/[|\\{}()[\]^$+*?.-]/g, '\\$&');
  const parts = escapedBoundary
    ? body.split(new RegExp('--' + escapedBoundary + '(?:--)?\\s*'))
    : [body];
  let plain = '';
  let html = '';
  let calendar = '';
  for (const part of parts) {
    const match = part.match(/\r?\n\r?\n/);
    if (!match || match.index == null) continue;
    const partHeaders = unfoldHeaders(part.slice(0, match.index));
    let partBody = part.slice(match.index + match[0].length).replace(/\r?\n--$/, '').trim();
    const transfer = (pickHeader(partHeaders, ['Content-Transfer-Encoding']) ?? '').toLowerCase();
    if (transfer === 'base64') partBody = decodeBase64(partBody);
    else if (transfer === 'quoted-printable') partBody = decodeQuotedPrintable(partBody);
    const type = (pickHeader(partHeaders, ['Content-Type']) ?? '').toLowerCase();
    if (type.includes('text/calendar')) calendar = partBody;
    else if (type.includes('text/plain') && !plain) plain = partBody;
    else if (type.includes('text/html') && !html) html = partBody;
  }
  return {
    headers,
    body: plain || (html ? plainFromHtml(html) : plainFromHtml(body)),
    calendar,
  };
}

function extractAttendees(calendar: string, headers: string): string[] {
  const fromCalendar = [...calendar.matchAll(/^ATTENDEE[^:]*?(?:CN="?([^";:]+)"?)?[^:]*:mailto:([^\r\n]+)/gim)]
    .map((match) => clean(match[1] || match[2] || ''))
    .filter(Boolean);
  const fromHeaders = [pickHeader(headers, ['To']), pickHeader(headers, ['Cc'])]
    .filter((value): value is string => !!value)
    .flatMap((value) => value.split(/[,;]/).map(clean))
    .filter(Boolean);
  return [...new Set([...fromCalendar, ...fromHeaders])];
}

function inferEmailKind(subject: string, body: string, calendar: string): DroppedEmailKind {
  const source = (subject + '\\n' + body).toLocaleLowerCase();
  if (/begin:vcalendar|text\\/calendar/i.test(calendar) ||
      /\\b(?:meeting invitation|calendar invite|appointment confirmation|meeting request|site meeting|invite you to a meeting)\\b/i.test(source)) {
    return 'meeting';
  }
  if (/\\b(?:work order|new job|job number|scope of works|project brief|site works|quote request|request for quotation|purchase order|contract award)\\b/i.test(source)) {
    return 'job';
  }
  return 'task';
}

function senderDisplayName(sender: string | null): string {
  if (!sender) return '';
  const display = sender.match(/^\\s*([^<]+?)\\s*</)?.[1];
  return clean((display || sender).replace(/^["']|["']$/g, ''));
}

function extractEmailLocation(body: string): string | null {
  const match = body.match(/(?:site|work|job|delivery)?\\s*(?:address|location)\\s*[:：-]\\s*([^\\r\\n]{5,180})/i);
  return match ? clean(match[1]) : null;
}

function buildEmail(headers: string, body: string, messageUrl: string | null, calendar = ''): DroppedEmail {
  const subject = pickHeader(headers, ['Subject']) || 'Email';
  const sender = pickHeader(headers, ['From', 'Sender']);
  const sentAt = pickHeader(headers, ['Date', 'Sent']);
  const recipients = [pickHeader(headers, ['To']), pickHeader(headers, ['Cc'])]
    .filter((value): value is string => !!value)
    .flatMap((value) => value.split(/[,;]/).map(clean))
    .filter(Boolean);
  const attendees = extractAttendees(calendar, headers);
  const suggestedKind = inferEmailKind(subject, body, calendar);
  const clientName = senderDisplayName(sender);
  const locationHint = extractEmailLocation(body);
  const jobName = clean(subject.replace(/^(?:work order|job|project|purchase order)\\s*[:#-]\\s*/i, '')) || subject;
  const safeBody = clean(body).slice(0, 12000);
  const title = clean(subject).slice(0, 240);
  const captureText = [
    'Email intake — review before adding.',
    'Subject: ' + title,
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    recipients.length ? 'To/Cc: ' + recipients.join('; ') : null,
    attendees.length ? 'Attendees: ' + attendees.join('; ') : null,
    safeBody ? 'Body:\n' + safeBody : null,
    messageUrl ? 'Message URL: ' + messageUrl : null,
  ].filter(Boolean).join('\n');
  const notes = [
    '[Email evidence]',
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    recipients.length ? 'Recipients: ' + recipients.join('; ') : null,
    attendees.length ? 'Attendees: ' + attendees.join('; ') : null,
    safeBody ? 'Body: ' + safeBody.slice(0, 1800) : null,
    messageUrl ? 'Message: ' + messageUrl : null,
  ].filter(Boolean).join('\n');
  return { title, notes, messageUrl, subject: title, sender, sentAt, recipients, attendees, body: safeBody, captureText, suggestedKind, jobName, clientName, locationHint };
}

export function parseDroppedEmail(data: DataTransfer): DroppedEmail | null {
  const plain = data.getData('text/plain') || '';
  const html = data.getData('text/html') || '';
  const uriList = data.getData('text/uri-list') || '';
  const raw = (plain || plainFromHtml(html)).replace(/\r/g, '').trim();
  if (!raw && !html.trim() && !uriList.trim()) return null;

  const titleFromHtml = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const subject = pickHeader(raw, ['Subject']) || (titleFromHtml ? clean(plainFromHtml(titleFromHtml)) : null);
  const sender = pickHeader(raw, ['From', 'Sender']);
  const sentAt = pickHeader(raw, ['Date', 'Sent']);
  const to = pickHeader(raw, ['To']);
  const cc = pickHeader(raw, ['Cc']);
  const messageUrl = (uriList.split(/\r?\n/).find((line) => /^https?:\/\//i.test(line.trim())) || '').trim() ||
    (raw.match(/https?:\/\/[^\s<>]+/i)?.[0] ?? null);
  const body = raw
    .replace(/^(?:From|Sender|To|Cc|Date|Sent|Subject|Reply-To) *:[^\n]*\n?/gim, '')
    .replace(/https?:\/\/[^\s<>]+/gi, '')
    .trim();
  const headers = [
    subject ? 'Subject: ' + subject : null,
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    to ? 'To: ' + to : null,
    cc ? 'Cc: ' + cc : null,
  ].filter(Boolean).join('\n');
  return buildEmail(headers, body, messageUrl);
}

/** Accept native .eml/message-rfc822 drags as well as text/HTML/URI drags. */
export async function parseDroppedEmailTransfer(data: DataTransfer): Promise<DroppedEmail | null> {
  const files = Array.from(data.files ?? []);
  const eml = files.find((file) =>
    file.type.toLowerCase() === 'message/rfc822' || /\.eml$/i.test(file.name)
  );
  if (eml) {
    if (eml.size > 2 * 1024 * 1024) return null;
    const raw = await eml.text();
    const parsed = parseMimeMessage(raw);
    const messageUrl = raw.match(/https?:\/\/[^\s<>]+/i)?.[0] ?? null;
    return buildEmail(parsed.headers, parsed.body, messageUrl, parsed.calendar);
  }
  return parseDroppedEmail(data);
}
