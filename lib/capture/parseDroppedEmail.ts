export type DroppedEmail = {
  title: string;
  notes: string;
  messageUrl: string | null;
};

function clean(value: string): string {
  return value.replace(/\\r/g, '').replace(/[\\t ]+/g, ' ').trim();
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

export function parseDroppedEmail(data: DataTransfer): DroppedEmail | null {
  const plain = data.getData('text/plain') || '';
  const html = data.getData('text/html') || '';
  const uriList = data.getData('text/uri-list') || '';
  const raw = clean(plain || plainFromHtml(html));
  if (!raw && !html.trim() && !uriList.trim()) return null;

  const titleFromHtml = html.match(/<title[^>]*>([\\s\\S]*?)<\\/title>/i)?.[1];
  const subject = pickHeader(raw, ['Subject']) || (titleFromHtml ? clean(plainFromHtml(titleFromHtml)) : null);
  const sender = pickHeader(raw, ['From', 'Sender']);
  const sent = pickHeader(raw, ['Date', 'Sent']);
  const messageUrl = (uriList.split(/\\r?\\n/).find((line) => /^https?:\\/\\//i.test(line.trim())) || '').trim() ||
    (raw.match(/https?:\\/\\/[^\\s<>]+/i)?.[0] ?? null);
  const body = raw
    .replace(/^(?:From|Sender|To|Cc|Date|Sent|Subject|Reply-To)\\s*:[^\\n]*\\n?/gim, '')
    .replace(/https?:\\/\\/[^\\s<>]+/gi, '')
    .trim();
  const firstLine = body.split(/\\n/).map(clean).find(Boolean) || '';
  const title = clean(subject || (sender ? 'Email from ' + sender : firstLine) || 'Email');
  const excerpt = body.slice(0, 1800);
  const notes = [
    '[Email dropped into Today]',
    sender ? 'From: ' + sender : null,
    sent ? 'Date: ' + sent : null,
    excerpt ? 'Excerpt: ' + excerpt : null,
    messageUrl ? 'Message: ' + messageUrl : null,
  ].filter(Boolean).join('\\n');
  return { title: title.slice(0, 240), notes, messageUrl };
}
