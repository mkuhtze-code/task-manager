'use client';

/**
 * Today banner — a focused command surface for the shape and pace of the day.
 */

import type { DayObjectCommitment } from '@/lib/today/dayObject';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { fmtClock, fmtMins } from '@/lib/timeFormat';
import { TodayInstrument } from '@/components/today/TodayInstrument';
import { DayDialLauncher } from '@/components/today/DayDialLauncher';
import { makeFallbackDayDialData, type DayDialData, type DayDialSegment } from '@/lib/today/dayDial';
import { formatTodayCapacity } from '@/lib/todayCapacityPresentation';
import { SectionGlyph, TEAMS_NAV_ITEM } from '@/components/SurfaceNav';
import { useTeamsNav } from '@/components/teams/TeamNavProvider';
import { PopNumber } from '@/lib/ui/motion';
import PageHeader, { FitText } from '@/components/PageHeader';

export type TodayDayDepth = {
  clockRemainingMins: number;
  /** Remaining workday minutes; fixed commitments are counted in committedMins. */
  usableMins: number;
  fixedMins: number;
  /** Full remaining task demand, including all-day anchors and overflow. */
  plannedTaskMins: number;
  travelMins: number;
  committedMins: number;
  fitsNow: string[];
  dayRead: string | null;
  commitmentMarkers?: Array<{
    startPct: number;
    endPct: number;
    label: string;
  }>;
};

export function TodayHeader(props: {
  overloaded: boolean;
  weekdayLabel: string;
  dateOnlyLabel: string;
  isWorkDay: boolean;
  minutesLeftToday: number;
  remainingWorkMins: number;
  nowPercent: number;
  planWidthPercent: number;
  workStart: string;
  workEnd: string;
  geoAware: boolean;
  recalculatingRoute: boolean;
  currentBaseLabel: string | null;
  onRecalcRoute: () => void;
  routeError: string | null;
  hasRoute: boolean;
  routeDriveMins?: number;
  onViewMap: () => void;
  datePickerControl?: ReactNode;
  selectedDateView?: boolean;
  selectedDateLabel?: 'Past day' | 'Upcoming day';
  userId: string;
  commitments: DayObjectCommitment[];
  onRealityCheck?: () => void;
  showRealityCheck?: boolean;
  showCloseDayOnToday?: boolean;
  realityCheckMessage?: string | null;
  isDesktop?: boolean;
  loading?: boolean;
  compactDayObject?: boolean;
  onDockIt?: () => void;
  orderHint?: string | null;
  deskContext?: {
    mode: 'day' | 'task';
    openCount: number;
    timedCount: number;
    nextCommitment?: { title: string; when: string } | null;
    jobsWithOpen?: number;
    meetingsToday?: number;
    travelSummary?: string | null;
    sortModeLabel?: string | null;
    taskRemainingMins?: number;
    taskEstimateMins?: number;
    taskJobName?: string | null;
    taskPlace?: string | null;
    taskActive?: boolean;
    taskSubsDone?: number;
    taskSubsTotal?: number;
  } | null;
  dayDepth?: TodayDayDepth | null;
  dial?: DayDialData | null;
  onOpenTask?: (taskId: string) => void;
  onEditCommitment?: (meetingId: string) => void;
  onOpenSegment?: (segment: DayDialSegment) => void;
  onPullTaskIntoGap?: (taskId: string, startMs: number) => Promise<boolean | void> | boolean | void;
  moreContent?: ReactNode;
  patternInsight?: {
    taskText: string;
    patternLabel: string;
    sampleCount: number;
    plannedMins: number;
    learnedMins: number;
    deltaMins: number;
  } | null;
}) {
  const {
    overloaded,
    weekdayLabel,
    dateOnlyLabel,
    isWorkDay,
    minutesLeftToday,
    remainingWorkMins,
    workStart,
    workEnd,
    geoAware,
    recalculatingRoute,
    onRecalcRoute,
    routeError,
    hasRoute,
    routeDriveMins = 0,
    onViewMap,
    datePickerControl,
    selectedDateView = false,
    selectedDateLabel,
    commitments,
    onRealityCheck,
    showRealityCheck,
    showCloseDayOnToday = false,
    realityCheckMessage,
    isDesktop = false,
    loading = false,
    compactDayObject = true,
    onDockIt,
    deskContext = null,
    dayDepth = null,
    dial = null,
    onOpenTask,
    onEditCommitment,
    onOpenSegment,
    onPullTaskIntoGap,
    patternInsight = null,
    moreContent = null,
  } = props;

  const [toolsOpen, setToolsOpen] = useState(false);
  const closeDayMenuAvailable = Boolean(onRealityCheck && showRealityCheck) && !selectedDateView;
  const closeDayPromptVisible = closeDayMenuAvailable && Boolean(showCloseDayOnToday);
  const [depthOpen, setDepthOpen] = useState(false);
  const [headerCollapsed, setHeaderCollapsed] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const { hasTeam } = useTeamsNav();

  const depth = dayDepth;
  const usable = depth?.usableMins ?? minutesLeftToday;
  const committed = depth?.committedMins ?? remainingWorkMins;
  const overBy = Math.max(committed - usable, 0);
  const planned =
    depth?.plannedTaskMins ??
    Math.max(
      remainingWorkMins - (depth?.fixedMins ?? 0) - (depth?.travelMins ?? 0),
      0
    );
  const fixed = depth?.fixedMins ?? 0;
  const travel = depth?.travelMins ?? (geoAware ? routeDriveMins : 0);
  const capacityTotal = Math.max(usable, planned + fixed + travel, 1);
  const capacityPresentation = formatTodayCapacity({ overloaded, isWorkDay, minutesLeftToday: Math.max(usable, 0), remainingWorkMins: committed });
  const dialData =
    dial ??
    makeFallbackDayDialData({
      committedMins: committed,
      workdayLeftMins: Math.max(usable, 0),
      isWorkDay,
    });
  const plannedPct = Math.min((planned / capacityTotal) * 100, 100);
  const fixedPct = Math.min((fixed / capacityTotal) * 100, Math.max(100 - plannedPct, 0));
  const travelPct = Math.min((travel / capacityTotal) * 100, Math.max(100 - plannedPct - fixedPct, 0));
  const committedPct = Math.min(plannedPct + fixedPct + travelPct, 100);
  const freePct = Math.max(100 - committedPct, 0);

  const dayRead =
    depth?.dayRead ??
    (!isWorkDay
      ? 'Outside your usual work hours.'
      : overloaded
        ? 'This no longer fits today.'
        : remainingWorkMins <= 0
          ? 'Your day is clear.'
          : usable > remainingWorkMins + 30
            ? `About ${fmtMins(usable)} clear.`
            : usable < remainingWorkMins
              ? 'The afternoon is tight.'
              : 'Your day is on track.');

  const nextCommitment = deskContext?.nextCommitment;
  const clockPct = Math.max(0, Math.min(props.nowPercent * 100, 100));
  const planPct = Math.max(0, Math.min(props.planWidthPercent * 100, 100 - clockPct));
  const workStartMinutes = (() => {
    const [h, m] = workStart.split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  })();
  const workEndMinutes = (() => {
    const [h, m] = workEnd.split(':').map(Number);
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  })();
  const workSpan = Math.max(workEndMinutes - workStartMinutes, 1);
  const timeMarkers = commitments
    .filter((c) => !c.all_day && c.scheduled !== false)
    .map((c) => {
      const start = new Date(c.start_at);
      const end = new Date(c.end_at);
      const startMins = start.getHours() * 60 + start.getMinutes();
      const endMins = end.getHours() * 60 + end.getMinutes();
      const left = Math.max(0, Math.min(((startMins - workStartMinutes) / workSpan) * 100, 100));
      const right = Math.max(left, Math.min(((endMins - workStartMinutes) / workSpan) * 100, 100));
      return { ...c, left, width: Math.max(right - left, 1.2), time: fmtClock(`${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`) };
    })
    .filter((c) => c.left < 100 && c.left + c.width > 0)
    .slice(0, 8);
  const dayReadWithCommitment =
    nextCommitment && !overloaded
      ? `${dayRead.replace(/\.$/, '')} · ${nextCommitment.when}.`
      : dayRead;

  // Data adapters for the unified shared header slots (same geometry on Today,
  // Jobs, Meetings and Travel).
  const freeMins = Math.max(usable - committed, 0);
  const workdaySpanLabel = isWorkDay
    ? `${fmtClock(workStart)}–${fmtClock(workEnd)} workday`
    : 'Outside usual work hours';
  const capacityStateLabel =
    capacityPresentation.state === 'over'
      ? 'Over capacity'
      : capacityPresentation.state === 'clear'
        ? 'Day clear'
        : capacityPresentation.state === 'outside'
          ? 'Outside hours'
          : 'Time left';
  const capacityCompactLabel =
    capacityPresentation.state === 'available'
      ? capacityPresentation.primary.replace(/^About\s+/, '')
      : capacityPresentation.state === 'over'
        ? capacityPresentation.primary.replace(/^About\s+/, '').replace(/\s+short$/, ' short')
        : capacityPresentation.state === 'outside'
          ? 'Day off'
          : 'Clear';
  const capacitySignalClass = capacityCompactLabel.length > 9
    ? 'page-header__signal page-header__signal--long'
    : 'page-header__signal';

  function commitmentWindow(c: {
    start_at: string;
    end_at: string;
    all_day: boolean;
  }): string {
    if (c.all_day) return 'All day';
    const start = new Date(c.start_at);
    const end = new Date(c.end_at);
    const startLabel = fmtClock(
      `${String(start.getHours()).padStart(2, '0')}:${String(start.getMinutes()).padStart(2, '0')}`
    );
    const endLabel = fmtClock(
      `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`
    );
    return `${startLabel} – ${endLabel}`;
  }

  if (!isDesktop) {
    return (
      <div className={`today-redesign-mobile${overloaded && !selectedDateView ? ' is-over' : ''}`} data-testid="today-redesign-mobile">
        <TodayInstrument
          weekdayLabel={weekdayLabel}
          dateOnlyLabel={dateOnlyLabel}
          isWorkDay={isWorkDay}
          minutesLeftToday={Math.max(usable, 0)}
          remainingWorkMins={committed}
          overloaded={overloaded}
          fixedLoadMins={fixed}
          plannedTaskMins={planned}
          readoutMeta={workdaySpanLabel}
          loading={loading}
          datePickerControl={datePickerControl}
          selectedDateView={selectedDateView}
          selectedDateLabel={selectedDateLabel}
          readLabel={dayReadWithCommitment}
          dial={dialData}
          onOpenTask={onOpenTask}
          onAddWork={onDockIt}
          onOpenMap={onViewMap}
          onEditCommitment={onEditCommitment}
          onOpenSegment={onOpenSegment}
          onPullTaskIntoGap={onPullTaskIntoGap}
          secondary={
            <div className={`today-redesign-mobile__controls${hasTeam ? ' has-teams' : ''}`} data-testid="today-header-utility-row">
              {closeDayPromptVisible ? (
                <button type="button" className="today-closeout-primary" data-walkthrough="close-day" onClick={onRealityCheck}>
                  <span className="today-closeout-primary__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                  </span>
                  <span className="today-closeout-primary__copy"><strong>Close the day</strong><span>Planned vs actual</span></span>
                </button>
              ) : null}
              <div className={`today-redesign-mobile__quick-actions${hasTeam ? ' has-teams' : ''}`}>
                {hasTeam ? (
                  <Link
                    href={TEAMS_NAV_ITEM.path}
                    prefetch={false}
                    className="today-teams-link"
                    data-testid="today-teams-control"
                    aria-label="Teams"
                  >
                    <span className="today-teams-link__icon" aria-hidden="true">
                      <SectionGlyph surface="teams" />
                    </span>
                    <span className="today-teams-link__label">Teams</span>
                  </Link>
                ) : null}
                <button type="button" className="today-more-btn" aria-expanded={toolsOpen} aria-controls="today-mobile-overflow" aria-label="More" title={toolsOpen ? 'Close tools' : 'More tools'} onClick={() => setToolsOpen(value => !value)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.5" fill="currentColor" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><circle cx="19" cy="12" r="1.5" fill="currentColor" /></svg>
                  <span className="today-more-btn__label">More</span>
                </button>
              </div>
              {toolsOpen ? (
                <section id="today-mobile-overflow" className="today-redesign-mobile__tools today-tools-panel" aria-label="Today tools" data-testid="today-tools-panel">
                  <div className="today-tools-panel__heading"><strong>Day tools</strong><span>Places, route and close-out</span></div>
                  <div className="today-tools-panel__grid">
                    <button className="today-tool-card" type="button" aria-label="Open map" onClick={() => { onViewMap(); setToolsOpen(false); }}>
                      <span className="today-tool-card__icon" aria-hidden="true">⌖</span>
                      <span className="today-tool-card__copy"><strong>Map</strong><small>{travel > 0 ? `About ${fmtMins(travel)} driving` : hasRoute ? 'Stops ordered by place' : 'View places and route'}</small></span>
                      <span className="today-tool-card__action">Open</span>
                    </button>
                    {closeDayMenuAvailable ? (
                      <button className="today-tool-card" type="button" data-walkthrough="close-day" onClick={() => { onRealityCheck?.(); setToolsOpen(false); }}>
                        <span className="today-tool-card__icon" aria-hidden="true">✓</span>
                        <span className="today-tool-card__copy"><strong>Close the day</strong><small>{realityCheckMessage || 'Planned vs what happened'}</small></span>
                        <span className="today-tool-card__action">Open</span>
                      </button>
                    ) : null}
                    {geoAware ? (
                      <button className="today-tool-card" type="button" aria-label={recalculatingRoute ? "Updating route" : "Refresh route"} onClick={onRecalcRoute} disabled={recalculatingRoute}>
                        <span className="today-tool-card__icon" aria-hidden="true">↻</span>
                        <span className="today-tool-card__copy"><strong>Update route</strong><small>{recalculatingRoute ? 'Updating route…' : routeError || (hasRoute ? 'Refresh drive times and order' : 'Calculate route details')}</small></span>
                        <span className="today-tool-card__action">{recalculatingRoute ? 'Working' : 'Update'}</span>
                      </button>
                    ) : null}
                  </div>
                  {moreContent ? <div className="today-tools-panel__mobility">{moreContent}</div> : null}
                </section>
              ) : null}
            </div>
          }
        />
      </div>
    );
  }

  if (compactDayObject) {
    return (
      <PageHeader
        surface="today"
        className={`today-day-object-header today-day-object-header--desktop${overloaded && !selectedDateView ? ' is-over' : ''}`}
        ariaLabel={selectedDateView ? `${selectedDateLabel ?? "Selected day"} context` : "Today context"}
        role="banner"
        testId="today-day-object-header"
        eyebrow={selectedDateView ? (selectedDateLabel ?? 'Selected day') : isWorkDay ? 'Workday' : 'Day off'}
        title={selectedDateView ? selectedDateLabel ?? 'Selected day' : 'Today'}
        supporting={
          <>
            <p className="page-header__line-one">{weekdayLabel}, {dateOnlyLabel}</p>
            {!selectedDateView ? <p className="page-header__line-two">{dayReadWithCommitment}</p> : null}
          </>
        }
        asideClassName="today-day-object-header__dial-wrap"
        badge={selectedDateView ? (
          <span className="page-header__readout" data-testid="today-capacity-gauge" hidden />
        ) : (
          <DayDialLauncher
            triggerClassName={`page-header__readout today-day-object-header__dial today-capacity-gauge${loading ? ' motion-organic-shimmer' : ''}`}
            triggerTestId="today-capacity-gauge"
            triggerData={{ 'data-capacity-state': capacityPresentation.state }}
            dial={dialData}
            weekdayLabel={weekdayLabel}
            dateOnlyLabel={dateOnlyLabel}
            readLabel={dayReadWithCommitment}
            onOpenTask={onOpenTask}
            onAddWork={onDockIt}
            onOpenMap={onViewMap}
            onEditCommitment={onEditCommitment}
            onOpenSegment={onOpenSegment}
            onPullTaskIntoGap={onPullTaskIntoGap}
          >
            <span className="page-header__readout-label">{capacityStateLabel}</span>
            <FitText as="strong" className={capacitySignalClass}>{capacityCompactLabel}</FitText>
            <span className="page-header__meta">{workdaySpanLabel}</span>
          </DayDialLauncher>
        )}
        stats={!selectedDateView ? [
          { label: 'COMMITTED', value: loading ? '—' : <PopNumber value={fmtMins(Math.max(committed, 0))} /> },
          { label: 'WORK LEFT', value: loading ? '—' : <PopNumber value={isWorkDay ? fmtMins(Math.max(usable, 0)) : 'Off'} /> },
          { label: 'TASK LOAD', value: loading ? '—' : planned > 0 ? fmtMins(planned) : 'None' },
          { label: 'FREE', value: loading ? '—' : fmtMins(freeMins) },
        ] : undefined}
        context="DAY PLAN"
        actions={datePickerControl ? <div className="ins-today-instrument__date-control">{datePickerControl}</div> : null}
        after={
          <>
            <div className="today-day-object-header__controls" data-testid="today-header-utility-row">
              {closeDayPromptVisible ? <button type="button" className="today-closeout-primary today-closeout-primary--desktop" data-walkthrough="close-day" onClick={onRealityCheck}><strong>Close the day</strong><span>Planned vs actual</span></button> : null}
              <div className="today-day-object-header__actions">
                <button type="button" className="today-more-btn" aria-expanded={toolsOpen} aria-controls="today-desktop-overflow" aria-label="More" title={toolsOpen ? 'Close tools' : 'More tools'} onClick={() => setToolsOpen((value) => !value)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.5" fill="currentColor" /><circle cx="12" cy="12" r="1.5" fill="currentColor" /><circle cx="19" cy="12" r="1.5" fill="currentColor" /></svg>
                  <span className="today-more-btn__label">More</span>
                </button>
              </div>
            </div>
            {depthOpen && !selectedDateView ? (
              <section className="today-day-object-header__context" aria-label="Day context">
                <div className="today-day-object-header__context-heading">
                  <strong>{dayRead}</strong><span>{isWorkDay ? `${fmtClock(workStart)}–${fmtClock(workEnd)} workday` : 'Outside usual work hours'}</span>
                </div>
                {patternInsight ? (
                  <div className="today-day-object-header__pattern">
                    <span>LEARNED PATTERN · {patternInsight.sampleCount} examples</span>
                    <strong>{patternInsight.deltaMins > Math.max(10, patternInsight.plannedMins * 0.15)
                      ? `Plan is short by ${fmtMins(patternInsight.deltaMins)}`
                      : patternInsight.deltaMins < -Math.max(10, patternInsight.plannedMins * 0.15)
                        ? `Plan allows ${fmtMins(Math.abs(patternInsight.deltaMins))} extra`
                        : 'Plan matches your usual pace'}</strong>
                    <p>{patternInsight.patternLabel}: planned {fmtMins(patternInsight.plannedMins)}, learned {fmtMins(patternInsight.learnedMins)}.</p>
                  </div>
                ) : <p>No reliable repeat-work signal yet.</p>}
                {depth?.fitsNow.length ? <div className="today-day-object-header__fits"><span>Could fit in the remaining time</span><ul>{depth.fitsNow.slice(0, 3).map((item, index) => <li key={index}>{item}</li>)}</ul></div> : null}
              </section>
            ) : null}
            {toolsOpen ? (
              <section id="today-desktop-overflow" className="today-day-object-header__tools today-tools-panel" aria-label="Today tools" data-testid="today-tools-panel">
                <div className="today-tools-panel__heading"><strong>Tools</strong><span>Map, day and route</span></div>
                <div className="today-tools-panel__grid">
                  <button className="today-tool-card" type="button" onClick={() => { onViewMap(); setToolsOpen(false); }}>
                    <span className="today-tool-card__icon" aria-hidden="true">⌖</span>
                    <span className="today-tool-card__copy"><strong>Map</strong><small>{travel > 0 ? `About ${fmtMins(travel)} driving` : hasRoute ? 'Stops ordered by place' : 'View places and route'}</small></span>
                    <span className="today-tool-card__action">Open</span>
                  </button>
                  {closeDayMenuAvailable ? (
                    <button className="today-tool-card" type="button" data-walkthrough="close-day" onClick={() => { onRealityCheck?.(); setToolsOpen(false); }}>
                      <span className="today-tool-card__icon" aria-hidden="true">✓</span>
                      <span className="today-tool-card__copy"><strong>Close the day</strong><small>{realityCheckMessage || 'Planned vs what happened'}</small></span>
                      <span className="today-tool-card__action">Open</span>
                    </button>
                  ) : null}
                  {geoAware ? (
                    <button className="today-tool-card" type="button" onClick={onRecalcRoute} disabled={recalculatingRoute}>
                      <span className="today-tool-card__icon" aria-hidden="true">↻</span>
                      <span className="today-tool-card__copy"><strong>Update route</strong><small>{recalculatingRoute ? 'Updating route…' : routeError || (hasRoute ? 'Refresh drive times and order' : 'Calculate route details')}</small></span>
                      <span className="today-tool-card__action">{recalculatingRoute ? 'Working' : 'Update'}</span>
                    </button>
                  ) : null}
                </div>
                {moreContent ? <div className="today-tools-panel__mobility">{moreContent}</div> : null}
                {!selectedDateView ? <button className="today-tools-panel__context-toggle" type="button" aria-expanded={depthOpen} onClick={() => setDepthOpen((value) => !value)}>{depthOpen ? 'Hide day context' : 'Day context'}</button> : null}
              </section>
            ) : null}
          </>
        }
      />
    );
  }

  return (
    <header
      className={[
        'today-header-card',
        'today-day-header',
        isDesktop ? 'today-day-header-desk' : 'today-day-header-mobile',
        overloaded && !selectedDateView ? 'is-over' : '',
        headerCollapsed ? 'today-header-collapsed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <section className="today-banner-core" aria-label="Today's plan">
        <div className="today-banner-hero">
          <div className="today-banner-date">
            <span className="today-banner-overline">{selectedDateView ? "SELECTED DAY" : "YOUR DAY, IN VIEW"}</span>
            <h1 className="today-banner-title motion-text-reveal">{weekdayLabel}<span>{dateOnlyLabel}</span></h1>
            <p className="today-banner-read">{selectedDateView ? "Everything assigned to this day." : dayReadWithCommitment}</p>
          </div>
          <div className="today-banner-side">
            <div className="today-banner-clock" hidden={selectedDateView}>
              <span className="today-banner-clock-label">TIME REMAINING</span>
              <strong>{fmtMins(Math.max(minutesLeftToday, 0))}</strong>
              <span className="today-banner-clock-caption">{isWorkDay ? `of your ${fmtClock(workStart)}–${fmtClock(workEnd)} workday` : 'outside your usual workday'}</span>
            </div>
            <div className="today-banner-actions">
              {isDesktop && onDockIt ? <button type="button" className="today-banner-add" onClick={onDockIt}>+ Add</button> : null}
              <button type="button" className="today-depth-toggle" hidden={selectedDateView} aria-expanded={depthOpen} aria-controls="today-day-depth" onClick={() => setDepthOpen((v) => !v)}>{depthOpen ? "Hide day depth" : "Day depth"}</button>
              {isDesktop ? (
                <>
                  {datePickerControl}
                  <button type="button" className="experience-icon-action" aria-label="Open map" title="Open map" onClick={onViewMap}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 6.5 5-2 7 2 5-2v13l-5 2-7-2-5 2z"/><path d="M8.5 4.5v13M15.5 6.5v13"/></svg>
                  </button>
                  <button type="button" className="today-tools-btn" aria-label="Tools" aria-expanded={toolsOpen} onClick={() => setToolsOpen((v) => !v)}><span className="today-tools-dots" aria-hidden /></button>
                </>
              ) : (
                <>
                  {datePickerControl}
                  <button type="button" className="today-map-btn" aria-label="Open map" title="Open map" onClick={() => { onViewMap(); setToolsOpen(false); }}>
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3.5 6.5 5-2 7 2 5-2v13l-5 2-7-2-5 2z" /><path d="M8.5 4.5v13M15.5 6.5v13" /></svg>
                  </button>
                  {closeDayPromptVisible ? (
                    <button type="button" className="today-reality-note-btn" aria-label="Close the day" title="Close the day" onClick={() => onRealityCheck?.()}>
                      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h8l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-10A1.5 1.5 0 0 1 6 20V5A1.5 1.5 0 0 1 7.5 3.5Z" /><path d="M14.5 3.8V8H19M9 13l2 2 4-4" /></svg>
                      <span>Close the day</span>
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </div>
        <div className="today-capacity-summary" aria-label="Work capacity" hidden={selectedDateView}>
          <div className="today-capacity-summary-item">
            <span>Task demand</span>
            <strong>{planned > 0 ? fmtMins(planned) : 'No estimated demand'}</strong>
          </div>
          <div className="today-capacity-summary-item">
            <span>Workday left</span>
            <strong>{fmtMins(Math.max(usable, 0))}</strong>
          </div>
          {overloaded ? (
            <p className="today-capacity-summary-read is-over">
              Over capacity by {fmtMins(overBy)}
            </p>
          ) : null}
        </div>
        <div className="today-timebar-wrap" hidden={selectedDateView}>
          <div className="today-timebar-topline">
            <span className="today-timebar-title">DAY TIMELINE</span>
            <span className="today-timebar-state"><PopNumber value={overloaded ? `Over capacity by ${fmtMins(overBy)}` : `${fmtMins(Math.max(usable, 0))} workday left`} /></span>
            <button type="button" className="today-timeline-toggle" aria-expanded={timelineOpen} aria-controls="today-timebar-details" onClick={() => setTimelineOpen((value) => !value)}>
              {timelineOpen ? 'Hide' : 'Timeline'}
            </button>
          </div>
          <div id="today-timebar-details" className="today-timebar-details" hidden={!timelineOpen}>
          <div className="today-timebar" role="img" aria-label={`Workday from ${fmtClock(workStart)} to ${fmtClock(workEnd)}, current time position ${Math.round(clockPct)} percent`}>
            <span className="today-timebar-elapsed" style={{ width: `${clockPct}%` }} />
            <span className="today-timebar-plan" style={{ left: `${clockPct}%`, width: `${planPct}%` }} />
            {planPct > 0 ? <span className="today-timeline-relay" style={{ left: `${clockPct}%`, width: `${planPct}%` }} aria-hidden="true" /> : null}
            {timeMarkers.map((marker) => (
              <span key={marker.id} className={`today-timebar-event ${marker.kind === 'meeting' ? 'is-meeting' : 'is-calendar'}`} style={{ left: `${marker.left}%`, width: `${marker.width}%` }} title={`${marker.time} · ${marker.title}`} />
            ))}
            <span className="today-timebar-now" style={{ left: `${clockPct}%` }}><i /></span>
          </div>
          <div className="today-timebar-axis"><span>{fmtClock(workStart)}</span><span>NOW</span><span>{fmtClock(workEnd)}</span></div>
          {timeMarkers.length > 0 ? (
            <div className="today-timebar-events">
              {timeMarkers.slice(0, 3).map((marker) => (
                <div className="today-timebar-event-label" key={marker.id}>
                  <i className={marker.kind === 'meeting' ? 'is-meeting' : 'is-calendar'} />
                  <span>{marker.time}</span>
                  <strong>{marker.title}</strong>
                </div>
              ))}
              {timeMarkers.length > 3 ? <span className="today-timebar-more">+{timeMarkers.length - 3} more</span> : null}
            </div>
          ) : (
            <p className="today-timebar-empty">No fixed commitments on your timeline</p>
          )}
          </div>
        </div>
        <button
          type="button"
          className="today-header-collapse-toggle"
          aria-expanded={!headerCollapsed}
          aria-label={headerCollapsed ? 'Expand day header' : 'Collapse day header'}
          title={headerCollapsed ? 'Expand header' : 'Collapse header'}
          onClick={() => setHeaderCollapsed((value) => !value)}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d={headerCollapsed ? "m6 14 6-6 6 6" : "m6 10 6 6 6-6"} /></svg>
        </button>
      </section>

      <div className="today-glance" aria-label="Day at a glance" hidden={selectedDateView}>
        <div className="today-glance-item">
          <span className="today-glance-label">Task demand</span>
          <strong className="today-glance-value">{planned > 0 ? fmtMins(planned) : 'No estimated demand'}</strong>
        </div>
        <div className="today-glance-item">
          <span className="today-glance-label">Commitments</span>
          <strong className="today-glance-value">{commitments.length}</strong>
        </div>
        {travel > 0 ? (
          <div className="today-glance-item">
            <span className="today-glance-label">Travel</span>
            <strong className="today-glance-value">~{fmtMins(travel)}</strong>
          </div>
        ) : null}
        {deskContext ? (
          <div className="today-glance-item">
            <span className="today-glance-label">Open tasks</span>
            <strong className="today-glance-value">{deskContext.openCount}</strong>
          </div>
        ) : null}
        {nextCommitment ? (
          <div className="today-glance-next">
            <span className="today-glance-label">Next up</span>
            <strong className="today-glance-value">{nextCommitment.title}</strong>
            <span className="today-glance-note">{nextCommitment.when}</span>
          </div>
        ) : null}
      </div>

      <div id="today-day-depth" className="today-day-depth-panel" hidden={!depthOpen || selectedDateView}>
          <section className="today-day-shape" aria-label="Day depth">
            <div className="today-depth-heading">
              <div className="today-depth-heading-copy">
                <strong>What your history says</strong>
                <span>{isWorkDay ? `${fmtClock(workStart)}–${fmtClock(workEnd)} workday` : 'Outside usual work hours'}</span>
              </div>
              <button type="button" className="today-overlay-close" aria-label="Close day depth" title="Close" onClick={() => setDepthOpen(false)}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
              </button>
            </div>
            {patternInsight ? (
              <aside className="today-pattern-insight" aria-label="Learned work pattern">
                <div className="today-pattern-insight-top">
                  <span className="today-pattern-eyebrow">A pattern worth noticing</span>
                  <span className="today-pattern-sample">{patternInsight.sampleCount} timed examples</span>
                </div>
                <strong className="today-pattern-headline">
                  {patternInsight.deltaMins > Math.max(10, patternInsight.plannedMins * 0.15)
                    ? `Plan is short by ${fmtMins(patternInsight.deltaMins)}`
                    : patternInsight.deltaMins < -Math.max(10, patternInsight.plannedMins * 0.15)
                      ? `Plan allows ${fmtMins(Math.abs(patternInsight.deltaMins))} extra`
                      : 'Plan matches your usual pace'}
                </strong>
                <p>
                  Across {patternInsight.sampleCount} measured examples of <b>{patternInsight.patternLabel}</b>,
                  Dokkit expects about <b>{fmtMins(patternInsight.learnedMins)}</b> for “{patternInsight.taskText}”.
                  Today’s plan allows <b>{fmtMins(patternInsight.plannedMins)}</b>.
                </p>
                <div className="today-pattern-comparison" aria-label="Planned and learned duration comparison">
                  <div>
                    <span>Planned</span>
                    <div className="today-pattern-track"><i style={{ width: `${Math.min(100, (patternInsight.plannedMins / Math.max(patternInsight.plannedMins, patternInsight.learnedMins, 1)) * 100)}%` }} /></div>
                    <b>{fmtMins(patternInsight.plannedMins)}</b>
                  </div>
                  <div>
                    <span>Learned</span>
                    <div className="today-pattern-track learned"><i style={{ width: `${Math.min(100, (patternInsight.learnedMins / Math.max(patternInsight.plannedMins, patternInsight.learnedMins, 1)) * 100)}%` }} /></div>
                    <b>{fmtMins(patternInsight.learnedMins)}</b>
                  </div>
                </div>
                <span className="today-pattern-footnote">Based on repeated completed work, not a generic productivity rule.</span>
              </aside>
            ) : null}

            {!patternInsight ? (
              <div className="today-pattern-empty">
                <strong>No reliable repeat-work signal yet</strong>
                <p>As Dokkit records more completed work, this space will surface a specific pattern—not another capacity summary.</p>
              </div>
            ) : null}

            {depth?.fitsNow.length ? (
              <div className="today-depth-fits">
                <span className="today-depth-label">Good fits for the time left</span>
                <ul>
                  {depth.fitsNow.slice(0, 3).map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </section>
      </div>

      {toolsOpen ? (
        <div className="today-tools-panel" role="region" aria-label="Today tools">
          {closeDayMenuAvailable ? (
            <button
              type="button"
              className="today-tools-item"
              onClick={() => {
                onRealityCheck?.();
                setToolsOpen(false);
              }}
            >
              Close the day
              {realityCheckMessage ? (
                <span className="today-tools-quiet">{realityCheckMessage}</span>
              ) : null}
            </button>
          ) : null}



          {moreContent ? <div className="today-tools-panel__mobility">{moreContent}</div> : null}

          {geoAware ? (
            <div className="today-tools-geo">
              <span>
                {recalculatingRoute
                  ? 'Updating route…'
                  : routeError
                    ? routeError
                    : travel > 0
                      ? `About ${fmtMins(travel)} driving`
                      : hasRoute
                        ? 'Stops ordered by place'
                        : 'No route yet'}
              </span>
              <div className="today-tools-geo-actions">
                {hasRoute ? (
                  <button type="button" className="today-text-action" onClick={onViewMap}>
                    Map
                  </button>
                ) : null}
                <button
                  type="button"
                  className="today-text-action"
                  onClick={onRecalcRoute}
                  disabled={recalculatingRoute}
                >
                  Refresh
                </button>
              </div>
            </div>
          ) : null}

        </div>
      ) : null}
    </header>
  );
}
