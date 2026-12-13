/**
 * Build the context saved with a failed team action. A database error carries
 * `code`, `details` and `hint` beside its message, so the admin Errors page
 * shows the real cause. Text fields are cut to 100 characters.
 */
export function teamFailureContext(
  error: unknown,
  fields: Record<string, unknown> = {}
): Record<string, unknown> {
  const row = error as
    | { code?: unknown; details?: unknown; hint?: unknown }
    | null;
  const context: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    context[key] = typeof value === 'string' ? value.slice(0, 100) : null;
  }
  return {
    ...context,
    code: typeof row?.code === 'string' ? row.code : null,
    details: typeof row?.details === 'string' ? row.details : null,
    hint: typeof row?.hint === 'string' ? row.hint : null,
  };
}
