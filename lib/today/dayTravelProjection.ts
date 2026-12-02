import { computeTravelPresenceImpact } from '@/lib/travelPresence';
import { composeTravelCapacity } from '@/lib/today/travelRegime';

/**
 * Apply the same travel-presence allocation to Today and the read-only day API.
 * Travel is a commitment, not task demand; it can only consume capacity left
 * after meetings and calendar events have already been removed.
 */
export function deriveDayTravelProjection(args: {
  stops: Parameters<typeof computeTravelPresenceImpact>[0];
  minutesLeftInWorkWindow: number;
  fullWorkWindowMins: number;
  availableTaskMins: number;
}) {
  const impact = computeTravelPresenceImpact(
    args.stops,
    args.minutesLeftInWorkWindow,
    args.fullWorkWindowMins,
  );
  const allocation = composeTravelCapacity(args.availableTaskMins, impact.blockedMins);
  return {
    ...impact,
    requestedBlockedMins: impact.blockedMins,
    blockedMins: allocation.incrementalBlockedMins,
    taskCapacity: allocation.taskCapacity,
  };
}
