/**
 * Marker rows that live in `error_logs` but are not errors. They record that
 * an email went out. They are always inserted with `resolved: true`, so they
 * never count as new errors and never enter a digest or an alert count.
 */

/** Records that a digest email went out. */
export const DIGEST_SENT_ROUTE = 'check-error-digest:sent';

/** Prefix for "an alert went out for this route" records. */
export const ALERT_MARKER_PREFIX = 'system:alert-sent:';

/**
 * PostgREST filter for error lists: keep rows without a route, and drop the
 * internal marker rows.
 */
export const NOT_INTERNAL_MARKER_FILTER =
  'route.is.null,route.neq."check-error-digest:sent",route.not.like."system:alert-sent:*"';
