'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type MeetingsInstrumentProps={liveCount:number;todayCount:number;upcomingCount:number;flexibleCount:number;pastCount?:number;pulseMeta:string|null;pulseAttention:boolean;canRecord?:boolean;onRecord?:()=>void};
/**
 * Meetings header adapter; all pulse data comes from the existing surface model.
 * On mobile the app-level capture control is the single create affordance, so
 * the hero keeps only the signal. Desktop keeps the Record action here because
 * the mobile capture control is not mounted there.
 */
export function MeetingsInstrument(p:MeetingsInstrumentProps) {
 const ahead=p.upcomingCount+p.flexibleCount;
 const past=p.pastCount??0;
 const signal=p.liveCount>0?p.liveCount+' live':p.todayCount>0?p.todayCount+' today':ahead>0?ahead+' ahead':past>0?past+' recorded':'Clear';
 const signalLabel=p.liveCount>0?'IN CONVERSATION':p.todayCount>0?'ON THE CLOCK':ahead>0?'COMING UP':past>0?'RECORDED':'NO MEETINGS';
 return <SurfaceInstrument surface="meetings" kicker="People / Time" title="Meetings" signal={signal} signalLabel={signalLabel} meta={p.pulseMeta||undefined} metaAttention={p.pulseAttention} primaryLabel="Record" primaryTestId="meetings-record-primary" onPrimary={p.canRecord && p.onRecord ? p.onRecord : undefined} testId="meetings-instrument"/>;
}
