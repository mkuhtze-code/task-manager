/**
 * Remove null and empty values from one MCP tool result before it is sent.
 *
 * Dropped: null, undefined, empty arrays and empty objects.
 * Kept: false, 0 and '' because they carry meaning.
 * The input value is not changed.
 */
export function compactResult(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(compactResult).filter((item) => !isEmptyValue(item));
  }
  if (value && typeof value === 'object') {
    const output: Record<string, unknown> = {};
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      const compacted = compactResult(child);
      if (!isEmptyValue(compacted)) output[key] = compacted;
    }
    return output;
  }
  return value;
}

function isEmptyValue(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (Array.isArray(value)) return value.length === 0;
  if (typeof value === 'object') return Object.keys(value as object).length === 0;
  return false;
}
