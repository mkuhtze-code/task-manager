'use client';

import { useMemo, useState } from 'react';
import type { Job } from '@/lib/jobTypes';
import { buildEmailCaptureInput, readDroppedEmailFile, type DroppedEmail } from '@/lib/capture/parseDroppedEmail';
import { parseMeetingInput } from '@/lib/meetingUtils';
import { localDateStr } from '@/lib/timeFormat';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SheetDismiss from '@/components/instrument/nav/SheetDismiss';

export type EmailMeetingSeed = { text: string; notes: string; participants: string[]; date: string; time: string; locationText: string; jobId: string | null };
export type EmailJobSeed = { name: string; locationText: string; scheduledDate: string; rawText: string };

export function EmailDropReviewSheet(props: {
  email: DroppedEmail;
  jobs: Job[];
  onClose: () => void;
  onTask: (captureText: string) => void;
  onReplaceEmail: (email: DroppedEmail) => void;
  onMeeting: (seed: EmailMeetingSeed) => void;
  onJob: (seed: EmailJobSeed) => void;
}) {
  const { email, jobs, onClose, onTask, onReplaceEmail, onMeeting, onJob } = props;
  const dialogRef = useDialogA11y(onClose);
  const [pastedBody, setPastedBody] = useState('');
  const [fileError, setFileError] = useState('');
  const effectiveBody = email.body.trim() || pastedBody.trim();
  const hasBody = effectiveBody.length > 0;
  const sourceText = [email.subject || email.title, effectiveBody].filter(Boolean).join('\n');
  const captureText = buildEmailCaptureInput(email, effectiveBody);
  const meeting = useMemo(() => parseMeetingInput(sourceText, jobs, localDateStr(new Date())), [sourceText, jobs]);
  const meetingCue = hasBody && (meeting.date != null || meeting.clock != null ||
    /\b(?:meeting|meet|appointment|inspection|site visit|call with|catch up with)\b/i.test(sourceText));
  const jobCue = hasBody &&
    /\b(?:new job|new work order|create (?:a )?work order|new work package|project start|start the project|new site|new contract|scope of works)\b/i.test(sourceText) &&
    !/\b(?:newsletter|unsubscribe|marketing|promotion|weekly update)\b/i.test(sourceText);
  const recommendation = !hasBody ? 'message body needed' : jobCue ? 'new job' : meetingCue ? 'meeting' : 'task';

  return (
    <div className="sheet-backdrop email-drop-review-backdrop" onClick={onClose}>
      <section ref={dialogRef} className="capture-sheet email-drop-review" role="dialog" aria-modal="true" aria-label="Review dropped email" onClick={(event) => event.stopPropagation()}>
        <div className="task-detail-header ins-detail-sheet-header">
          <div>
            <p className="job-detail-kicker">INBOUND EMAIL</p>
            <h2>Bring this into Dokkit</h2>
          </div>
          <SheetDismiss onDismiss={onClose} label="Close" />
        </div>
        <div className="email-drop-review__evidence">
          <span className="email-drop-review__recommendation">Suggested: {recommendation}</span>
          <strong>{email.subject || email.title}</strong>
          {email.sender ? <small>From {email.sender}</small> : null}
          {email.sentAt ? <small>{email.sentAt}</small> : null}
          {email.body ? <p>{email.body}</p> : (
            <div className="email-drop-review__missing-body" role="status">
              <strong>Outlook supplied the message-list row, not the email body.</strong>
              <span>Dokkit has the sender and subject only. It will not invent the requested work from those details.</span>
              <label htmlFor="email-drop-review__body">Paste the email message body</label>
              <textarea
                id="email-drop-review__body"
                value={pastedBody}
                onChange={(event) => setPastedBody(event.target.value)}
                rows={7}
                placeholder="Open the email in Outlook, copy the message body (including the request and any due date), then paste it here…"
              />
              <label className="email-drop-review__file-picker">
                <span>Choose an .eml or .msg file</span>
                <input
                  type="file"
                  accept=".eml,.msg,message/rfc822,application/vnd.ms-outlook"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    setFileError('');
                    void readDroppedEmailFile(file).then((parsed) => {
                      if (parsed?.body) onReplaceEmail(parsed);
                      else setFileError('That file did not contain a readable email body. Paste the message body above instead.');
                    }).catch(() => setFileError('Dokkit could not read that email file. Paste the message body above instead.'));
                  }}
                />
              </label>
              {fileError ? <small role="alert">{fileError}</small> : null}
              <small>Paste the message body or load the original Outlook message file. Metadata alone is not enough to create work.</small>
            </div>
          )}
          {email.links.map((link, index) => <a key={link} href={link} target="_blank" rel="noreferrer">{index === 0 ? 'Open original message' : 'Open link ' + (index + 1)}</a>)}
        </div>
        <p className="email-drop-review__instruction">Choose what this email actually represents. Dokkit will open the matching review form; nothing is saved by this choice.</p>
        <div className="email-drop-review__choices">
          <button type="button" className="email-drop-review__choice email-drop-review__choice--primary" disabled={!hasBody} onClick={() => onTask(captureText)}>
            <strong>Task or actions</strong>
            <span>{hasBody ? 'Interpret the actual message with Capture and review each proposed action' : 'Add the message body to interpret the requested work'}</span>
          </button>
          {meetingCue ? (
            <button type="button" className="email-drop-review__choice" onClick={() => onMeeting({
              text: meeting.title,
              notes: [email.notes, effectiveBody ? 'Body: ' + effectiveBody : null].filter(Boolean).join('\n'),
              participants: email.attendees,
              date: meeting.date || '',
              time: meeting.clock ? String(meeting.clock.hour).padStart(2, '0') + ':' + String(meeting.clock.minute).padStart(2, '0') : '',
              locationText: meeting.locationHint || '',
              jobId: meeting.resolution.state === 'known' ? meeting.resolution.candidate.jobId : null,
            })}>
              <strong>Meeting</strong>
              <span>{meeting.title}{meeting.date ? ' · ' + meeting.date : ''}{meeting.clock ? ' · ' + meeting.clock.label : ''}</span>
            </button>
          ) : null}
          {jobCue ? (
            <button type="button" className="email-drop-review__choice" onClick={() => onJob({
              name: email.subject || email.title,
              locationText: meeting.locationHint || '',
              scheduledDate: '',
              rawText: captureText,
            })}>
              <strong>New job / work order</strong>
              <span>Explicit project or work-order language detected. Confirm the job identity and site.</span>
            </button>
          ) : null}
        </div>
      </section>
    </div>
  );
}
