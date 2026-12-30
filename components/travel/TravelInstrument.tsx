'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type TravelInstrumentProps={activeCount:number;upcomingCount:number;pastCount?:number;allCount?:number;pulseMeta:string|null;attention:boolean;canCreate:boolean;onPlanTrip:()=>void};
/** Travel header adapter; counts and pulse metadata come from buildTravelSurfaceModel. */
export default function TravelInstrument({activeCount,upcomingCount,pastCount=0,allCount,pulseMeta,attention,canCreate,onPlanTrip}:TravelInstrumentProps) {
 const signal=activeCount>0?activeCount:upcomingCount>0?upcomingCount:pastCount;
 const signalLabel=activeCount>0?'IN MOTION':upcomingCount>0?'ON THE HORIZON':pastCount>0?'ON FILE':'NO TRIPS';
 return <SurfaceInstrument
   surface="travel"
   kicker="Place / Motion"
   title="Travel"
   supporting={<span>Every trip. Its route, days and stops.</span>}
   signal={signal}
   signalLabel={signalLabel}
   meta={pulseMeta||undefined}
   metaAttention={attention}
   stats={[
     { label: 'IN MOTION', value: activeCount },
     { label: 'UPCOMING', value: upcomingCount },
     { label: 'PAST', value: pastCount },
     { label: 'ALL TRIPS', value: allCount ?? activeCount + upcomingCount + pastCount },
   ]}
   primaryLabel="Plan trip"
   primaryTestId="travel-plan-primary"
   activeCount={activeCount}
   upcomingCount={upcomingCount}
   onPrimary={canCreate ? onPlanTrip : undefined}
   testId="travel-instrument"
 />;
}
