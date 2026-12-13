import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { sanitizeErrorContext } from '@/lib/admin/privacy';
import { alertOnRepeatedFailures } from '@/lib/admin/errorAlerts';

// Central place every route and the client error boundary funnel through.
// Always console.errors first (so Vercel's own logs still catch it even
// if the DB write itself fails), then best-effort writes to error_logs so
// it's visible in the admin Error Log page without digging through logs.
// Context is sanitized so tokens and credentials are never persisted.
export async function logError(
  source: 'server' | 'client',
  route: string,
  error: unknown,
  context?: Record<string, any>,
  userId?: string | null
) {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;

  console.error(`[${source}:${route}]`, message, context || '');

  try {
    await supabaseAdmin.from('error_logs').insert({
      source,
      route,
      message: message.slice(0, 2000),
      stack: stack ? stack.slice(0, 8000) : null,
      context: sanitizeErrorContext(context || null),
      user_id: userId || null,
    });
  } catch (writeErr) {
    console.error('Failed to write to error_logs', writeErr);
  }

  // Many failures on one route in an hour send one email at once. This is
  // best effort: it must never change the response of the failing route.
  if (source === 'server') {
    try {
      await alertOnRepeatedFailures(route);
    } catch (alertErr) {
      console.error('Failed to check the repeated error alert', alertErr);
    }
  }
}
