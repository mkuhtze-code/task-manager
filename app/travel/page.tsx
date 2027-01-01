'use client';

import SharedEmptyState from '@/components/SharedEmptyState';
import InfoTip from '@/components/InfoTip';
import { handleRovingListKeys } from '@/lib/desktop/listKeyboard';

/**
 * Travel overview — Pro / Maybach surface.
 * Same tone as Today & Meetings; intelligence is movement → what fits.
 */

import './overview.css';
import '../surface-hero.css';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth/AuthContext';
import { loadTravelScreen, type TravelScreenData } from '@/lib/speed/screenData';
import { readScreenCache } from '@/lib/speed/screenCache';
import { useScreenTiming, type ScreenRefreshState } from '@/lib/speed/useScreenTiming';
import { HoldToConfirm, PopNumber, SearchExpand, SkeletonSwap, VelocityTilt } from '@/lib/ui/motion';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { CloseIcon, TrashIcon } from '@/components/icons';
import { useEntitlements } from '@/hooks/useEntitlements';
import { useProRedirect } from '@/hooks/useProRedirect';
import { useDialogA11y } from '@/hooks/useDialogA11y';
import SurfaceDatePicker from '@/components/SurfaceDatePicker';
import { ExperienceFilterBar } from '@/components/ExperienceFilterBar';
import TripObjectLink from '@/components/TripObjectLink';
import { useSurfaceReturnState } from '@/hooks/useSurfaceReturnState';
import { registerDesktopPrimaryAction } from '@/lib/captureOpen';
import {
  buildTravelSurfaceModel,
  fmtDateRange,
  localDateStr,
  type TripLike,
} from '@/lib/travel/travelSurface';
import TravelInstrument from '@/components/travel/TravelInstrument';
import { SurfaceHeaderPortal } from '@/components/SurfaceHeaderSlot';
import InstrumentLoadingState from '@/components/instrument/InstrumentLoadingState';
import DailyMobilityPanel from '@/components/today/DailyMobilityPanel';
import { useSurfaceMode } from '@/hooks/useSurfaceMode';
import { DesktopWorkspaceSlot } from '@/components/DesktopWorkspace';
import VirtualList from '@/components/VirtualList';
import { requestConfirm } from '@/lib/ui/confirm';
import { deviceTimeZone, timeZoneOptions, validTimeZone } from '@/lib/travel/commonTimeZones';

type TravelListFilter = 'active' | 'upcoming' | 'past' | 'all';

type Trip = TripLike & { created_at: string };

function daysBetween(start: string, end: string): string[] {
  const [sy, sm, sd] = start.split('-').map((n) => parseInt(n, 10));
  const [ey, em, ed] = end.split('-').map((n) => parseInt(n, 10));
  const startDate = new Date(sy, sm - 1, sd);
  const endDate = new Date(ey, em - 1, ed);
  const out: string[] = [];
  const cur = new Date(startDate);
  while (cur <= endDate) {
    const y = cur.getFullYear();
    const m = String(cur.getMonth() + 1).padStart(2, '0');
    const d = String(cur.getDate()).padStart(2, '0');
    out.push(`${y}-${m}-${d}`);
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

export default function TravelHome() {
  const router = useRouter();
  const { isDesktop } = useSurfaceMode();
  const { session, authReady } = useAuth();
  const userId = session?.user?.id ?? null;
  const [trips, setTrips] = useState<Trip[]>([]);
  const [stopCountByTrip, setStopCountByTrip] = useState<
    Record<string, number>
  >({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [cacheState, setCacheState] = useState<'pending' | 'cached' | 'empty'>('pending');
  const [refresh, setRefresh] = useState<ScreenRefreshState>({ settled: false, ok: false, version: 0 });
  const hasDataRef = useRef(false);

  useLayoutEffect(() => {
    if (cacheState !== 'pending' || !userId) return;
    const cached = readScreenCache<TravelScreenData>(userId, 'travel');
    if (cached) {
      setTrips(cached.data.trips as unknown as Trip[]);
      setStopCountByTrip(cached.data.stopCountByTrip);
      hasDataRef.current = true;
      setLoading(false);
      setCacheState('cached');
    } else {
      setCacheState('empty');
    }
  }, [cacheState, userId]);

  useScreenTiming({ screen: 'travel', userId, cacheState, refresh });

  const { entitlements, loading: entLoading } = useEntitlements(
    session?.user?.id
  );
  const canTravel = entitlements.canUseTravel;

  useEffect(() => {
    if (!canTravel) return;
    return registerDesktopPrimaryAction('Plan trip', () => {
      const today = localDateStr(new Date());
      setStartDate((current) => current || today);
      setEndDate((current) => {
        if (current) return current;
        const end = new Date();
        end.setDate(end.getDate() + 2);
        return localDateStr(end);
      });
      setTripIntent('work');
      setTripTimeZone((current) => validTimeZone(current) || deviceTimeZone());
      setError('');
      setCreateOpen(true);
    });
  }, [canTravel]);

  useProRedirect(!entLoading && Boolean(session), canTravel, 'travel');

  const [createOpen, setCreateOpen] = useState(false);
  const createDialogRef = useDialogA11y(() => setCreateOpen(false));
  const [tripIntent, setTripIntent] = useState<'personal' | 'work'>(
    'work'
  );
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [listFilter, setListFilter] = useState<TravelListFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [tripTimeZone, setTripTimeZone] = useState(() => deviceTimeZone());

  useSurfaceReturnState(
    session?.user?.id ? `dokkit.surface-return.${session.user.id}.travel.v1` : null,
    { listFilter, search, selectedDate },
    (saved) => {
      if (!saved || typeof saved !== 'object') return;
      if (
        saved.listFilter === 'active' ||
        saved.listFilter === 'upcoming' ||
        saved.listFilter === 'past' ||
        saved.listFilter === 'all'
      ) {
        setListFilter(saved.listFilter);
      }
      if (typeof saved.search === 'string') setSearch(saved.search);
      if (
        saved.selectedDate === null ||
        (typeof saved.selectedDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(saved.selectedDate))
      ) {
        setSelectedDate(saved.selectedDate);
      }
    },
    !loading,
  );

  const todayStr = localDateStr(new Date());

  const loadTrips = useCallback(async () => {
    if (!userId) return;
    if (!hasDataRef.current) setLoading(true);
    setLoadError(null);

    try {
      const result = await loadTravelScreen(userId);
      if (!result.data) {
        // Keep the last good trips and show the quiet retry state.
        setLoadError(result.error);
        setLoading(false);
        setRefresh((current) => ({ settled: true, ok: false, version: current.version + 1 }));
        return;
      }
      hasDataRef.current = true;
      setTrips(result.data.trips as unknown as Trip[]);
      setStopCountByTrip(result.data.stopCountByTrip);
      setLoading(false);
      setRefresh((current) => ({ settled: true, ok: true, version: current.version + 1 }));
    } catch (e) {
      console.error(e);
      setLoadError("Trips couldn't load — tap to retry");
      setLoading(false);
      setRefresh((current) => ({ settled: true, ok: false, version: current.version + 1 }));
    }
  }, [userId]);

  useEffect(() => {
    if (userId) void loadTrips();
    else if (authReady) setLoading(false);
  }, [authReady, userId, loadTrips]);

  function openCreate() {
    const today = localDateStr(new Date());
    if (!startDate) setStartDate(today);
    if (!endDate) {
      const d = new Date();
      d.setDate(d.getDate() + 2);
      setEndDate(localDateStr(d));
    }
    setTripIntent('work');
    if (!validTimeZone(tripTimeZone)) setTripTimeZone(deviceTimeZone());
    setError('');
    setCreateOpen(true);
  }

  function closeCreate() {
    setCreateOpen(false);
    setError('');
  }

  function applyDatePreset(preset: 'today' | 'weekend' | 'week') {
    const now = new Date();
    const today = localDateStr(now);
    if (preset === 'today') {
      setStartDate(today);
      setEndDate(today);
      return;
    }
    if (preset === 'weekend') {
      const day = now.getDay();
      const toSat = day === 0 ? -1 : 6 - day;
      const sat = new Date(now);
      sat.setDate(now.getDate() + toSat);
      const sun = new Date(sat);
      sun.setDate(sat.getDate() + 1);
      setStartDate(localDateStr(sat));
      setEndDate(localDateStr(sun));
      return;
    }
    const end = new Date(now);
    end.setDate(now.getDate() + 6);
    setStartDate(today);
    setEndDate(localDateStr(end));
  }

  async function createTrip() {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError('Give the trip a name');
      return;
    }
    if (!startDate || !endDate) {
      setError('Pick a start and end date');
      return;
    }
    if (endDate < startDate) {
      setError('End date is before the start date');
      return;
    }

    setError('');
    setSaving(true);

    const { data: tripRow, error: tripError } = await supabase
      .from('trips')
      .insert({
        user_id: session.user.id,
        name: trimmed,
        start_date: startDate,
        end_date: endDate,
        intent: tripIntent,
        time_zone: validTimeZone(tripTimeZone) || deviceTimeZone(),
      })
      .select()
      .single();

    if (tripError || !tripRow) {
      setError(tripError?.message || 'Could not create trip');
      setSaving(false);
      return;
    }

    const dayDates = daysBetween(startDate, endDate);
    const dayStart = tripIntent === 'work' ? '07:30' : '08:00';
    const dayEnd = tripIntent === 'work' ? '17:00' : '20:00';
    const dayRows = dayDates.map((date) => ({
      trip_id: tripRow.id,
      date,
      day_start: dayStart,
      day_end: dayEnd,
    }));

    const { error: daysError } = await supabase
      .from('trip_days')
      .insert(dayRows);

    setSaving(false);
    if (daysError) {
      console.error('Could not save trip days', daysError);
      alert('The trip was not saved because its days could not be created. Check your connection and try again.');
      return;
    }

    setName('');
    setStartDate('');
    setEndDate('');
    setTripIntent('work');
    setTripTimeZone(deviceTimeZone());
    setCreateOpen(false);
    router.push(`/travel/${tripRow.id}`);
  }

  async function deleteTrip(id: string, e?: React.MouseEvent, confirmed = false) {
    e?.stopPropagation();
    e?.preventDefault();
    const tripName = trips.find((trip) => trip.id === id)?.name?.trim() || 'this unnamed trip';
    if (!confirmed && !(await requestConfirm({ message: `Delete the trip "${tripName}" and everything planned in it? This cannot be undone.`, title: 'Delete trip', confirmLabel: 'Delete trip', cancelLabel: 'Keep trip' }))) return;
    await supabase.from('trips').delete().eq('id', id);
    setTrips((prev) => prev.filter((t) => t.id !== id));
  }

  const surface = useMemo(
    () =>
      buildTravelSurfaceModel({
        trips,
        todayStr,
        stopCountByTrip,
      }),
    [trips, todayStr, stopCountByTrip]
  );

  const searchTerm = search.trim().toLowerCase();
  const matchesSearch = useCallback(
    (trip: Trip) => {
      if (!searchTerm) return true;
      return [trip.name, trip.start_date, trip.end_date].some((v) =>
        v.toLowerCase().includes(searchTerm)
      );
    },
    [searchTerm]
  );

  const filterBucket = useCallback(
    (list: TripLike[]) =>
      (list as Trip[]).filter(matchesSearch).filter((trip) =>
        !selectedDate || (trip.start_date <= selectedDate && trip.end_date >= selectedDate)
      ),
    [matchesSearch, selectedDate]
  );

  const sections = useMemo(() => {
    if (listFilter === 'active') {
      return [
        {
          key: 'active',
          title: 'In motion',
          lede: 'Travel regime is on',
          items: filterBucket(surface.active),
        },
      ].filter((s) => s.items.length > 0);
    }
    if (listFilter === 'upcoming') {
      return [
        {
          key: 'upcoming',
          title: 'Ahead',
          lede: null as string | null,
          items: filterBucket(surface.upcoming),
        },
      ].filter((s) => s.items.length > 0);
    }
    if (listFilter === 'past') {
      return [
        {
          key: 'past',
          title: 'Earlier',
          lede: 'Routes and stops stay on file',
          items: filterBucket(surface.past),
        },
      ].filter((s) => s.items.length > 0);
    }
    return [
      {
        key: 'active',
        title: 'In motion',
        lede: surface.active.length ? 'Travel regime is on' : null,
        items: filterBucket(surface.active),
      },
      {
        key: 'upcoming',
        title: 'Ahead',
        lede: null,
        items: filterBucket(surface.upcoming),
      },
      {
        key: 'past',
        title: 'Earlier',
        lede: null,
        items: filterBucket(surface.past),
      },
    ].filter((s) => s.items.length > 0);
  }, [listFilter, surface, filterBucket]);

  const totalVisible = sections.reduce((s, sec) => s + sec.items.length, 0);

  function renderRow(tr: TripLike) {
    const row = surface.rows[tr.id];
    const pressure = row?.pressure ?? 'later';

    return (
      <div key={tr.id} className={'travel-row surface-object pressure-' + pressure}>
        <TripObjectLink
          trip={tr}
          pressure={pressure}
          dateRange={fmtDateRange(tr.start_date, tr.end_date)}
          stopCount={row?.stopCount ?? null}
          phaseLabel={row?.phaseLabel ?? null}
          relativeLine={row?.relativeLine ?? null}
          dayCount={row?.dayCount ?? null}
        />
        <HoldToConfirm
          className="travel-row__delete"
          hint="Hold"
          onClickFallback={(e) => void deleteTrip(tr.id, e)}
          onConfirm={() => void deleteTrip(tr.id)}
          aria-label={'Delete ' + tr.name}
        >
          <TrashIcon />
        </HoldToConfirm>
      </div>
    );
  }

  if (session && (entLoading || !canTravel)) {
    return (
      <div className="app-shell">
        <InstrumentLoadingState label="Loading travel" />
      </div>
    );
  }

  if (!session && authReady) {
    return (
      <div className="app-shell" style={{ paddingTop: 40 }}>
        Sign in to see your trips.
      </div>
    );
  }

  return (
    <div className="app-shell travel-shell" data-surface-root="travel" data-screen-cache={cacheState}>
      <SurfaceHeaderPortal>
        <TravelInstrument
          activeCount={surface.active.length}
          upcomingCount={surface.upcoming.length}
          pastCount={surface.past.length}
          allCount={surface.active.length + surface.upcoming.length + surface.past.length}
          pulseMeta={surface.pulseMeta || null}
          attention={surface.pulseAttention}
          canCreate={canTravel}
          onPlanTrip={openCreate}
        />
      </SurfaceHeaderPortal>

      {isDesktop ? (
        <>
          <DesktopWorkspaceSlot region="navigator">
            <aside className="desk-travel-register">
              <header className="desk-travel-register__heading">
                <span>TRAVEL REGISTER</span>
                <strong>{trips.length} trips</strong>
                <small>{surface.active.length} active · {surface.upcoming.length} ahead</small>
              </header>
              <label className="desk-travel-register__search">
                <span>Find a trip</span>
                <SearchExpand className="search-expand--register" value={search} onChange={setSearch} ariaLabel="Search trips" placeholder="Trip name or date" clearLabel="Clear trip search" />
              </label>
              <div className="desk-travel-register__filters" aria-label="Trip filters">
                {([['all', 'All', trips.length], ['active', 'Active', surface.active.length], ['upcoming', 'Ahead', surface.upcoming.length], ['past', 'Past', surface.past.length]] as const).map(([key, label, count]) => (
                  <button key={key} type="button" className={listFilter === key ? 'is-active' : ''} aria-pressed={listFilter === key} onClick={() => setListFilter(key)}>
                    <strong>{count}</strong><span>{label}</span>
                  </button>
                ))}
              </div>
              <div className="desk-travel-register__date">
                <span>Trip includes day</span>
                <SurfaceDatePicker selectedDate={selectedDate} onChange={setSelectedDate} />
              </div>
              <nav className="desk-travel-register__list" aria-label="Trips" onKeyDown={handleRovingListKeys}>
                <VirtualList
                  items={sections.flatMap((section) => section.items)}
                  getKey={(tripRow) => tripRow.id}
                  estimateSize={50}
                  renderItem={(tripRow) => {
                    const row = surface.rows[tripRow.id];
                    return (
                      <Link key={tripRow.id} href={`/travel/${tripRow.id}`} className="desk-travel-register__item">
                        <span className="desk-travel-register__status" data-state={row?.phase ?? 'upcoming'} />
                        <span className="desk-travel-register__item-copy">
                          <strong>{tripRow.name}</strong>
                          <small>{row?.relativeLine ?? fmtDateRange(tripRow.start_date, tripRow.end_date)}</small>
                        </span>
                        <span className="desk-travel-register__count">{row?.stopCount ?? '—'}</span>
                      </Link>
                    );
                  }}
                />
                {!sections.some((section) => section.items.length > 0) ? <p className="desk-travel-register__empty">No trips match this view.</p> : null}
              </nav>
              <button type="button" className="desk-travel-register__create" onClick={openCreate}>+ Plan a trip</button>
            </aside>
          </DesktopWorkspaceSlot>
          <DesktopWorkspaceSlot region="inspector">
            <aside className="desk-travel-overview">
              <header className="desk-travel-overview__heading"><span>MOVEMENT / OVERVIEW</span><strong>Travel at a glance</strong></header>
              <div className="desk-travel-overview__metrics">
                <div><strong>{surface.active.length}</strong><span>In motion</span></div>
                <div><strong>{surface.upcoming.length}</strong><span>Upcoming</span></div>
                <div><strong>{surface.past.length}</strong><span>Completed</span></div>
                <div><strong>{Object.values(stopCountByTrip).reduce((sum, count) => sum + count, 0)}</strong><span>Planned stops</span></div>
              </div>
              <section className="desk-travel-overview__section">
                <h2>Current position</h2>
                <p>{surface.depthRead}</p>
                {surface.featured ? <Link href={`/travel/${surface.featured.id}`}>{surface.featured.name} <small>{surface.rows[surface.featured.id]?.relativeLine}</small></Link> : <p>No active or upcoming trip.</p>}
              </section>
              {surface.consequenceLine ? <section className="desk-travel-overview__section"><h2>Day impact</h2><p>{surface.consequenceLine}</p></section> : null}
              <section className="desk-travel-overview__section">
                <h2>Daily movement <InfoTip label="About daily movement">Commutes and local travel are assessed separately from multi-day trip plans.</InfoTip></h2>
                <Link href="/preferences">Work location settings</Link>
              </section>
            </aside>
          </DesktopWorkspaceSlot>
        </>
      ) : null}

      {!isDesktop ? <div className="surface-controls surface-controls--instrument" data-surface-controls="travel">
        {!loading ? <SurfaceDatePicker selectedDate={selectedDate} onChange={setSelectedDate} /> : null}
        <ExperienceFilterBar
            ariaLabel="Travel filters"
            value={listFilter}
            onChange={setListFilter}
            options={[
              { key: 'all', label: 'All', count: trips.length },
              { key: 'active', label: 'Active', count: surface.active.length },
              { key: 'upcoming', label: 'Ahead', count: surface.upcoming.length },
              { key: 'past', label: 'Past', count: surface.past.length },
            ]}
          />

        <SearchExpand className="search-expand--surface" inputClassName="surface-search" value={search} onChange={setSearch} ariaLabel="Search trips" placeholder="Search trips" clearLabel="Clear trip search" />
      </div> : null}


      {loadError ? (
        <button type="button" className="ins-surface-state ins-surface-state--error ins-surface-state--retry" onClick={() => void loadTrips()} aria-live="assertive" data-state-action="retry">
          {loadError}
        </button>
      ) : null}

      <SkeletonSwap loading={loading && !loadError} label="Loading trips" skeleton={<InstrumentLoadingState label="Loading trips" rows={6} />}>
      {trips.length === 0 ? (
        loadError ? null : (
        <SharedEmptyState
          className="travel-empty"
          title="No trips yet"
          description="A single timed event with an address stays on your day. A multi-day or multi-stop event can become a trip — plan one from the button above."
        />)
      ) : totalVisible === 0 ? (
        <SharedEmptyState
          filtered
          className={search.trim() ? 'search-results-fade' : ''}
          title="Nothing in this view"
          description="Try another filter, or clear search."
          action={<button type="button" className="btn btn-steel" onClick={() => { setSearch(''); setListFilter('all'); setSelectedDate(null); }}>Clear filters</button>}
        />
      ) : (
        <div className={`travel-workspace${search.trim() ? ' search-results-fade' : ''}`}>
          {sections.map((sec) => (
            <section key={sec.key} className="trip-section ins-list-section">
              <header>
                <h2>{sec.title}</h2>
                <PopNumber className="trip-section-count" value={sec.items.length} />
              </header>
              {sec.lede ? <p className="trip-section-lede">{sec.lede}</p> : null}
              <VelocityTilt className="trip-list-maybach ins-object-list">{sec.items.map(renderRow)}</VelocityTilt>
            </section>
          ))}
        </div>
      )}
      </SkeletonSwap>

      <DailyMobilityPanel date={selectedDate || todayStr} variant={isDesktop ? 'panel' : 'dayTool'} />

      {createOpen && (
        <div className="sheet-backdrop" onClick={closeCreate}>
          <div
            ref={createDialogRef}
            className="capture-sheet travel-plan-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="Plan a trip"
          >
            <div className="task-detail-header travel-plan-sheet__header">
              <div className="settings-panel-title">Plan a trip</div>
              <button type="button" className="gear-btn travel-plan-sheet__close" onClick={closeCreate} aria-label="Close">
                <CloseIcon />
              </button>
            </div>
            <p className="travel-plan-sheet__rule">Only for events that span several days or have multiple stops. A single timed event with an address stays on your day.</p>

            <div className="sheet-body">
              <label className="field-label" htmlFor="trip-plan-name">Name</label>
              <input
                id="trip-plan-name"
                className="field-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Wellington site week"
                autoFocus
              />

              <span className="field-label" style={{ marginTop: 14, display: 'block' }}>
                Intent
              </span>
              <div className="surface-filters" style={{ marginBottom: 8 }}>
                <button
                  type="button"
                  className={tripIntent === 'work' ? 'surface-filter is-active' : 'surface-filter'}
                  onClick={() => setTripIntent('work')}
                >
                  Work
                </button>
                <button
                  type="button"
                  className={
                    tripIntent === 'personal' ? 'surface-filter is-active' : 'surface-filter'
                  }
                  onClick={() => setTripIntent('personal')}
                >
                  Personal
                </button>
              </div>

              <label className="travel-plan-sheet__clock" htmlFor="trip-plan-time-zone">
                <span className="field-label">Trip clock</span>
                <select
                  id="trip-plan-time-zone"
                  className="field-input"
                  value={tripTimeZone}
                  onChange={(e) => setTripTimeZone(e.target.value)}
                >
                  {timeZoneOptions(tripTimeZone).map((zone) => (
                    <option key={zone} value={zone}>{zone}</option>
                  ))}
                </select>
              </label>

              <span className="field-label" style={{ marginTop: 14, display: 'block' }}>
                Dates
              </span>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 8 }}>
                <button type="button" className="meeting-pill" onClick={() => applyDatePreset('today')}>
                  Today
                </button>
                <button
                  type="button"
                  className="meeting-pill"
                  onClick={() => applyDatePreset('weekend')}
                >
                  Weekend
                </button>
                <button type="button" className="meeting-pill" onClick={() => applyDatePreset('week')}>
                  Week
                </button>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <label style={{ flex: 1, minWidth: 0 }}>
                  <span className="field-label">Start date</span>
                  <input
                    type="date"
                    className="field-input"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </label>
                <label style={{ flex: 1, minWidth: 0 }}>
                  <span className="field-label">End date</span>
                  <input
                    type="date"
                    className="field-input"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </label>
              </div>

              {error ? (
                <p style={{ color: 'var(--danger)', fontSize: 13, marginTop: 10 }}>{error}</p>
              ) : null}

              <button
                type="button"
                className="btn btn-steel travel-plan-sheet__submit"
                style={{ marginTop: 16, width: '100%' }}
                disabled={saving}
                onClick={createTrip}
              >
                {saving ? 'Creating…' : 'Create trip'}
              </button>
            </div>
          </div>
        </div>
      )}


    </div>
  );
}
