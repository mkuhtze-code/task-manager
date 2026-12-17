'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type MeetingsInstrumentProps={liveCount:number;todayCount:number;upcomingCount:number;flexibleCount:number;pastCount?:number;pulseMeta:string|null;pulseAttention:boolean;canCreate?:boolean;onCreate?:()=>void;canCapture?:boolean};
/**
 * Meetings header adapter; all pulse data comes from the existing surface model.
 * Desktop keeps the direct Add meeting action and an optional link to Today
 * capture. On mobile the shared capture pill opens the same meeting form.
 */
export function MeetingsInstrument(p:MeetingsInstrumentProps) {
 const ahead=p.upcomingCount+p.flexibleCount;
 const past=p.pastCount??0;
 const signal=p.liveCount>0?p.liveCount+' live':p.todayCount>0?p.todayCount+' today':ahead>0?ahead+' ahead':past>0?past+' recorded':'Clear';
 const signalLabel=p.liveCount>0?'IN CONVERSATION':p.todayCount>0?'ON THE CLOCK':ahead>0?'COMING UP':past>0?'RECORDED':'NO MEETINGS';
 return <SurfaceInstrument surface="meetings" kicker="People / Time" title="Meetings" signal={signal} signalLabel={signalLabel} meta={p.pulseMeta||undefined} metaAttention={p.pulseAttention} primaryLabel="Add meeting" primaryTestId="meetings-add-primary" onPrimary={p.canCreate && p.onCreate ? p.onCreate : undefined} secondaryLabel={p.canCapture?'Capture on Today':undefined} secondaryHref={p.canCapture?'/?capture=1':undefined} secondaryTestId="meetings-capture-link" testId="meetings-instrument"/>;
}
