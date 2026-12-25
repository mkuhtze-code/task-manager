'use client';

import type { AutoSaveStatus as AutoSaveStatusValue } from '@/lib/ui/useAutoSave';
import { ShimmerText } from '@/lib/ui/motion';

/** Small quiet save feedback for a self-saving field. Errors stay inline. */
export default function AutoSaveStatus({ status, error }: { status: AutoSaveStatusValue; error: string }) {
  if (status === 'error') {
    return <small className="autosave-status autosave-status--error" role="alert">{error || 'Could not save. Your change is still here. Try again.'}</small>;
  }
  if (status === 'saving') {
    return <small className="autosave-status" role="status"><ShimmerText>Saving…</ShimmerText></small>;
  }
  if (status === 'saved') {
    return <small className="autosave-status" role="status">Saved</small>;
  }
  return null;
}
