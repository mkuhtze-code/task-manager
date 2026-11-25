'use client';
import SurfaceInstrument from '@/components/instrument/SurfaceInstrument';
export type TravelInstrumentProps={activeCount:number;upcomingCount:number;pulseMeta:string|null;attention:boolean;canCreate:boolean;onPlanTrip:()=>void};
/** Travel header adapter; counts and pulse metadata come from buildTravelSurfaceModel. */
export default function TravelInstrument({activeCount,upcomingCount,pulseMeta,attention,canCreate,onPlanTrip}:TravelInstrumentProps) {
 const signal=activeCount>0?`${activeCount} active`:upcomingCount>0?`${upcomingCount} upcoming`:'Clear';
 const signalLabel=activeCount>0?'IN MOTION':upcomingCount>0?'ON THE HORIZON':'NO TRIPS';
 return <SurfaceInstrument surface="travel" kicker="Place / Motion" title="Travel" signal={signal} signalLabel={signalLabel} meta={pulseMeta||undefined} metaAttention={attention} primaryLabel="Plan trip" primaryTestId="travel-plan-primary" activeCount={activeCount} upcomingCount={upcomingCount} onPrimary={canCreate ? onPlanTrip : undefined} testId="travel-instrument"/>;
}
