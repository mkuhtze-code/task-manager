'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type MeetingsInstrumentProps={liveCount:number;todayCount:number;upcomingCount:number;flexibleCount:number;pastCount?:number;pulseMeta:string|null;pulseAttention:boolean;canCreate?:boolean;onCreate?:()=>void;canCapture?:boolean};
/**
 * Meetings header adapter; all pulse data comes from the existing surface model.
 * Desktop and phone both keep the direct Add meeting action. Desktop also
 * keeps an optional link to Today capture.
 */
export function MeetingsInstrument(p:MeetingsInstrumentProps) {
 const ahead=p.upcomingCount+p.flexibleCount;
 const past=p.pastCount??0;
 const signal=p.liveCount>0?p.liveCount:p.todayCount>0?p.todayCount:ahead>0?ahead:past;
 const signalLabel=p.liveCount>0?'LIVE NOW':p.todayCount>0?'TODAY':ahead>0?'COMING UP':past>0?'RECORDED':'NO MEETINGS';
 // The readout box has a fixed narrow meta slot. For a long meeting title plus
 // timing, keep the timing ("In 30m") so the two-line slot never clips text.
 const meta=p.pulseMeta
   ? p.pulseMeta.length>28 && p.pulseMeta.includes(' · ')
     ? p.pulseMeta.split(' · ').slice(-1)[0]
     : p.pulseMeta
   : undefined;
 return <SurfaceInstrument
   surface="meetings"
   kicker="People / Time"
   title="Meetings"
   supporting={<span>Every conversation. Its record and follow-through.</span>}
   signal={signal}
   signalLabel={signalLabel}
   meta={meta}
   metaAttention={p.pulseAttention}
   stats={[
     { label: 'LIVE', value: p.liveCount },
     { label: 'TODAY', value: p.todayCount },
     { label: 'AHEAD', value: ahead },
     { label: 'PAST', value: past },
   ]}
   primaryLabel="Add meeting"
   primaryTestId="meetings-add-primary"
   onPrimary={p.canCreate && p.onCreate ? p.onCreate : undefined}
   secondaryLabel={p.canCapture?'Capture on Today':undefined}
   secondaryHref={p.canCapture?'/?capture=1':undefined}
   secondaryTestId="meetings-capture-link"
   testId="meetings-instrument"
 />;
}
