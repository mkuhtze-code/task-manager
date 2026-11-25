'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type JobsInstrumentProps={activeTodayCount:number;openCount:number;attentionCount:number;doneCount:number;spotlightJobName:string|null;canCreate:boolean;onCreate:()=>void};
/** Jobs header adapter; pulse values remain sourced from the existing overview selectors. */
export function JobsInstrument(p:JobsInstrumentProps) {
 const signal=p.activeTodayCount>0?p.activeTodayCount:p.openCount>0?p.openCount:'—';
 const signalLabel=p.activeTodayCount>0?'ACTIVE TODAY':p.openCount>0?'OPEN JOBS':'NO OPEN WORK';
 const meta=p.spotlightJobName?'Focus · '+p.spotlightJobName:p.attentionCount>0?p.attentionCount+' need attention':p.doneCount+' completed';
 return <SurfaceInstrument surface="jobs" kicker="Work / Field" title="Jobs" signal={signal} signalLabel={signalLabel} meta={meta} primaryLabel="New job" primaryTestId="jobs-create-primary" signalTestId="jobs-pulse-value" readoutTestId="jobs-pulse" onPrimary={p.canCreate ? p.onCreate : undefined} testId="jobs-instrument"/>;
}
