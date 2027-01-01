import { supabase } from '@/lib/supabaseClient';

/**
 * Count all stops on each trip.
 *
 * A stop is one activity on any trip day, or one linked meeting or calendar
 * event. Both the Travel list and the active-trip banner read this figure so
 * the same trip always shows the same total.
 */
export async function loadTripStopCounts(tripIds: string[]): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  if (tripIds.length === 0) return counts;

  const tripIdSet = new Set(tripIds);
  const { data: dayRows } = await supabase
    .from('trip_days')
    .select('id, trip_id')
    .in('trip_id', tripIds);

  if (dayRows && dayRows.length > 0) {
    const dayIds = dayRows.map((day: { id: string }) => day.id);
    const tripByDay = new Map(
      dayRows.map((day: { id: string; trip_id: string }) => [day.id, day.trip_id])
    );
    const { data: acts } = await supabase
      .from('activities')
      .select('trip_day_id')
      .in('trip_day_id', dayIds);
    if (acts) {
      for (const activity of acts as { trip_day_id: string }[]) {
        const tripId = tripByDay.get(activity.trip_day_id);
        if (tripId) counts[tripId] = (counts[tripId] ?? 0) + 1;
      }
    }
  }

  // Linked events show as stops in the trip and count on Travel.
  const [{ data: linkedMeetings }, { data: linkedEvents }] = await Promise.all([
    supabase
      .from('meetings')
      .select('trip_id')
      .not('trip_id', 'is', null)
      .in('trip_id', tripIds)
      .in('status', ['scheduled', 'tentative']),
    supabase
      .from('calendar_events')
      .select('trip_id')
      .not('trip_id', 'is', null)
      .in('trip_id', tripIds)
      .in('status', ['confirmed', 'tentative']),
  ]);
  for (const row of [...(linkedMeetings ?? []), ...(linkedEvents ?? [])] as Array<{ trip_id?: string | null }>) {
    if (row.trip_id && tripIdSet.has(row.trip_id)) {
      counts[row.trip_id] = (counts[row.trip_id] ?? 0) + 1;
    }
  }

  return counts;
}
