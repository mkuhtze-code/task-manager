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
  contentStatus: 'complete' | 'metadata_only';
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

type OutlookListMetadata = {
  sender: string | null;
  subject: string | null;
  received: string | null;
};

/** Outlook can expose a message-list row as TSV instead of the message itself. */
export function parseOutlookListRow(value: string): OutlookListMetadata | null {
  const lines = value.replace(/\r/g, '').split('\n').filter((line) => line.trim().length > 0);
  if (lines.length < 2) return null;
  const headerIndex = lines.findIndex((line) => {
    const cells = line.split('\t').map((cell) => cell.trim().toLocaleLowerCase());
    return cells.includes('from') && cells.includes('subject') &&
      cells.includes('received') && (cells.includes('size') || cells.includes('categories'));
  });
  if (headerIndex < 0 || !lines[headerIndex + 1]) return null;
  const headers = lines[headerIndex].split('\t').map((cell) => cell.trim().toLocaleLowerCase());
  const values = lines[headerIndex + 1].split('\t').map((cell) => cell.trim());
  const valueFor = (name: string) => {
    const index = headers.indexOf(name);
    return index >= 0 ? values[index] || null : null;
  };
  const sender = valueFor('from');
  const subject = valueFor('subject');
  const received = valueFor('received');
  if (!sender && !subject) return null;
  return { sender, subject, received };
}

export function parseOutlookListHtml(html: string): OutlookListMetadata | null {
  if (!html.trim()) return null;
  let rows: string[][];
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    rows = Array.from(doc.querySelectorAll('tr')).map((row) =>
      Array.from(row.querySelectorAll('th,td')).map((cell) => (cell.textContent ?? '').trim())
    );
  } else {
    const decode = (value: string) => value
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/&quot;/gi, '"')
      .replace(/&#39;|&apos;/gi, "'")
      .replace(/&lt;/gi, '<')
      .replace(/&gt;/gi, '>')
      .replace(/&#(\d+);/g, (_match, code: string) => String.fromCodePoint(Number(code)))
      .replace(/\s+/g, ' ')
      .trim();
    rows = Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), (row) =>
      Array.from(row[1].matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi), (cell) => decode(cell[1]))
    );
  }

  for (let index = 0; index < rows.length - 1; index += 1) {
    const headers = rows[index].map((cell) => cell.toLocaleLowerCase());
    const values = rows[index + 1];
    if (!headers.includes('from') || !headers.includes('subject') || !headers.includes('received') ||
        (!headers.includes('size') && !headers.includes('categories'))) continue;
    const valueFor = (name: string) => {
      const position = headers.indexOf(name);
      return position >= 0 ? values[position] || null : null;
    };
    const sender = valueFor('from');
    const subject = valueFor('subject');
    const received = valueFor('received');
    if (sender || subject) return { sender, subject, received };
  }
  return null;
}

function emailLinks(raw: string, html: string, uriList: string): string[] {
  return [...new Set([
    ...uriList.split(/\r?\n/).map((line) => line.trim()).filter((line) => /^https?:\/\//i.test(line)),
    ...Array.from(raw.matchAll(/https?:\/\/[^\s<>]+/gi), (match) => match[0].replace(/[),.;]+$/, '')),
    ...Array.from(html.matchAll(/href\s*=\s*["'](https?:\/\/[^"']+)["']/gi), (match) => match[1]),
  ])].slice(0, 20);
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

  const outlookRow = parseOutlookListRow(plain) ?? parseOutlookListHtml(html);
  if (outlookRow) {
    const links = emailLinks('', html, uriList);
    const rawText = [
      outlookRow.subject ? 'Subject: ' + outlookRow.subject : null,
      outlookRow.sender ? 'From: ' + outlookRow.sender : null,
      outlookRow.received ? 'Received: ' + outlookRow.received : null,
    ].filter(Boolean).join('\n');
    return {
      title: outlookRow.subject || 'Outlook email',
      notes: '[Email metadata only] The mail client supplied the message-list row, not the message body.',
      messageUrl: links[0] ?? null,
      links,
      subject: outlookRow.subject,
      sender: outlookRow.sender,
      sentAt: outlookRow.received,
      attendees: outlookRow.sender ? [outlookRow.sender] : [],
      body: '',
      rawText,
      contentStatus: 'metadata_only',
    };
  }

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
  const links = emailLinks(raw, html, uriList);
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
    links.length ? 'Links:\n' + links.join('\n') : null,
  ].filter(Boolean).join('\n').slice(0, 20_000);
  const notes = [
    '[Email evidence]',
    sender ? 'From: ' + sender : null,
    sentAt ? 'Date: ' + sentAt : null,
    attendees.length ? 'Attendees: ' + attendees.join(', ') : null,
    body ? 'Body: ' + body.slice(0, 5000) : null,
    links.length ? 'Links: ' + links.join(', ') : null,
  ].filter(Boolean).join('\n');
  return {
    title: title.slice(0, 240), notes, messageUrl: links[0] ?? null, links,
    subject, sender, sentAt, attendees, body: body.slice(0, 10_000), rawText,
    contentStatus: body.trim() ? 'complete' : 'metadata_only',
  };
}

/** Build Capture input from the message body first, with headers as context only. */
const POLITE_EMAIL_ACTION_VERB =
  /^(?:call|ring|phone|email|text|message|contact|check|inspect|fix|repair|send|write|quote|book|pay|finish|review|confirm|ask|tell|meet|visit|order|clean|measure|install|remove|replace|update|change|chase|follow\s*up|bill\s+out|bill|pick\s*up|pickup|grab|collect|fetch|get|buy|purchase|drop\s+off|dropoff|drop|deliver|take|leave|remind|schedule|go|head|drive|travel|walk|return)\b/i;

export function normalizePoliteEmailRequests(body: string): string {
  const normalized = body
    .replace(
      /(^|[.!?\n]\s*)(?:could|can|would)\s+you\s+(?:please\s+)?(?=(?:call|ring|phone|email|text|message|contact|check|inspect|fix|repair|send|write|quote|book|pay|finish|review|confirm|ask|tell|meet|visit|order|clean|measure|install|remove|replace|update|change|chase|follow\s*up|bill\s+out|bill|pick\s*up|pickup|grab|collect|fetch|get|buy|purchase|drop\s+off|dropoff|drop|deliver|take|leave|remind|schedule|go|head|drive|travel|walk|return)\b)/gi,
      '$1'
    )
    .replace(
      /(^|[.!?\n]\s*)please\s+(?=(?:call|ring|phone|email|text|message|contact|check|inspect|fix|repair|send|write|quote|book|pay|finish|review|confirm|ask|tell|meet|visit|order|clean|measure|install|remove|replace|update|change|chase|follow\s*up|bill\s+out|bill|pick\s*up|pickup|grab|collect|fetch|get|buy|purchase|drop\s+off|dropoff|drop|deliver|take|leave|remind|schedule|go|head|drive|travel|walk|return)\b)/gi,
      '$1'
    );
  return normalized.replace(/^(\s*(?:call|ring|phone|email|text|message|contact|check|inspect|fix|repair|send|write|quote|book|pay|finish|review|confirm|ask|tell|meet|visit|order|clean|measure|install|remove|replace|update|change|chase|follow\s*up|bill\s+out|bill|pick\s*up|pickup|grab|collect|fetch|get|buy|purchase|drop\s+off|dropoff|drop|deliver|take|leave|remind|schedule|go|head|drive|travel|walk|return)\b[^\n?]*)\?([ \t]*)$/gim, '$1$2').trim();
}

/** Build Capture input from the message body first, with email headers as context only. */
export function buildEmailCaptureInput(email: DroppedEmail, bodyOverride = email.body): string {
  const body = normalizePoliteEmailRequests(bodyOverride.trim());
  if (!body) return '';
  // Headers remain visible in the review surface, not as independent Capture
  // clauses. Clear polite imperatives become equivalent action-led statements
  // so semantic question safety does not mistake them for questions.
  return body.slice(0, 20_000);
}

export function parseDroppedEmail(data: DataTransfer): DroppedEmail | null {
  return parseDroppedEmailText({
    plain: data.getData('text/plain') || '',
    html: data.getData('text/html') || '',
    uriList: data.getData('text/uri-list') || '',
  });
}

export async function readDroppedEmailFile(file: File): Promise<DroppedEmail | null> {
  if (file.size <= 0 || file.size > 5_000_000) return null;
  const name = file.name.toLocaleLowerCase();
  const type = file.type.toLocaleLowerCase();
  if (name.endsWith('.eml') || type === 'message/rfc822') {
    return parseDroppedEmailText({ plain: await file.text() });
  }
  if (name.endsWith('.msg') || type === 'application/vnd.ms-outlook') {
    try {
      const input = await file.arrayBuffer();
      const { default: MsgReader } = await import('@npeersab/msgreader');
      if (!MsgReader.isMsgFile(input)) return null;
      const reader = new MsgReader(input);
      const info = reader.getFileData() as unknown as Record<string, unknown>;
    const html = reader.getHtmlBody() || '';
    const plainBody = typeof info.body === 'string' ? info.body : '';
    const body = plainBody.trim() || plainFromHtml(html).trim();
    const senderName = typeof info.senderName === 'string' ? info.senderName : '';
    const senderEmail = typeof info.senderSmtpAddress === 'string'
      ? info.senderSmtpAddress
      : typeof info.senderEmail === 'string' ? info.senderEmail : '';
    const sender = senderName && senderEmail ? senderName + ' <' + senderEmail + '>'
      : senderName || senderEmail || null;
    const subject = typeof info.subject === 'string' ? info.subject : null;
    const dateValue = info.deliverTime ?? info.clientSubmitTime ?? info.creationTime;
    const sentAt = dateValue instanceof Date ? dateValue.toISOString()
      : typeof dateValue === 'string' ? dateValue : null;
    const recipients = Array.isArray(info.recipients) ? info.recipients as Array<Record<string, unknown>> : [];
    const attendees = [...new Set([
      ...(sender ? [sender] : []),
      ...recipients.map((recipient) => {
        const name = typeof recipient.name === 'string' ? recipient.name : '';
        const email = typeof recipient.smtpAddress === 'string'
          ? recipient.smtpAddress
          : typeof recipient.email === 'string' ? recipient.email : '';
        return name && email ? name + ' <' + email + '>' : name || email;
      }).filter((value): value is string => !!value),
    ])];
    const links = emailLinks(body, html, '');
    const rawText = [
      subject ? 'Subject: ' + subject : null,
      sender ? 'From: ' + sender : null,
      sentAt ? 'Date: ' + sentAt : null,
      attendees.length ? 'To: ' + attendees.join(', ') : null,
      body || null,
      links.length ? 'Links:\n' + links.join('\n') : null,
    ].filter(Boolean).join('\n').slice(0, 20_000);
    return {
      title: subject || 'Outlook email',
      notes: ['[Email evidence]', sender ? 'From: ' + sender : null, sentAt ? 'Date: ' + sentAt : null, body ? 'Body: ' + body.slice(0, 5000) : null].filter(Boolean).join('\n'),
      messageUrl: links[0] ?? null,
      links,
      subject,
      sender,
      sentAt,
      attendees,
      body: body.slice(0, 10_000),
      rawText,
      contentStatus: body.trim() ? 'complete' : 'metadata_only',
      };
    } catch {
      return null;
    }
  }
  return null;
}

export async function readDroppedEmail(data: DataTransfer): Promise<DroppedEmail | null> {
  const file = Array.from(data.files ?? []).find((candidate) =>
    candidate.type.toLowerCase() === 'message/rfc822' ||
    candidate.type.toLowerCase() === 'application/vnd.ms-outlook' ||
    candidate.name.toLowerCase().endsWith('.eml') ||
    candidate.name.toLowerCase().endsWith('.msg')
  );
  if (file) {
    const parsed = await readDroppedEmailFile(file);
    if (parsed) return parsed;
  }
  return parseDroppedEmail(data);
}
