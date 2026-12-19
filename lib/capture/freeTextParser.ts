/**
 * General free-text action clause parser for Capture.
 *
 * Replaces the old closed-verb list plus phrase patches with four parts:
 * 1. Clause frames ("I need to", "can you please", "remind me to", "X asked me to").
 * 2. A verb lexicon expanded by English morphology (base, third person, past,
 *    continuous) and an irregular map, plus common NZ/trade phrasal verbs.
 * 3. Idiom and nominalisation frames ("give Ben a bell", "the flashing needs
 *    fixing", "get the quote sorted", "have a look at").
 * 4. Comprehension gates for negation, questions, speculation and completed
 *    work. These gates stay strict and are never loosened to raise numbers.
 *
 * Every result is a reviewable proposal draft. It never blocks Capture and
 * never asks a question. If no clause is clear, the raw-draft fallback keeps
 * the owner's words.
 */

import { findNzDateTimes, stripNzTemporalPhrases, type NzTemporalMention } from './nzDateTime';

export type ParsedFreeAction = {
  /** Original clause text. */
  sourceText: string;
  /** Imperative title derived from the clause, temporal phrases removed. */
  summary: string;
  actionVerb: string;
  objectText: string;
  temporalMentions: NzTemporalMention[];
  /** Date requested by the owner, or null when the words are vague. */
  requestedDate: string | null;
  requestedTime: string | null;
  temporalRaw: string | null;
  confidence: number;
};

const BASE_VERBS = [
  // communication and admin
  'call', 'ring', 'phone', 'email', 'mail', 'message', 'text', 'reply', 'respond', 'forward',
  'send', 'post', 'write', 'draft', 'type', 'print', 'copy', 'scan', 'file', 'record', 'note',
  'ask', 'tell', 'confirm', 'book', 'reschedule', 'schedule', 'arrange', 'organise', 'organize',
  'plan', 'prepare', 'review', 'check', 'inspect', 'measure', 'quote', 'invoice', 'bill', 'charge',
  'pay', 'refund', 'chase', 'follow', 'remind', 'update', 'revise', 'edit', 'finish', 'complete',
  'submit', 'approve', 'sign', 'lodge', 'apply', 'renew', 'cancel', 'order', 'purchase', 'buy',
  'request', 'provide', 'supply', 'issue', 'sort', 'resolve', 'settle', 'reconcile', 'claim',
  // trades and site work
  'build', 'make', 'fix', 'repair', 'replace', 'install', 'service', 'maintain', 'clean', 'wash',
  'clear', 'remove', 'strip', 'sweep', 'vacuum', 'paint', 'prime', 'sand', 'seal', 'silicone',
  'caulk', 'grout', 'tile', 'plumb', 'wire', 'dig', 'trench', 'pour', 'concrete', 'frame', 'roof',
  'flash', 'reflash', 'wrap', 'clad', 'gib', 'plaster', 'level', 'pack', 'load', 'unload', 'lift',
  'carry', 'move', 'shift', 'stack', 'strap', 'tarp', 'cover', 'tie', 'cut', 'drill', 'screw',
  'nail', 'bolt', 'weld', 'grind', 'saw', 'plane', 'clamp', 'glue', 'fit', 'hang', 'mount',
  'assemble', 'dismantle', 'demolish', 'rip', 'pry', 'lever', 'jack', 'brace', 'prop', 'shore',
  'drain', 'flush', 'pressure', 'test', 'certify', 'tag', 'label', 'mark', 'photograph', 'photo',
  'video', 'upload', 'download', 'backup', 'log', 'track', 'time',
  // movement and collection
  'go', 'head', 'drive', 'travel', 'visit', 'stop', 'swing', 'drop', 'pick', 'collect', 'fetch',
  'grab', 'deliver', 'return', 'bring', 'take', 'get', 'carry', 'haul', 'tow', 'cart', 'dump',
  'hire', 'rent', 'park', 'fuel', 'fill', 'charge', 'attend', 'meet', 'see', 'catch', 'leave',
  'arrive', 'depart', 'walk', 'run', 'ride', 'fly', 'sail', 'wait',
  // thinking and decisions
  'decide', 'choose', 'work', 'calculate', 'estimate', 'price', 'cost', 'budget', 'check', 'verify',
  'research', 'find', 'search', 'look', 'suss', 'figure', 'solve', 'discuss', 'talk', 'speak',
  'explain', 'present', 'show', 'teach', 'train', 'learn', 'read', 'watch', 'listen',
  // NZ / conversational action verbs
  'shout', 'buzz', 'bell', 'ping', 'touch', 'catch', 'hunt', 'hound', 'duck', 'whip', 'chuck',
  'shoot', 'knock', 'bung', 'swap', 'return', 'sort', 'tidy', 'declutter', 'spray', 'weed', 'mow',
  'prune', 'trim', 'hedge', 'plant', 'water', 'feed', 'walk', 'groom', 'scrub', 'polish', 'oil',
  'lubricate', 'adjust', 'tune', 'calibrate', 'program', 'set', 'configure', 'reset', 'replace',
  'solder', 'crimp', 'terminate', 'trace', 'locate', 'expose', 'open', 'close', 'lock', 'unlock',
  'secure', 'fasten', 'release', 'loosen', 'tighten', 'extend', 'shorten', 'widen', 'narrow',
];

const IRREGULAR: Record<string, string> = {
  sent: 'send', spent: 'spend', paid: 'pay', said: 'say', told: 'tell', sold: 'sell',
  bought: 'buy', brought: 'bring', built: 'build', made: 'make', got: 'get', gotten: 'get',
  went: 'go', gone: 'go', did: 'do', done: 'do', had: 'have', left: 'leave', kept: 'keep',
  met: 'meet', spoke: 'speak', spoken: 'speak', wrote: 'write', written: 'write', took: 'take',
  taken: 'take', gave: 'give', given: 'give', drove: 'drive', driven: 'drive', ran: 'run',
  came: 'come', saw: 'see', seen: 'see', found: 'find', thought: 'think', caught: 'catch',
  taught: 'teach', put: 'put', cut: 'cut', set: 'set', read: 'read', rang: 'ring', rung: 'ring',
  heard: 'hear', held: 'hold', stood: 'stand', sat: 'sit', fell: 'fall', fallen: 'fall',
  felt: 'feel', lost: 'lose', won: 'win', drew: 'draw', drawn: 'draw', flew: 'fly', flown: 'fly',
  shipped: 'ship', swept: 'sweep', dug: 'dig', stuck: 'stick', struck: 'strike', hung: 'hang',
  fed: 'feed', led: 'lead', laid: 'lay', lain: 'lie', lit: 'light', rebuilt: 'rebuild',
  rewrote: 'rewrite', redid: 'redo', resupplied: 'resupply', underspent: 'underspend',
};

const VERB_STEMS: Record<string, string> = {};
function addStem(form: string, base: string): void {
  if (form && !VERB_STEMS[form]) VERB_STEMS[form] = base;
}
for (const base of BASE_VERBS) {
  addStem(base, base);
  // third person singular
  let third: string;
  if (/[^aeiou]y$/.test(base)) third = base.slice(0, -1) + 'ies';
  else if (/(?:s|x|z|ch|sh|o)$/.test(base)) third = base + 'es';
  else third = base + 's';
  addStem(third, base);
  // past / participle
  let past: string;
  if (/e$/.test(base)) past = base + 'd';
  else if (/[^aeiou]y$/.test(base)) past = base.slice(0, -1) + 'ied';
  else if (/^[a-z]*[^aeiou][aeiou][ptbgkdnm]$/.test(base) && base.length <= 4) past = base + base.slice(-1) + 'ed';
  else past = base + 'ed';
  addStem(past, base);
  // continuous
  let ing: string;
  if (/ie$/.test(base)) ing = base.slice(0, -2) + 'ying';
  else if (/[^e]e$/.test(base)) ing = base.slice(0, -1) + 'ing';
  else if (/^[a-z]*[^aeiou][aeiou][ptbgkdnm]$/.test(base) && base.length <= 4) ing = base + base.slice(-1) + 'ing';
  else ing = base + 'ing';
  addStem(ing, base);
}
for (const [form, base] of Object.entries(IRREGULAR)) addStem(form, base);

const BASE_SET = new Set(BASE_VERBS);
const BASE_VERB_PATTERN = [...new Set(BASE_VERBS)]
  .sort((a, b) => b.length - a.length)
  .map((verb) => verb.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  .join('|');

/** Base action verb for an inflected verb token, or null. */
export function baseActionVerb(token: string): string | null {
  const clean = token.toLocaleLowerCase().replace(/^[^a-z]+|[^a-z]+$/gi, '');
  if (!clean) return null;
  if (BASE_SET.has(clean)) return clean;
  return VERB_STEMS[clean] ?? null;
}

const NON_VERB_STARTS = new Set([
  'i', 'we', 'you', 'he', 'she', 'they', 'it', 'there', 'here', 'this', 'that', 'these', 'those',
  'the', 'a', 'an', 'my', 'our', 'your', 'his', 'her', 'their', 'its', 'some', 'any', 'all', 'no',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'do', 'does', 'did', 'have', 'has', 'had',
  'can', 'could', 'would', 'should', 'will', 'shall', 'may', 'might', 'must', 'let', 'lets',
  'what', 'why', 'when', 'where', 'who', 'how', 'which', 'if', 'unless', 'because', 'but', 'and',
  'or', 'so', 'then', 'than', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'onto',
  'to', 'with', 'without', 'about', 'after', 'before', 'over', 'under', 'up', 'down', 'out', 'off',
  'today', 'tomorrow', 'tonight', 'yesterday', 'monday', 'tuesday', 'wednesday', 'thursday',
  'friday', 'saturday', 'sunday', 'next', 'last', 'this', 'morning', 'afternoon', 'evening',
  'maybe', 'perhaps', 'possibly', 'probably', 'just', 'also', 'then', 'now', 'still', 'already',
  'whether', 'either', 'neither', 'nor',
  'not', 'never', 'please', 'thanks', 'thank', 'hi', 'hello', 'hey', 'fyi', 'regards', 'cheers',
]);

const LEAD_FILLERS = /^(?:(?:um+|uh+|er+|ah+|oh+|yeah+|ok(?:ay)?|right|well|so|and|then|also|now|just|basically|actually|anyway|like|hmm+|final\s+thing|just\s+to\s+be\s+clear|quick\s+one|one\s+more\s+thing|last\s+thing|oh\s+and|and\s+also|plus|then\s+also|after\s+that|no\s+wait)\b[\s,:;\-–—]*)+/i;

type Frame = { frame: 'strong' | 'imperative' | 'none'; text: string; };

function stripFrame(input: string): Frame {
  let out = input.trim();
  let strong = false;
  let changed = true;
  let guard = 0;
  while (changed && guard < 8) {
    changed = false;
    guard += 1;
    const before = out;
    out = out.replace(LEAD_FILLERS, '').trim();
    if (out !== before) changed = true;

    // "don't forget to call" / "remember to call" are positive reminders.
    const positiveReminder = out.match(/^(?:don'?t\s+forget|do\s+not\s+forget|remember|be\s+sure|make\s+sure(?:\s+you)?|make\s+a\s+note)\s+to\s+/i);
    if (positiveReminder) {
      out = out.slice(positiveReminder[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const transitiveFrame = out.match(/^(?:(?:i|we|you|they|he|she)\s+)?(?:really\s+)?(?:need|needs|have|has|got|gotta|want|wants|ought)\s+(?:me\s+|us\s+|you\s+)?to\s+/i);
    if (transitiveFrame) {
      out = out.slice(transitiveFrame[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const personRequest = out.match(/^(?:(?:i|we)\s+(?:need|want|would\s+like|'d\s+like|’d\s+like)\s+(?:you|someone)\s+to|[A-Za-z][\p{L}'’-]*(?:\s+[a-z][\p{L}'’-]*){0,2}\s+(?:asked|told|wants|needs|reminded)\s+me\s+to)\s+/iu);
    if (personRequest) {
      out = out.slice(personRequest[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const polite = out.match(/^(?:can|could|would|will)\s+(?:you|we|someone)\s+(?:please\s+|just\s+)?/i);
    if (polite) {
      out = out.slice(polite[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const please = out.match(/^(?:please|kindly|go\s+ahead\s+and|you\s+should|you\s+need\s+to|you\s+must|you\s+have\s+to|you\s+gotta|let'?s|lets|let\s+me)\s+/i);
    if (please) {
      out = out.slice(please[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const firstPerson = out.match(/^(?:i|we)(?:'m|’m|'re|’re|\s+am|\s+are)?\s+(?:(?:really|just|also|still|probably)\s+)?(?:need\s+to|needs\s+to|have\s+to|has\s+to|had\s+to|got\s+to|gotta|should|must|will|'ll|’ll|shall|am\s+going\s+to|are\s+going\s+to|'m\s+going\s+to|’m\s+going\s+to|'re\s+going\s+to|’re\s+going\s+to|going\s+to|want\s+to|wanna)\s+/i);
    if (firstPerson) {
      out = out.slice(firstPerson[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const bareObligation = out.match(/^(?:gotta|need\s+to|needs\s+to|have\s+to|has\s+to|got\s+to|had\s+to|must|should)\s+/i);
    if (bareObligation) {
      out = out.slice(bareObligation[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    // "Remind me to call Ben" -> "call Ben". "Remind Ben to call" keeps Ben.
    const remindMe = out.match(/^remind\s+(?:me|us)\s+(?:to\s+)?/i);
    if (remindMe) {
      out = out.slice(remindMe[0].length).trim();
      strong = true;
      changed = true;
      continue;
    }
    const trailingPlease = out.match(/\s+(?:please|thanks|thank\s+you|cheers|mate|if\s+possible|when\s+you\s+can|asap)\s*[.!?]*$/i);
    if (trailingPlease) {
      out = out.slice(0, trailingPlease.index).trim();
      changed = true;
    }
  }
  return { frame: strong ? 'strong' : 'imperative', text: out.replace(/^[,;:–—-]\s*/, '').trim() };
}

function startsWithGate(text: string): boolean {
  const lower = text.trim().toLocaleLowerCase();
  const questionMark = /\?\s*$/.test(lower);
  if (questionMark && !/^(?:can|could|would|will)\s+you\b/i.test(lower) && !/^please\b/i.test(lower)) return true;
  if (/^(?:what|why|when|where|who|how|which|whether|either|is|are|am|do|does|did|should|shall|may|can\s+i|could\s+i|would\s+i|will\s+i|have\s+you|has\s+the|did\s+you|when\s+can|when\s+will|what'?s|where\s+is|who\s+is)\b/i.test(lower)) return true;
  if (/^(?:maybe|perhaps|possibly|probably|i\s+think|i\s+reckon|i\s+wonder|i'?m\s+wondering|i\s+wonder\s+if|not\s+sure|unsure|i\s+might|i\s+may|i\s+could|i\s+was\s+going\s+to|we\s+were\s+going\s+to|i\s+had\s+thought|i\s+considered|could\s+be|might\s+need\s+to|may\s+need\s+to)\b/i.test(lower)) return true;
  if (/\b(?:if\s+i\s+get\s+(?:a\s+)?chance|if\s+there'?s\s+time|one\s+day|someday|eventually|at\s+some\s+point|possibly)\b/i.test(lower)) return true;
  if (/^(?:don'?t|do\s+not|never|no\s+need|not\s+going\s+to|won'?t|will\s+not|shouldn'?t|can'?t|cannot|stop\s+(?:calling|emailing|sending))\b/i.test(lower)) return true;
  // completed first-person report
  if (/^(?:i|we|he|she|they)\s+(?:already|just)\s+(?:[a-z]+ed|sent|called|emailed|booked|paid|ordered|finished|completed|did|made|got|went|spoke|met|checked|fixed|cleaned|installed|replaced|updated|submitted|delivered|collected|picked|dropped|reviewed|confirmed|organised|organized|sorted|measured|written|wrote|saw|told|gave|bought|built|paid|rang)\b/i.test(lower)) return true;
  if (/^(?:i|we)\s+(?:have|had|'ve|’ve)\s+(?:already\s+)?(?:[a-z]+ed|sent|called|emailed|booked|paid|ordered|finished|completed|done|made|got|been|seen|written|wrote|spoken|spoke|taken|took|given|gave|built|bought|paid|met|felt|found|left|kept|told|sold|brought|put|set|cut|run|come|came|gone|went)\b/i.test(lower)) return true;
  if (/^(?:i|we)\s+(?:sent|called|emailed|booked|paid|ordered|finished|completed|did|made|got|went|spoke|met|checked|fixed|cleaned|installed|replaced|updated|submitted|delivered|collected|picked|dropped|reviewed|confirmed|organised|organized|sorted|measured|wrote|saw|told|gave|bought|built|rang|put|set|cut|left|kept|found|thought|knew)\b/i.test(lower)) return true;
  // completed passive
  if (/\b(?:has|have|had|was|were)\s+been\s+(?:[a-z]+ed|sent|done|paid|booked|fixed|completed|cleaned|ordered|delivered|installed|repaired|replaced|updated|reviewed|submitted|confirmed)\b/i.test(lower) &&
      !/^(?:can|could|would|will)\s+you\b/i.test(lower)) return true;
  // meta questions / requests for explanation are not tasks
  if (/^(?:can|could|would|will)\s+(?:you|we)\s+(?:please\s+)?(?:explain|tell\s+me\s+(?:what|why|how|when|where)|clarify|say|repeat)\b/i.test(lower)) return true;
  if (/^(?:explain|tell\s+me|clarify|describe|say|repeat|confirm\s+(?:whether|if|that))\b/i.test(lower)) return true;
  // reported speech is context, not an instruction
  if (/\b(?:said|says|reckons|thinks|mentioned|noted)\s+(?:that\s+)?(?:i|we|they|he|she|it)\b/i.test(lower) &&
      !/\b(?:asked|told|wants|needs)\s+me\s+to\b/i.test(lower)) return true;
  // pure observation / scene setting
  if (/^(?:the|this|that|it|there|everything|nothing|someone|everyone)\s+(?:is|are|was|were|looks?|seems?|feels?|sounds?|has|have|had)\b/i.test(lower)) {
    if (!/\b(?:needs?|requires?|has\s+to\s+be|have\s+to\s+be)\b/i.test(lower)) return true;
  }
  if (/^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|dear|thanks|thank\s+you|cheers|regards|kind\s+regards|fyi|for\s+your\s+information|just\s+to\s+let\s+you\s+know|please\s+find\s+attached|attached\s+(?:is|are)|here\s+(?:is|are))\b/i.test(lower)) return true;
  return false;
}

function tidyTitle(value: string): string {
  let out = value
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[,;:–—-]\s*/, '')
    .replace(/^(?:to|for|at|on|about)\s+/i, '')
    .replace(/[\s,.;:!?]+$/g, '')
    .trim();
  if (!out) return out;
  out = out.charAt(0).toLocaleUpperCase() + out.slice(1);
  return out;
}

function normaliseIdiom(text: string): { text: string; verb: string } | null {
  const lower = text.toLocaleLowerCase();
  const giveCall = text.match(/^give\s+(.+?)\s+a\s+(call|ring|bell|buzz|shout|text|message|ping)\b(.*)$/i);
  if (giveCall) {
    const kind = giveCall[2].toLowerCase();
    const verb = /text|message|ping/.test(kind) ? 'Text' : 'Call';
    return { text: `${verb} ${giveCall[1]}${giveCall[3] || ''}`, verb: verb.toLowerCase() };
  }
  const haveLook = text.match(/^(?:have|take|get|grab)\s+a\s+(?:look|squiz|geeze|gander|peek)\s+(?:at|around)\s+(.+)$/i);
  if (haveLook) return { text: `Check ${haveLook[1]}`, verb: 'check' };
  const getDone = text.match(/^get\s+(.+?)\s+(sorted|fixed|done|ordered|booked|paid|sent|cleaned|repaired|installed|replaced|checked|measured|quoted|serviced|renewed)\b(.*)$/i);
  if (getDone) {
    const map: Record<string, string> = {
      sorted: 'Sort', fixed: 'Fix', done: 'Do', ordered: 'Order', booked: 'Book', paid: 'Pay',
      sent: 'Send', cleaned: 'Clean', repaired: 'Repair', installed: 'Install', replaced: 'Replace',
      checked: 'Check', measured: 'Measure', quoted: 'Quote', serviced: 'Service', renewed: 'Renew',
    };
    const verb = map[getDone[2].toLowerCase()] ?? 'Sort';
    return { text: `${verb} ${getDone[1]}${getDone[3] || ''}`, verb: verb.toLowerCase() };
  }
  const subjectNeeds = text.match(/^((?:the|this|that|my|our|his|her|their|its)\s+.+?)\s+(?:needs?|requires?|has\s+to\s+be|needs?\s+to\s+be)\s+(?:doing|fixing|repairing|replacing|servicing|checking|cleaning|painting|ordering|booking|sorting|sending|paying|measuring|quoting|installing)\b(.*)$/i);
  if (subjectNeeds) {
    const gerund = subjectNeeds[0].match(/(doing|fixing|repairing|replacing|servicing|checking|cleaning|painting|ordering|booking|sorting|sending|paying|measuring|quoting|installing)\b/i)?.[1]?.toLowerCase();
    const map: Record<string, string> = {
      doing: 'Do', fixing: 'Fix', repairing: 'Repair', replacing: 'Replace', servicing: 'Service',
      checking: 'Check', cleaning: 'Clean', painting: 'Paint', ordering: 'Order', booking: 'Book',
      sorting: 'Sort', sending: 'Send', paying: 'Pay', measuring: 'Measure', quoting: 'Quote',
      installing: 'Install',
    };
    const verb = (gerund && map[gerund]) || 'Fix';
    return { text: `${verb} ${subjectNeeds[1]}${subjectNeeds[2] || ''}`, verb: verb.toLowerCase() };
  }
  const needsDoing = text.match(/^(.+?)\s+(?:needs?|wants?)\s+(doing|fixing|repairing|replacing|servicing|checking|cleaning|painting|sorting)\b(.*)$/i);
  if (needsDoing) {
    const map: Record<string, string> = {
      doing: 'Do', fixing: 'Fix', repairing: 'Repair', replacing: 'Replace', servicing: 'Service',
      checking: 'Check', cleaning: 'Clean', painting: 'Paint', sorting: 'Sort',
    };
    const verb = map[needsDoing[2].toLowerCase()] ?? 'Fix';
    return { text: `${verb} ${needsDoing[1]}${needsDoing[3] || ''}`, verb: verb.toLowerCase() };
  }
  const sortOut = text.match(/^sort\s+(?:out\s+)?(.+)$/i);
  if (sortOut) return { text: `Sort out ${sortOut[1]}`, verb: 'sort' };
  if (/^touch\s+base\s+with\b/i.test(lower)) return { text: text.replace(/^touch\s+base\s+with\s+/i, 'Call '), verb: 'call' };
  return null;
}

function detectVerb(text: string, frame: Frame['frame']): { verb: string; token: string; rest: string } | null {
  const m = text.match(/^([\p{L}'’]+)([\s\S]*)$/u);
  if (!m) return null;
  const token = m[1];
  const lower = token.toLocaleLowerCase();
  const rest = m[2] || '';
  if (NON_VERB_STARTS.has(lower)) return null;
  const base = baseActionVerb(lower);
  if (base) {
    // A past-tense token only acts as imperative after a strong frame
    // ("I need to sent ..." rare) or when the same form is also base/imperative.
    const isBareBase = BASE_SET.has(lower) || ['put', 'cut', 'set', 'read'].includes(lower);
    if (!isBareBase && frame !== 'strong') return null;
    return { verb: base, token, rest };
  }
  // Productive unknown verb after an explicit frame, or a clear imperative
  // with an object determiner/number. Never guess from a bare noun fragment.
  const looksThirdOrPast = /(?:ed|ing|s)$/i.test(lower) && !/(?:ss|us)$/i.test(lower);
  if (frame === 'strong' && lower.length >= 3 && !looksThirdOrPast) {
    return { verb: lower, token, rest };
  }
  if (lower.length >= 4 && !looksThirdOrPast && /^\s+(?:the|a|an|this|that|my|our|your|his|her|their|some|any|all|\d)/i.test(rest)) {
    return { verb: lower, token, rest };
  }
  return null;
}

function splitClauses(text: string): string[] {
  const conjunction = new RegExp(
    String.raw`\s+(?:and|then|also|plus|or)\s+(?=(?:${BASE_VERB_PATTERN})\b)`,
    'i',
  );
  return text
    .split(/(?<=[.!?…])\s+|\r?\n+|\s*;\s*|\s*,\s*(?=(?:then|and\s+then|also|but|so)\b)/i)
    .flatMap((part) => part.split(conjunction))
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Parse one clause, or null when the clause is not a clear action.
 * This is intentionally strict: it improves comprehension without turning
 * questions, hedges, completed reports or scene-setting into tasks.
 */
export function parseFreeTextAction(segment: string, todayIso: string): ParsedFreeAction | null {
  const sourceText = segment.trim().replace(/\s+/g, ' ');
  if (sourceText.length < 3) return null;
  // Check gates on the clause before stripping a reminder frame so
  // "don't forget to call" is positive while "don't call" is negative.
  const lowerRaw = sourceText.toLocaleLowerCase();
  if (/^(?:maybe|perhaps|possibly|probably|i\s+think|i\s+reckon|i\s+wonder|i'?m\s+wondering|not\s+sure|unsure|i\s+might|i\s+may|i\s+could|i\s+was\s+going\s+to|we\s+were\s+going\s+to)\b/i.test(lowerRaw)) return null;
  if (/\?\s*$/.test(lowerRaw) && !/^(?:can|could|would|will)\s+you\b/i.test(lowerRaw) && !/^please\b/i.test(lowerRaw)) return null;

  if (/^remind\s+(?:me|us)\s+(?:whether|if)\b/i.test(sourceText)) return null;
  const frame = stripFrame(sourceText);
  if (!frame.text) return null;
  if (startsWithGate(frame.text)) return null;

  // Keep temporal spans before cleanup.
  const temporalMentions = findNzDateTimes(frame.text, todayIso);
  const resolvedTemporal = temporalMentions.find((mention) => mention.date || mention.time) ?? null;
  const requestedDate = temporalMentions.find((mention) => mention.date)?.date ?? null;
  const requestedTime = temporalMentions.find((mention) => mention.time)?.time ?? null;
  let working = frame.text;

  // Idiom / nominalisation frames rewrite to an imperative.
  const idiom: { text: string; verb: string } | null = normaliseIdiom(working);
  let actionText = working;
  let verbInfo: { verb: string; token: string; rest: string } | null = null;
  if (idiom) {
    actionText = idiom.text;
    // Strip temporal phrases again after rewrite (indices changed anyway).
    const mentionsAfter = findNzDateTimes(actionText, todayIso);
    const clean = stripNzTemporalPhrases(actionText, mentionsAfter, { includeTimeOnly: true });
    const estimate = clean.match(/\b(?:for\s+|about\s+|around\s+)?(?:\d+(?:\.\d+)?|half\s+an?|a\s+quarter\s+of\s+an?)\s*(?:hours?|hrs?|minutes?|mins?)\b/i);
    const noEstimate = estimate ? clean.replace(estimate[0], ' ') : clean;
    const summary = tidyTitle(noEstimate);
    if (!summary || summary.split(/\s+/).length < 2) return null;
    const objectText = summary.replace(new RegExp(`^${idiom.verb}\\s+`, 'i'), '').trim();
    return {
      sourceText,
      summary,
      actionVerb: idiom.verb,
      objectText,
      temporalMentions,
      requestedDate,
      requestedTime,
      temporalRaw: resolvedTemporal?.raw ?? temporalMentions[0]?.raw ?? null,
      confidence: frame.frame === 'strong' ? 0.78 : 0.72,
    };
  }

  verbInfo = detectVerb(working, frame.frame);
  if (!verbInfo) {
    // Noun-phrase document acts in a dump: "MCPT-448 variation claim by end
    // of week" -> "Prepare MCPT-448 variation claim". Only fires when the
    // clause also gives a date/deadline or explicit document noun, never on a
    // bare note fragment.
    const nominal = working.match(/^(.+?)\b(variation\s+claim|claim|invoice|quote|report|proposal|timesheet|swms|checklist|order\s+form|application|consent|notice|permit)\b(.*)$/i);
    if (nominal && (temporalMentions.some((mention) => mention.date) || /^(?:for|by|before|on|due)\b/i.test(nominal[3].trim()))) {
      const object = `${nominal[1]}${nominal[2]}`.replace(/\s+/g, ' ').trim();
      working = `Prepare ${object}${nominal[3] || ''}`;
      verbInfo = detectVerb(working, 'strong');
    }
    if (!verbInfo) return null;
  }

  // Build title from the action clause with temporal and effort phrases gone.
  let title = stripNzTemporalPhrases(working, temporalMentions, {
    includeVague: false,
    includeTimeOnly: false,
  });
  title = title.replace(/^(?:to|for|at|on|about)\s+/i, '');
  // Remove bare leading/trailing time prepositions left after stripping.
  title = title.replace(/\s+(?:at|by|before|on|in|for|around)\s*$/i, '');
  // Remove estimate phrases so they are not part of the task identity.
  title = title.replace(/\b(?:for\s+|about\s+|around\s+|approximately\s+)?(?:\d+(?:\.\d+)?\s*(?:hours?|hrs?|minutes?|mins?)\b|half\s+an\s+hour|quarter\s+of\s+an\s+hour)/gi, ' ');
  title = title.replace(/\b(?:plus|and)\s*$/i, '');
  title = tidyTitle(title);
  if (!title || title.split(/\s+/).length < 1) return null;
  // A title that is only a date/time word is not an action.
  if (!baseActionVerb(title.split(/\s+/)[0]) && title.split(/\s+/)[0].toLocaleLowerCase() !== verbInfo.verb) return null;

  // Replace an inflected leading verb with the imperative base form.
  const firstTokenMatch = title.match(/^([\p{L}'’]+)/u);
  if (firstTokenMatch) {
    const base = baseActionVerb(firstTokenMatch[1]) ?? verbInfo.verb;
    if (base && base !== firstTokenMatch[1]) {
      title = base.charAt(0).toLocaleUpperCase() + base.slice(1) + title.slice(firstTokenMatch[1].length);
    }
  }
  const objectText = title.replace(new RegExp(`^${verbInfo.verb}\\b\\s*`, 'i'), '').trim();
  // A revision of an unknown "it/this/that" has no antecedent here. Keep the
  // ambiguity gate: Capture saves the raw draft instead of inventing an object.
  if (/^(?:make|change|update|revise|edit|adjust|tweak|fix|check|review)\s+(?:it|this|that|them)\b/i.test(title)) return null;
  if (!objectText && !['wait', 'stop'].includes(verbInfo.verb)) {
    // "Call" alone has no object, but a single-word title is still kept only
    // when the owner gave a clear imperative verb.
    if (title.split(/\s+/).length < 2) return null;
  }
  const confidence = frame.frame === 'strong'
    ? 0.78
    : temporalMentions.length > 0 ? 0.74 : 0.7;
  return {
    sourceText,
    summary: title,
    actionVerb: verbInfo.verb,
    objectText,
    temporalMentions,
    requestedDate,
    requestedTime,
    temporalRaw: resolvedTemporal?.raw ?? temporalMentions[0]?.raw ?? null,
    confidence,
  };
}

/** Find every clear action clause in a free speech/typed dump. */
export function findFreeTextActions(text: string, todayIso: string): ParsedFreeAction[] {
  const actions: ParsedFreeAction[] = [];
  const seen = new Set<string>();
  for (const clause of splitClauses(text)) {
    const parsed = parseFreeTextAction(clause, todayIso);
    if (!parsed) continue;
    const key = parsed.summary.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    actions.push(parsed);
  }
  return actions;
}

/** Quick check used by recovery seams: is this clause a clear parsed action? */
export function hasFreeTextAction(text: string, todayIso: string): boolean {
  return findFreeTextActions(text, todayIso).length > 0;
}
