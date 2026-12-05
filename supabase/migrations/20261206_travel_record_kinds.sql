-- Expand the existing Travel vault into typed trip logistics records.
-- It remains one evidence store; itinerary stops stay in trip_days/activities.
alter table travel_documents
  add column if not exists record_kind text not null default 'note';

update travel_documents
set record_kind = case
  when doc_type = 'flight' then 'flight'
  when doc_type = 'booking' then 'reservation'
  when doc_type = 'ticket' then 'reservation'
  when doc_type = 'email' then 'correspondence'
  when doc_type = 'note' then 'note'
  else 'other'
end
where record_kind = 'note' and doc_type <> 'note';

alter table travel_documents
  drop constraint if exists travel_documents_record_kind_check;

alter table travel_documents
  add constraint travel_documents_record_kind_check
  check (record_kind in (
    'flight','accommodation','ground_transport','reservation',
    'activity','insurance','correspondence','note','other'
  ));

create index if not exists travel_documents_trip_kind_time_idx
  on travel_documents (trip_id, record_kind, starts_at);
