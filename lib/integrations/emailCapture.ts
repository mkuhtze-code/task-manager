import { normalizePoliteEmailRequests } from '@/lib/capture/parseDroppedEmail';
import { classifyEmailAct, parseRawInboundEmail, type InboundEmailContentInput } from './emailTriage';
import { isMeaningfulEmailSubject, parseInboundEmail } from './inboundEmailContent';
import {
  buildAttachmentUnderstandingText,
  describeAttachment,
  stageCapture,
  type CaptureAttachmentLink,
} from '@/lib/capture/stage';

export type InboundEmailCaptureInput = InboundEmailContentInput & {
  /** Private stored attachments already linked to the inbound message. */
  attachments?: CaptureAttachmentLink[];
  /** Plain note for an attachment step that failed; never blocks the email. */
  attachmentWarning?: string | null;
};

export async function stageInboundEmail(
  userId: string,
  rawText: string,
  timeZone?: string,
  referenceInstant: Date = new Date(),
  emailInput?: InboundEmailCaptureInput,
) {
  const parsed = emailInput ? parseInboundEmail(emailInput) : parseRawInboundEmail(rawText);
  // Keep the stored source untouched for audit, but run the newest authored
  // request through the same polite-request normalisation used by dragged email.
  const newestText = parsed.authoredText;
  const captureText = normalizePoliteEmailRequests(newestText.trim());
  if (!captureText) return null;
  if (!parsed.authoredText.trim() && (emailInput?.attachments ?? []).every((item) => !item.extracted_text.trim())) return null;

  const attachments = emailInput?.attachments ?? [];
  const attachmentNoteLines = attachments.map((attachment) => {
    const description = describeAttachment(attachment);
    return attachment.id ? `${description} · Ref: ${attachment.id}` : description;
  });
  if (emailInput?.attachmentWarning) {
    attachmentNoteLines.push(`Attachment step failed: ${emailInput.attachmentWarning.slice(0, 200)}`);
  }
  // Readable attachment text joins the same interpretation input as the email
  // body; it never bypasses Capture or creates its own task shortcut.
  const understandingText = buildAttachmentUnderstandingText(captureText, attachments);
  const meaningfulSubject = isMeaningfulEmailSubject(parsed.subject);
  const emailInfo = (parsed.summary || parsed.authoredText).slice(0, 2000);

  return stageCapture({
    userId,
    rawText,
    source: 'email',
    captureText: understandingText,
    timeZone,
    referenceInstant,
    provenance: { sourceLabel: 'Email', lines: attachmentNoteLines },
    profile: {
      info: () => emailInfo,
      // One clear task can use a meaningful subject as its title. With several
      // actions, or without a meaningful subject, Capture's own summary stays.
      summary: (proposal, count) => (count === 1 && meaningfulSubject && parsed.title ? parsed.title : undefined),
      legacyFields: (proposal) => {
        const emailTriage = proposal.sourceText?.trim() ? classifyEmailAct(proposal.sourceText) : {
          intent: 'unclear' as const, responsibility: 'unclear' as const, confidence: 0.2,
          explanation: 'The original action text is unavailable, so responsibility cannot be established.',
        };
        return { emailTriage };
      },
      // External commitments, completed updates, questions and FYI content are
      // visible for context but never preselected as work owned by the user.
      selected: (proposal) => !!proposal.sourceText?.trim()
        && !['sender_commitment', 'completed_update', 'question', 'information'].includes(classifyEmailAct(proposal.sourceText).intent),
    },
    keepRawDraft: false,
  });
}
