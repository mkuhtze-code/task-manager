'use client';
import type { ReactNode } from 'react';
import Link from 'next/link';
export type SurfaceInstrumentProps = {
 surface:'jobs'|'meetings'|'travel'; kicker:string; title:string; signal:ReactNode; signalLabel:string;
 meta?:ReactNode; metaAttention?:boolean; primaryLabel?:string; primaryHref?:string; primaryTestId?:string; secondaryLabel?:string; secondaryHref?:string; secondaryTestId?:string; signalTestId?:string; readoutTestId?:string; activeCount?:number; upcomingCount?:number; onPrimary?:()=>void; testId:string;
};
/** Single production header owner for Jobs, Meetings and Travel on mobile and desktop. */
export default function SurfaceInstrument(p:SurfaceInstrumentProps) {
 return <section className={`ins-surface-instrument ins-surface-instrument--constructed ins-surface-instrument--${p.surface} ${p.surface === "travel" ? "ins-travel-instrument" : "ins-jm-instrument"} ${p.surface === "jobs" ? "ins-jm-instrument--jobs" : ""}`} aria-label={`${p.title} instrument`} data-testid={p.testId} data-surface-instrument={p.surface} data-active-count={p.activeCount} data-upcoming-count={p.upcomingCount}>
  <div className="ins-surface-instrument__hero">
   <div className="ins-surface-instrument__identity"><p className="ins-surface-instrument__eyebrow">{p.kicker}</p><h1>{p.title}</h1></div>
   <div className="ins-surface-instrument__readout" aria-live="polite" data-testid={p.readoutTestId}><span className="ins-surface-instrument__readout-label">{p.signalLabel}</span><strong className="ins-surface-instrument__signal" data-testid={p.signalTestId}>{p.signal}</strong>{p.meta?<span className="ins-surface-instrument__meta" data-attention={p.metaAttention?'true':'false'}>{p.meta}</span>:null}</div>
  </div>
  <div className="ins-surface-instrument__command"><span className="ins-surface-instrument__command-context">{p.surface==='jobs'?'WORK REGISTER':p.surface==='meetings'?'CONVERSATION RECORD':'MOVEMENT PLAN'}</span><div className="ins-surface-instrument__actions">{p.secondaryHref&&p.secondaryLabel?<Link href={p.secondaryHref} className="ins-surface-instrument__secondary" data-testid={p.secondaryTestId}>{p.secondaryLabel}</Link>:null}{p.primaryHref&&p.primaryLabel?<Link href={p.primaryHref} className="btn-steel ins-surface-instrument__action" data-testid={p.primaryTestId}>{p.primaryLabel}</Link>:p.onPrimary&&p.primaryLabel?<button type="button" className="btn-steel ins-surface-instrument__action gooey-add" onClick={p.onPrimary} data-testid={p.primaryTestId}><span aria-hidden="true" className="gooey-plus">+</span>{p.primaryLabel}</button>:null}</div></div>
 </section>;
}
