import { manualRouteEvidence, routeEvidenceFromGoogleRoutes, unknownRouteEvidence, type RouteEvidence } from '@/lib/routing/routeEvidence';
export type RecoveryOptionInput = {
  id: string;
  label: string;
  proposedArrivalAt: string | null;
  nextFixedAt: string | null;
  nextFixedTitle: string | null;
  /** User-entered estimate only. It is never treated as verified route evidence. */
  transferEstimateMins?: number | null;
  /** Traffic-aware estimate calculated from saved activity coordinates. */
  calculatedTransferEstimateMins?: number | null;
  calculatedTransferEvidence?: RouteEvidence | null;
  bookingUrl?: string | null;
  sourceLabel?: string | null;
};

export type RecoveryOptionAssessment = {
  id: string;
  label: string;
  sourceLabel: string | null;
  proposedArrivalAt: string | null;
  nextFixedAt: string | null;
  nextFixedTitle: string | null;
  availableWindowMins: number | null;
  transferEstimateMins: number | null;
  transferEstimateSource: 'manual' | 'traffic_aware' | 'unknown';
  transferEvidence: RouteEvidence;
  estimatedMarginMins: number | null;
  status: 'conflict' | 'tight' | 'route_unverified' | 'unknown';
  bookingUrl: string | null;
  bookingAction: 'external_review_only' | 'none';
  explanation: string;
};

function validTimestamp(value: string | null): number | null {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function safeBookingUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Compares explicitly supplied recovery alternatives against the next fixed
 * commitment. This is a review aid, not a route solver or booking workflow.
 * A positive time window is never called feasible without verified transfer
 * evidence; manual estimates remain visibly unverified.
 */
export function assessTravelRecoveryOptions(options: RecoveryOptionInput[]) {
  if (!Array.isArray(options) || options.length > 20) {
    throw new Error('Recovery assessment accepts between 0 and 20 options.');
  }
  const seen = new Set<string>();
  const assessments: RecoveryOptionAssessment[] = options.map((option) => {
    if (!option.id.trim() || seen.has(option.id)) throw new Error('Recovery option IDs must be non-empty and unique.');
    seen.add(option.id);
    if (!option.label.trim() || option.label.length > 200) throw new Error('Each recovery option requires a label of at most 200 characters.');
    if (option.transferEstimateMins != null &&
      (!Number.isInteger(option.transferEstimateMins) || option.transferEstimateMins < 0 || option.transferEstimateMins > 1440)) {
      throw new Error('transferEstimateMins must be null or an integer from 0 to 1440.');
    }
    const arrival = validTimestamp(option.proposedArrivalAt);
    const next = validTimestamp(option.nextFixedAt);
    const availableWindowMins = arrival !== null && next !== null
      ? Math.round((next - arrival) / 60000)
      : null;
    const calculated = option.calculatedTransferEstimateMins ?? null;
    if (calculated !== null && (!Number.isInteger(calculated) || calculated < 0 || calculated > 1440)) {
      throw new Error('calculatedTransferEstimateMins must be null or an integer from 0 to 1440.');
    }
    const transferEstimateMins = option.transferEstimateMins ?? calculated;
    const transferEstimateSource: RecoveryOptionAssessment['transferEstimateSource'] =
      option.transferEstimateMins != null ? 'manual' : calculated != null ? 'traffic_aware' : 'unknown';
    const transferEvidence = option.transferEstimateMins != null
      ? manualRouteEvidence(option.transferEstimateMins)
      : calculated != null && option.calculatedTransferEvidence?.status === 'available'
        ? option.calculatedTransferEvidence
        : unknownRouteEvidence('No usable transfer route evidence was available.');
    const estimatedMarginMins = availableWindowMins !== null && transferEstimateMins !== null
      ? availableWindowMins - transferEstimateMins
      : null;
    const status: RecoveryOptionAssessment['status'] = availableWindowMins === null
      ? 'unknown'
      : availableWindowMins <= 0
        ? 'conflict'
        : availableWindowMins <= 30 || (estimatedMarginMins !== null && estimatedMarginMins <= 30)
          ? 'tight'
          : 'route_unverified';
    const explanation = status === 'conflict'
      ? 'This arrival is at or after the next fixed commitment. The option conflicts with the saved itinerary.'
      : status === 'tight'
        ? 'The remaining window is 30 minutes or less after the available transfer estimate, or before any transfer estimate can be calculated.'
        : status === 'route_unverified'
          ? 'A positive window remains, but transfer and route feasibility are not verified by booking or transport providers. Treat this as an option to investigate, not a safe connection.'
          : 'Arrival or next-commitment timing is missing or invalid, so downstream timing cannot be assessed.';
    return {
      id: option.id,
      label: option.label,
      sourceLabel: option.sourceLabel?.slice(0, 120) ?? null,
      proposedArrivalAt: option.proposedArrivalAt,
      nextFixedAt: option.nextFixedAt,
      nextFixedTitle: option.nextFixedTitle,
      availableWindowMins,
      transferEstimateMins,
      transferEstimateSource,
      transferEvidence,
      estimatedMarginMins,
      status,
      bookingUrl: safeBookingUrl(option.bookingUrl),
      bookingAction: safeBookingUrl(option.bookingUrl) ? 'external_review_only' : 'none',
      explanation,
    };
  });
  const priority = { conflict: 0, tight: 1, route_unverified: 2, unknown: 3 };
  const ranked = [...assessments].sort((a, b) =>
    priority[a.status] - priority[b.status] ||
    (b.estimatedMarginMins ?? b.availableWindowMins ?? Number.NEGATIVE_INFINITY) - (a.estimatedMarginMins ?? a.availableWindowMins ?? Number.NEGATIVE_INFINITY),
  );
  return {
    options: assessments,
    comparisonOrder: ranked.map((option) => option.id),
    counts: assessments.reduce((result, option) => {
      result[option.status] += 1;
      return result;
    }, { conflict: 0, tight: 0, route_unverified: 0, unknown: 0 }),
    recommendation: null,
    authority: 'user_review' as const,
    routeEvidence: assessments.some((option) => option.transferEstimateSource === 'traffic_aware') ? 'traffic_aware_estimate_unverified' as const : 'unverified' as const,
    bookingMutation: false as const,
    itineraryMutation: false as const,
    note: 'Options are ordered for comparison only. No option is declared safe or selected. Booking links open external provider pages for user review; no booking, cancellation or itinerary change is performed.',
  };
}
