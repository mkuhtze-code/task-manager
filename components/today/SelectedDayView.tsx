'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabaseClient';
import { localDateStr } from '@/lib/timeFormat';

type DayItem = { id: string; title: string; kind: string; time?: string | null; href?: string; detail?: string | null; done?: boolean };

function dayStart(date: string) { return new Date(`${date}T00:00:00`); }
function dayEnd(date: string) { const d=dayStart(date); d.setDate(d.getDate()+1); return d; }

export default function SelectedDayView({ date, userId }: { date: string; userId: string }) {
  const [items, setItems] = useState<DayItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true); setError(null);
      const start = dayStart(date).toISOString();
      const end = dayEnd(date).toISOString();
      const [tasks, meetings, events, jobs, trips, tripDays] = await Promise.all([
        supabase.from('tasks').select('id,text,status,surface_date,due_date,due_today,job_id, intended_time').eq('user_id', userId).or(`surface_date.eq.${date},due_date.eq.${date}`).order('order_index', { ascending: true }),
        supabase.from('meetings').select('id,text,start_time,duration_mins,source,job_id').eq('user_id', userId).gte('start_time', start).lt('start_time', end),
        supabase.from('calendar_events').select('id,title,start_at,end_at,all_day,location,status').eq('user_id', userId).neq('status','cancelled').lt('start_at', end).gt('end_at', start),
        supabase.from('jobs').select('id,name,client,scheduled_date').eq('user_id', userId),
        supabase.from('trips').select('id,name,start_date,end_date').eq('user_id', userId).lte('start_date', date).gte('end_date', date),
        supabase.from('trip_days').select('id,trip_id,date').eq('date', date),
      ]);
      if (cancelled) return;
      const failed = [tasks, meetings, events, jobs, trips, tripDays].find((r) => r.error);
      if (failed?.error) { setError("Couldn't load the full day. Try again."); setLoading(false); return; }
      const dayRows = (tripDays.data || []) as Array<{id:string;trip_id:string;date:string}>;
      const activitiesResult = dayRows.length ? await supabase.from('activities').select('id,text,activity_type,fixed_time,location_text,trip_day_id,status').eq('user_id', userId).in('trip_day_id', dayRows.map((d) => d.id)) : { data: [], error: null };
      if (cancelled) return;
      if (activitiesResult.error) { setError('Travel items could not load.'); setLoading(false); return; }
      const tripByDay = new Map(dayRows.map((d) => [d.id, d.trip_id] as const));
      const selectedTasks = ((tasks.data || []) as any[]).filter((task) => task.surface_date === date || (task.due_date === date && (!task.surface_date || task.surface_date <= date)));
      const datedJobIds = new Set(selectedTasks.map((task) => task.job_id).filter(Boolean));
      const rows: DayItem[] = [
        ...selectedTasks.map((t) => ({ id: `task-${t.id}`, title: t.text, kind: 'Task', time: t.intended_time, href: t.job_id ? `/jobs/${t.job_id}` : undefined, detail: t.status === 'done' ? 'Done' : null, done: t.status === 'done' })),
        ...((meetings.data || []) as any[]).map((m) => ({ id: `meeting-${m.id}`, title: m.text || 'Meeting', kind: 'Meeting', time: m.start_time ? new Date(m.start_time).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}) : null, href: `/meetings/${m.id}` })),
        ...((events.data || []) as any[]).map((e) => ({ id: `event-${e.id}`, title: e.title || 'Calendar event', kind: 'Calendar', time: e.all_day ? 'All day' : new Date(e.start_at).toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}), detail: e.location, href: undefined })),
        ...((jobs.data || []) as any[]).filter((j) => j.scheduled_date === date || datedJobIds.has(j.id)).map((j) => ({ id: `job-${j.id}`, title: j.name, kind: 'Job', detail: j.client, href: `/jobs/${j.id}` })),
        ...((trips.data || []) as any[]).map((t) => ({ id: `trip-${t.id}`, title: t.name, kind: 'Travel', detail: `${t.start_date} – ${t.end_date}`, href: `/travel/${t.id}` })),
        ...((activitiesResult.data || []) as any[]).map((a) => ({ id: `activity-${a.id}`, title: a.text, kind: 'Travel stop', time: a.fixed_time || null, detail: [a.activity_type, a.location_text, a.status === 'done' ? 'Done' : null].filter(Boolean).join(' · '), href: tripByDay.has(a.trip_day_id) ? `/travel/${tripByDay.get(a.trip_day_id)}` : undefined, done: a.status === 'done' })),
      ];
      const unique = new Map(rows.map((item) => [item.id, item] as const));
      setItems([...unique.values()].sort((a,b) => (a.time || '').localeCompare(b.time || '')));
      setLoading(false);
    }
    void load();
    return () => { cancelled = true; };
  }, [date, userId]);

  const today = localDateStr(new Date());
  const relation = date < today ? 'past' : date > today ? 'future' : 'today';
  const label = new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  return (
    <section className="selected-day-view" data-day-relation={relation} aria-label={`Everything scheduled for ${label}`}>
      <header className="selected-day-view-heading"><div><p className="job-detail-kicker">{relation === 'today' ? 'Today' : relation === 'past' ? 'Past day' : 'Upcoming day'}</p><h2>{label}</h2></div><span>{loading ? 'Loading…' : `${items.length} item${items.length === 1 ? '' : 's'}`}</span></header>
      {error ? <p role="alert" className="empty-state-sub">{error}</p> : null}
      {!loading && !error && items.length === 0 ? <div className="selected-day-empty"><strong>{relation === 'past' ? 'Nothing recorded for this day.' : relation === 'future' ? 'Nothing assigned to this day yet.' : 'Nothing dated for today.'}</strong><p>{relation === 'past' ? 'This is the record of what was assigned to the day.' : relation === 'future' ? 'Items assigned to this date will appear here.' : 'Only items explicitly assigned to this date appear here.'}</p></div> : null}
      <div className="selected-day-view-list">
        {items.map((item) => {
          const content = <><span className="selected-day-kind">{item.kind}</span><span className={item.done ? 'selected-day-title is-done' : 'selected-day-title'}>{item.title}</span><span className="selected-day-detail">{[item.time, item.detail].filter(Boolean).join(' · ')}</span></>;
          return item.href ? <Link key={item.id} href={item.href} className="selected-day-item">{content}<span aria-hidden="true">›</span></Link> : <div key={item.id} className="selected-day-item">{content}</div>;
        })}
      </div>
    </section>
  );
}
