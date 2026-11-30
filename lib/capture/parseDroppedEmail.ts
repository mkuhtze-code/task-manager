export type DroppedEmail = {
  title: string;
  notes: string;
  messageUrl: string | null;
  links: string[];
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

function splitHeaderBody(raw: string): { headers: string; body: string } {
  const match = /\r?\n\r?\n/.exec(raw);
  if (!match || match.index == null) return { headers: raw, body: '' };
  return { headers: raw.slice(0, match.index), body: raw.slice(match.index + match[0].length) };
}

function decodeQuotedPrintable(value: string, charset: string): string {
  const source = value.replace(/=\r?\n/g, '');
  const bytes: number[] = [];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '=' && /^[0-9a-f]{2}$/i.test(source.slice(index + 1, index + 3))) {
      bytes.push(parseInt(source.slice(index + 1, index + 3), 16));
      index += 2;
    } else {
      bytes.push(source.charCodeAt(index) & 255);
    }
  }
  try { return new TextDecoder(charset).decode(new Uint8Array(bytes)); }
  catch { return new TextDecoder().decode(new Uint8Array(bytes)); }
}

function decodeMimeHeader(value: string): string {
  return value.replace(/=\?([^?]+)\?([bq])\?([^?]+)\?=/gi, (_match, charset: string, encoding: string, payload: string) => {
    if (encoding.toLowerCase() === 'q') return decodeQuotedPrintable(payload.replace(/_/g, ' '), charset);
    try {
      const binary = atob(payload);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      return new TextDecoder(charset).decode(bytes);
    } catch {
      return payload;
    }
  });
}

function decodeMimePart(body: string, transfer: string, charset: string): string {
  if (transfer.toLowerCase() === 'base64') {
    try {
      const binary = atob(body.replace(/\s+/g, ''));
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      try { return new TextDecoder(charset).decode(bytes); }
      catch { return new TextDecoder().decode(bytes); }
    } catch { return body; }
  }
  if (transfer.toLowerCase() === 'quoted-printable') return decodeQuotedPrintable(body, charset);
  return body;
}

/** Extract the best human-readable body from a basic RFC822/MIME message. */
function extractRfc822(raw: string): { headers: string; plain: string; html: string } {
  const top = splitHeaderBody(raw);
  const unfoldedHeaders = top.headers.replace(/\r?\n[ \t]+/g, ' ');
  const contentType = unfoldedHeaders.match(/^Content-Type\s*:\s*([^\n]+)/im)?.[1] ?? 'text/plain';
  const boundary = contentType.match(/boundary\s*=\s*"?([^";]+)"?/i)?.[1];
  if (!boundary) {
    const transfer = unfoldedHeaders.match(/^Content-Transfer-Encoding\s*:\s*([^\n]+)/im)?.[1]?.trim() ?? '';
    const charset = contentType.match(/charset\s*=\s*"?([^";]+)"?/i)?.[1] ?? 'utf-8';
    const decoded = decodeMimePart(top.body, transfer, charset);
    return {
      headers: top.headers,
      plain: /^text\/html/i.test(contentType) ? '' : decoded,
      html: /^text\/html/i.test(contentType) ? decoded : '',
    };
  }

  const plainParts: string[] = [];
  const htmlParts: string[] = [];
  for (const part of top.body.split('--' + boundary)) {
    const trimmed = part.replace(/^\r?\n|\r?\n$/g, '').replace(/--$/, '').trim();
    if (!trimmed) continue;
    const split = splitHeaderBody(trimmed);
    const unfoldedPartHeaders = split.headers.replace(/\r?\n[ \t]+/g, ' ');
    const partType = unfoldedPartHeaders.match(/^Content-Type\s*:\s*([^;\n]+)/im)?.[1]?.trim().toLowerCase() ?? '';
    if (partType !== 'text/plain' && partType !== 'text/html') continue;
    const transfer = unfoldedPartHeaders.match(/^Content-Transfer-Encoding\s*:\s*([^\n]+)/im)?.[1]?.trim() ?? '';
    const charset = unfoldedPartHeaders.match(/^Content-Type[^\n]*charset\s*=\s*"?([^";]+)"?/im)?.[1] ?? 'utf-8';
    const decoded = decodeMimePart(split.body, transfer, charset);
    if (partType === 'text/plain') plainParts.push(decoded);
    else htmlParts.push(decoded);
  }
  return { headers: top.headers, plain: plainParts.join('\n'), html: htmlParts.join('\n') };
}

function pickHeader(text: string, names: string[]): string | null {
  for (const name of names) {
    const match = text.match(new RegExp('(?:^|\\n)\\s*' + name + '\\s*:\\s*([^\\n]+)', 'i'));
    if (match?.[1]) return clean(match[1]);
  }
  return null;
}

export function parseDroppedEmailText(input: { plain?: string; html?: string; uriList?: string }): DroppedEmail | null {
  let plain = (input.plain || '').slice(0, 100_000);
  let html = (input.html || '').slice(0, 100_000);
  const uriList = input.uriList || '';
  let headers = '';
  if (/^MIME-Version\s*:/im.test(plain) || /^Content-Type\s*:/im.test(plain)) {
    const parsed = extractRfc822(plain);
    headers = parsed.headers;
    plain = parsed.plain;
    html = html || parsed.html;
  }
  const raw = (plain || plainFromHtml(html)).replace(/\r/g, '').trim();
  if (!raw && !headers.trim() && !html.trim() && !uriList.trim()) return null;

  const titleFromHtml = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  const headerSource = (headers || raw).replace(/\r?\n[ \t]+/g, ' ');
  const subjectHeader = pickHeader(headerSource, ['Subject']);
  const subject = subjectHeader ? decodeMimeHeader(subjectHeader) : (titleFromHtml ? clean(plainFromHtml(titleFromHtml)) : null);
  const senderHeader = pickHeader(headerSource, ['From', 'Sender']);
  const sender = senderHeader ? decodeMimeHeader(senderHeader) : null;
  const sentAt = pickHeader(headerSource, ['Date', 'Sent']);
  const recipients = [sender, pickHeader(headerSource, ['To']), pickHeader(headerSource, ['Cc'])].filter((value): value is string => !!value).map(decodeMimeHeader);
  const attendees = [...new Set(recipients.flatMap((value) => value.split(/[;,]/).map((name) => clean(name)).filter(Boolean)))];
  const links = [...new Set([
    ...uriList.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^https?:\/\//i.test(line)),
    ...Array.from(raw.matchAll(/https?:\/\/[^\s<>]+/gi), (match) => match[0].replace(/[),.;]+$/, '')),
    ...Array.from(html.matchAll(/href\s*=\s*["'](https?:\/\/[^"']+)["']/gi), (match) => match[1]),
  ])].slice(0, 20);
  const messageUrl = links[0] ?? null;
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
    links.length ? 'Links:\\n' + links.join('\\n') : null,
  ].filter(Boolean).join('\n').slice(0, 20_000);
  const notes = [
    '[Email evidence]',
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    attendees.length ? 'Attendees: ' + attendees.join(', ') : null,
    body ? 'Body: ' + body.slice(0, 5000) : null,
    links.length ? 'Links: ' + links.join(', ') : null,
  ].filter(Boolean).join('\n');
  return { title: title.slice(0, 240), notes, messageUrl, links, subject, sender, sentAt, attendees, body: body.slice(0, 10_000), rawText };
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
  if (file && file.size <= 5_000_000) {
    const raw = await file.text();
    const parsed = parseDroppedEmailText({ plain: raw });
    if (parsed) return parsed;
  }
  return parseDroppedEmail(data);
}
