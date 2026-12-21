/**
 * Email signature and footer recognition for Capture.
 *
 * People paste email bodies into Capture. A signature, confidentiality
 * disclaimer or device footer at the end is evidence, not work. Strip the
 * whole block from the capture input so it never becomes a task.
 */

const SIGN_OFF_LINE = /^(?:kind\s+regards|best\s+regards|warm\s+regards|regards|many\s+thanks|thanks|thank\s+you|cheers|best\s+wishes|sincerely|yours\s+sincerely|ngā\s+mihi|noho\s+ora\s+mai)\b/i;
const SIGNATURE_DETAIL = /(?:\b(?:ltd|limited|inc|llc|pty|co|company|group|roofing|building|construction|plumbing|electrical|services?)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}|https?:\/\/|www\.|\+?\d[\d()\s-]{6,})/i;
const EXACT_SIGN_OFF = /^(?:kind\s+regards|best\s+regards|warm\s+regards|regards|many\s+thanks|thanks|thank\s+you|cheers|best\s+wishes|sincerely|yours\s+sincerely|ngā\s+mihi|noho\s+ora\s+mai)\s*[,!.]?\s*$/i;

function cleanLine(value: string): string {
  return value.replace(/[ \t]+/g, ' ').trim();
}

const FOOTER_START_LINE = /^(?:--\s*$|_{5,}\s*$|sent\s+from\s+my\b|sent\s+from\s+(?:mail|outlook)\b|get\s+outlook\s+for\b|please\s+consider\s+the\s+environment\b|caution:\s*this\s+email\s+originated\b|confidential(?:ity)?\b|(?:this\s+)?e-?mail(?:\s+and\s+(?:any\s+)?(?:attachments?|files))?\s+(?:is|are|contains?|may\s+contain|and\s+any\s+files\s+transmitted\s+with\s+it\s+contain)\b.*\bconfidential\b|the\s+information\s+(?:in|contained\s+in)\s+this\s+email\b|if\s+you\s+(?:are|have)\s+received\s+this\s+(?:e-?mail|message)\s+in\s+error\b|disclaimer:)/i;

function startsFooterBlock(line: string, remainingLines: string[]): boolean {
  if (!line) return false;
  if (FOOTER_START_LINE.test(line)) return true;
  if (SIGN_OFF_LINE.test(line)) {
    const rest = line.replace(SIGN_OFF_LINE, '').replace(/^[\s,;:–—-]+/, '').trim();
    if (!rest) {
      // A bare "Thanks," or "Kind regards" is a sign-off only when what follows
      // is a short signature block rather than more work instructions.
      if (remainingLines.length === 0) return true;
      if (remainingLines.length <= 8 && remainingLines.every((item) => item.length <= 100)) {
        return !remainingLines.some((item) => /\b(?:call|email|send|book|order|check|measure|inspect|finish|complete|pay|buy|fix|repair|schedule|confirm|remind|tomorrow|today|monday|tuesday|wednesday|thursday|friday)\b/i.test(item));
      }
      return false;
    }
    if (SIGNATURE_DETAIL.test(rest)) return true;
    // "Kind regards, Sam" or "Thanks, Mike" with only a name after it.
    if (/^[A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2}$/u.test(rest)) return true;
  }
  return false;
}

/** True when a line is clearly part of an email signature/footer. */
export function isCaptureFooterLine(line: string): boolean {
  const cleaned = cleanLine(line);
  if (!cleaned) return false;
  if (FOOTER_START_LINE.test(cleaned)) return true;
  if (EXACT_SIGN_OFF.test(cleaned)) return true;
  if (SIGN_OFF_LINE.test(cleaned)) {
    const rest = cleaned.replace(SIGN_OFF_LINE, '').replace(/^[\s,;:–—-]+/, '').trim();
    if (SIGNATURE_DETAIL.test(rest)) return true;
    if (/^[A-Z][\p{L}'’-]*(?:\s+[A-Z][\p{L}'’-]*){0,2}$/u.test(rest)) return true;
  }
  return false;
}

export type StrippedCaptureSignatures = {
  /** Text before the signature/footer block. */
  text: string;
  /** Lines removed from the original input. */
  strippedLines: string[];
  stripped: boolean;
};

/** Remove a trailing signature/footer block (and any device/disclaimer lines). */
export function stripCaptureSignatureBlocks(input: string): StrippedCaptureSignatures {
  const normalised = input.replace(/\r\n?/g, '\n');
  const lines = normalised.split('\n');
  const cleaned = lines.map(cleanLine);
  let cutAt = -1;
  for (let index = 0; index < cleaned.length; index += 1) {
    const line = cleaned[index];
    if (!line) continue;
    const remaining = cleaned.slice(index + 1).filter(Boolean);
    if (startsFooterBlock(line, remaining)) {
      cutAt = index;
      break;
    }
  }
  if (cutAt < 0) return { text: input.trim(), strippedLines: [], stripped: false };
  const kept = lines.slice(0, cutAt).join('\n').trim();
  const strippedLines = lines.slice(cutAt).map(cleanLine).filter(Boolean);
  // An inline footer after the last action ("Call Sam. Sent from my iPhone")
  // is handled when the block started on the same line.
  return { text: kept, strippedLines, stripped: true };
}

/** True when all meaningful lines in the input are signature/footer noise. */
export function isCaptureSignatureOnly(input: string): boolean {
  const result = stripCaptureSignatureBlocks(input);
  return result.stripped && !result.text.trim();
}

/**
 * Remove footer/signature lines even when they are not at the end (for an
 * inline pasted block) while preserving body lines before and after.
 */
export function removeCaptureFooterLines(input: string): { text: string; removed: string[] } {
  const result = stripCaptureSignatureBlocks(input);
  if (result.stripped) return { text: result.text, removed: result.strippedLines };
  return { text: input, removed: [] };
}
