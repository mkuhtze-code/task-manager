'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type MeetingsInstrumentProps={liveCount:number;todayCount:number;upcomingCount:number;flexibleCount:number;pulseMeta:string|null;pulseAttention:boolean;canRecord:boolean;onRecord:()=>void};
/** Meetings header adapter; all pulse data comes from the existing surface model. */
export function MeetingsInstrument(p:MeetingsInstrumentProps) {
 const ahead=p.upcomingCount+p.flexibleCount;
 const signal=p.liveCount>0?p.liveCount+' live':p.todayCount>0?p.todayCount+' today':ahead>0?ahead+' ahead':'Clear';
 const signalLabel=p.liveCount>0?'IN CONVERSATION':p.todayCount>0?'ON THE CLOCK':ahead>0?'COMING UP':'NO MEETINGS';
 return <SurfaceInstrument surface="meetings" kicker="People / Time" title="Meetings" signal={signal} signalLabel={signalLabel} meta={p.pulseMeta||undefined} metaAttention={p.pulseAttention} primaryLabel="Record" primaryTestId="meetings-record-primary" onPrimary={p.canRecord ? p.onRecord : undefined} testId="meetings-instrument"/>;
}
