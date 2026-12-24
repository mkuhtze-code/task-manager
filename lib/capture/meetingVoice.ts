'use client';

import { supabase } from '@/lib/supabaseClient';
import { apiUrl, authedFetch } from '@/lib/authedFetch';

export type MeetingVoiceStageInput = {
  meetingId: string;
  meetingLabel?: string | null;
  text?: string | null;
  audio?: {
    uri: string;
    mime?: string | null;
    blob?: Blob | null;
  } | null;
  requestId?: string;
};

async function requestTranscript(audio: { mime?: string | null; blob?: Blob | null }): Promise<{
  text: string;
  note: string;
}> {
  if (!audio.blob) {
    return { text: '', note: 'Voice note audio was kept with the meeting, but its bytes were unavailable to transcribe.' };
  }
  try {
    const { data } = await supabase.auth.getSession();
    const token = data.session?.access_token;
    const form = new FormData();
    form.append('audio', audio.blob, 'meeting-voice-note.webm');
    form.append('language', 'en-NZ');
    const response = await fetch(apiUrl('/api/stt'), {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    });
    const body = await response.json().catch(() => ({}));
    if (response.ok && typeof body?.text === 'string' && body.text.trim()) {
      return { text: body.text.trim(), note: '' };
    }
    if (response.status === 503 || body?.not_configured) {
      return { text: '', note: 'Voice note audio was kept with the meeting, but speech-to-text is not configured on the server, so no transcript was available.' };
    }
    return { text: '', note: 'Voice note audio was kept with the meeting, but it could not be transcribed.' };
  } catch {
    return { text: '', note: 'Voice note audio was kept with the meeting, but transcription was unreachable.' };
  }
}

/**
 * Meeting voice notes enter the same reviewed Capture pipeline as the web
 * sheet. The audio stays attached to the meeting; the transcript (or a plain
 * fallback note) is sent with the meeting link. A failure here never removes
 * the saved observation or audio.
 */
export async function stageMeetingVoiceNote(input: MeetingVoiceStageInput) {
  const typed = (input.text ?? '').trim();
  let captureText = typed;
  let transcriptionNote = '';
  if (!captureText && input.audio) {
    const transcript = await requestTranscript(input.audio);
    captureText = transcript.text;
    transcriptionNote = transcript.note;
  } else if (input.audio && typed) {
    transcriptionNote = 'Voice note audio is attached to the meeting.';
  }
  if (!captureText) {
    captureText = input.audio
      ? 'Meeting voice note (audio saved with the meeting; no transcript was available).'
      : 'Meeting note';
  }
  return authedFetch('/api/capture/stage', {
    source: 'meeting_voice',
    text: captureText,
    meetingId: input.meetingId,
    meetingLabel: input.meetingLabel ?? '',
    attachmentReference: input.audio?.uri ?? null,
    transcriptionNote,
    requestId: input.requestId ?? `meeting-voice-${input.meetingId}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
}
