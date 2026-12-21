import { createHash } from 'node:crypto';

/** Remove a leading list verb from a subtask title before it is saved. */
export function stripSubtaskVerb(text: string): string {
  return text.replace(/^(?:add|put|include|stick|throw)\s+/i, '').trim() || text.trim();
}

/**
 * Deterministic UUID for retry-safe subtask creation from capture.
 * The value is a valid version-4-shaped UUID so the database can store it.
 */
export function subtaskRequestIdFor(parentTaskId: string, text: string): string {
  const cleanedText = stripSubtaskVerb(text);
  const digest = createHash('sha256').update(`${parentTaskId}\u0000${cleanedText}`).digest('hex');
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}
