create extension if not exists pgcrypto;

create type public.app_role as enum ('resident', 'volunteer', 'organisation_admin', 'municipal_reviewer');
create type public.report_status as enum ('pending_verification', 'verified', 'rejected', 'more_info');
create type public.site_status as enum ('pending_verification', 'verified', 'cleaned', 'monitoring', 'redumped');
create type public.waste_category as enum ('plastic_waste', 'household_waste', 'construction_waste', 'mixed_waste', 'other');
create type public.verification_decision as enum ('approved', 'rejected', 'more_info');
create type public.inspection_condition as enum ('clean', 'redumped');

create function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 100),
  role public.app_role not null default 'resident',
  contact_details text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create function public.current_app_role()
returns public.app_role language sql stable security definer
set search_path = public, pg_temp
as $$ select role from public.users where id = (select auth.uid()) $$;

create function public.protect_user_role()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
begin
  if new.role is distinct from old.role
    and coalesce(public.current_app_role(), 'resident'::public.app_role) <> 'organisation_admin' then
    raise exception 'Only an organisation administrator may change user roles';
  end if;
  return new;
end;
$$;

create trigger protect_user_role_before_update
before update on public.users for each row execute function public.protect_user_role();
create trigger users_set_updated_at before update on public.users for each row execute function public.set_updated_at();

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  reporter_id uuid references public.users(id) on delete set null,
  location_name text not null check (char_length(location_name) between 3 and 150),
  description text not null check (char_length(description) between 10 and 2000),
  category public.waste_category not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  reported_at timestamptz not null default now(),
  reporter_name text,
  reporter_contact text,
  status public.report_status not null default 'pending_verification',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index reports_status_reported_at_idx on public.reports(status, reported_at desc);
create index reports_reporter_id_idx on public.reports(reporter_id) where reporter_id is not null;
create trigger reports_set_updated_at before update on public.reports for each row execute function public.set_updated_at();

create table public.dumping_sites (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null unique references public.reports(id) on delete restrict,
  location_name text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  status public.site_status not null default 'pending_verification',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index dumping_sites_status_idx on public.dumping_sites(status);
create index dumping_sites_coordinates_idx on public.dumping_sites(latitude, longitude);
create trigger dumping_sites_set_updated_at before update on public.dumping_sites for each row execute function public.set_updated_at();

create table public.verification_records (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete restrict,
  reviewer_id uuid not null references public.users(id) on delete restrict,
  decision public.verification_decision not null,
  reason text not null check (char_length(reason) between 1 and 2000),
  decided_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index verification_report_decided_idx on public.verification_records(report_id, decided_at desc);

create table public.volunteers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete restrict,
  area text not null,
  skills text[] not null default '{}',
  joined_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger volunteers_set_updated_at before update on public.volunteers for each row execute function public.set_updated_at();

create table public.cleanup_events (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.dumping_sites(id) on delete restrict,
  scheduled_at timestamptz not null,
  completed_at timestamptz,
  observations text not null default '',
  estimated_waste_kg numeric(10, 2) check (estimated_waste_kg is null or estimated_waste_kg >= 0),
  status text not null default 'planned' check (status in ('planned', 'completed')),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'completed') = (completed_at is not null))
);
create index cleanup_events_site_completed_idx on public.cleanup_events(site_id, completed_at desc);
create trigger cleanup_events_set_updated_at before update on public.cleanup_events for each row execute function public.set_updated_at();

create table public.cleanup_volunteers (
  cleanup_event_id uuid not null references public.cleanup_events(id) on delete cascade,
  volunteer_id uuid not null references public.volunteers(id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (cleanup_event_id, volunteer_id)
);

create table public.monitoring_schedules (
  id uuid primary key default gen_random_uuid(),
  cleanup_event_id uuid not null references public.cleanup_events(id) on delete restrict,
  site_id uuid not null references public.dumping_sites(id) on delete restrict,
  inspection_day smallint not null check (inspection_day in (7, 14, 30)),
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (cleanup_event_id, inspection_day)
);
create index monitoring_schedules_site_due_idx on public.monitoring_schedules(site_id, due_at);

create function public.schedule_cleanup_followups()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  inspection_day smallint;
  completion_changed boolean := false;
begin
  completion_changed := tg_op = 'INSERT';
  if tg_op = 'UPDATE' then
    completion_changed := old.status is distinct from new.status
      or old.completed_at is distinct from new.completed_at;
  end if;

  if new.status = 'completed' and completion_changed then
    update public.dumping_sites set status = 'monitoring' where id = new.site_id;

    foreach inspection_day in array array[7, 14, 30]::smallint[] loop
      insert into public.monitoring_schedules (cleanup_event_id, site_id, inspection_day, due_at)
      values (new.id, new.site_id, inspection_day, new.completed_at + make_interval(days => inspection_day))
      on conflict (cleanup_event_id, inspection_day)
      do update set site_id = excluded.site_id, due_at = excluded.due_at;
    end loop;
  end if;
  return new;
end;
$$;

create trigger cleanup_events_schedule_followups
after insert or update on public.cleanup_events
for each row execute function public.schedule_cleanup_followups();

create table public.inspection_records (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null unique references public.monitoring_schedules(id) on delete restrict,
  inspector_id uuid not null references public.users(id) on delete restrict,
  inspected_at timestamptz not null default now(),
  condition public.inspection_condition not null,
  observations text not null check (char_length(observations) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index inspection_records_inspected_at_idx on public.inspection_records(inspected_at desc);
create trigger inspection_records_set_updated_at before update on public.inspection_records for each row execute function public.set_updated_at();

create table public.evidence_packets (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.dumping_sites(id) on delete restrict,
  generated_by uuid not null references public.users(id) on delete restrict,
  generated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index evidence_packets_site_generated_idx on public.evidence_packets(site_id, generated_at desc);

create table public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.users(id) on delete set null,
  action text not null check (char_length(action) between 1 and 100),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index activity_logs_created_at_idx on public.activity_logs(created_at desc);

create function public.apply_inspection_site_status()
returns trigger language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  affected_site_id uuid;
begin
  select site_id into affected_site_id
    from public.monitoring_schedules
    where id = new.schedule_id;

  update public.dumping_sites
    set status = case
      when new.condition = 'redumped' then 'redumped'::public.site_status
      else status
    end
    where id = affected_site_id;

  insert into public.activity_logs (actor_id, action, details)
  values (
    new.inspector_id,
    case when new.condition = 'redumped' then 'Site re-dumped' else 'Inspection completed' end,
    jsonb_build_object('site_id', affected_site_id, 'inspection_id', new.id, 'condition', new.condition, 'inspected_at', new.inspected_at)
  );
  return new;
end;
$$;

create trigger inspection_records_update_site_status
after insert on public.inspection_records
for each row execute function public.apply_inspection_site_status();

create table public.report_photos (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports(id) on delete restrict,
  storage_path text not null unique,
  media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer not null check (byte_size between 1 and 5242880),
  created_at timestamptz not null default now()
);
create index report_photos_report_id_idx on public.report_photos(report_id);

create table public.cleanup_photos (
  id uuid primary key default gen_random_uuid(),
  cleanup_event_id uuid not null references public.cleanup_events(id) on delete restrict,
  phase text not null check (phase in ('before', 'after')),
  storage_path text not null unique,
  media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer not null check (byte_size between 1 and 5242880),
  created_at timestamptz not null default now()
);

create table public.inspection_photos (
  id uuid primary key default gen_random_uuid(),
  inspection_record_id uuid not null references public.inspection_records(id) on delete restrict,
  storage_path text not null unique,
  media_type text not null check (media_type in ('image/jpeg', 'image/png', 'image/webp')),
  byte_size integer not null check (byte_size between 1 and 5242880),
  created_at timestamptz not null default now()
);

alter table public.users enable row level security;
alter table public.reports enable row level security;
alter table public.dumping_sites enable row level security;
alter table public.verification_records enable row level security;
alter table public.volunteers enable row level security;
alter table public.cleanup_events enable row level security;
alter table public.cleanup_volunteers enable row level security;
alter table public.monitoring_schedules enable row level security;
alter table public.inspection_records enable row level security;
alter table public.evidence_packets enable row level security;
alter table public.activity_logs enable row level security;
alter table public.report_photos enable row level security;
alter table public.cleanup_photos enable row level security;
alter table public.inspection_photos enable row level security;

create policy "Users can read own profile and staff can read profiles"
on public.users for select to authenticated
using (id = (select auth.uid()) or public.current_app_role() in ('organisation_admin', 'municipal_reviewer'));
create policy "Users can update own display name"
on public.users for update to authenticated
using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Report owner and authorised reviewers can read reports"
on public.reports for select to authenticated
using (reporter_id = (select auth.uid()) or public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));
create policy "Authenticated residents can submit own reports"
on public.reports for insert to authenticated
with check (reporter_id = (select auth.uid()) and status = 'pending_verification');
create policy "Reviewers can update reports"
on public.reports for update to authenticated
using (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'))
with check (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));

create policy "Sites are readable for map display"
on public.dumping_sites for select to anon, authenticated using (true);
create policy "Staff can create and update sites"
on public.dumping_sites for all to authenticated
using (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'))
with check (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));

create policy "Review records visible to authorised roles"
on public.verification_records for select to authenticated
using (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer') or exists (
  select 1 from public.reports r where r.id = report_id and r.reporter_id = (select auth.uid())
));
create policy "Volunteers and staff can record verification"
on public.verification_records for insert to authenticated
with check (reviewer_id = (select auth.uid()) and public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));

create policy "Volunteer directory is available to signed-in users"
on public.volunteers for select to authenticated using (true);
create policy "Administrators can manage volunteers"
on public.volunteers for all to authenticated
using (public.current_app_role() = 'organisation_admin')
with check (public.current_app_role() = 'organisation_admin');

create policy "Authenticated community can read clean-up plans"
on public.cleanup_events for select to authenticated using (true);
create policy "Organisation administrators manage clean-ups"
on public.cleanup_events for insert to authenticated
with check (public.current_app_role() = 'organisation_admin' and created_by = (select auth.uid()));
create policy "Organisation administrators update clean-ups"
on public.cleanup_events for update to authenticated
using (public.current_app_role() = 'organisation_admin')
with check (public.current_app_role() = 'organisation_admin');

create policy "Signed-in users can read clean-up assignments"
on public.cleanup_volunteers for select to authenticated using (true);
create policy "Organisation administrators manage clean-up assignments"
on public.cleanup_volunteers for all to authenticated
using (public.current_app_role() = 'organisation_admin')
with check (public.current_app_role() = 'organisation_admin');

create policy "Signed-in users can read monitoring schedules"
on public.monitoring_schedules for select to authenticated using (true);
create policy "Organisation administrators create monitoring schedules"
on public.monitoring_schedules for insert to authenticated
with check (public.current_app_role() = 'organisation_admin');
create policy "Organisation administrators update monitoring schedules"
on public.monitoring_schedules for update to authenticated
using (public.current_app_role() = 'organisation_admin')
with check (public.current_app_role() = 'organisation_admin');

create policy "Signed-in users can read inspection records"
on public.inspection_records for select to authenticated using (true);
create policy "Volunteers and staff can record inspections"
on public.inspection_records for insert to authenticated
with check (inspector_id = (select auth.uid()) and public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));

create policy "Evidence packets visible to staff and municipal reviewers"
on public.evidence_packets for select to authenticated
using (public.current_app_role() in ('organisation_admin', 'municipal_reviewer'));
create policy "Organisation administrators can generate evidence packets"
on public.evidence_packets for insert to authenticated
with check (generated_by = (select auth.uid()) and public.current_app_role() = 'organisation_admin');

create policy "Activity log is visible to authorised staff"
on public.activity_logs for select to authenticated
using (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));
create policy "Signed-in users can record their activity"
on public.activity_logs for insert to authenticated
with check (actor_id = (select auth.uid()));

create policy "Reporter and reviewers can read private report photos"
on public.report_photos for select to authenticated
using (exists (select 1 from public.reports r where r.id = report_id and (
  r.reporter_id = (select auth.uid()) or public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer')
)));
create policy "Report owner and reviewers can attach report photos"
on public.report_photos for insert to authenticated
with check (exists (select 1 from public.reports r where r.id = report_id and (
  r.reporter_id = (select auth.uid()) or public.current_app_role() in ('volunteer', 'organisation_admin')
)));

create policy "Signed-in users can read clean-up photos"
on public.cleanup_photos for select to authenticated using (true);
create policy "Organisation administrators attach clean-up photos"
on public.cleanup_photos for insert to authenticated
with check (public.current_app_role() = 'organisation_admin');

create policy "Signed-in users can read inspection photos"
on public.inspection_photos for select to authenticated using (true);
create policy "Volunteers and staff attach inspection photos"
on public.inspection_photos for insert to authenticated
with check (public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kangleiwatch-evidence', 'kangleiwatch-evidence', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Authorised users can read private evidence objects"
on storage.objects for select to authenticated
using (bucket_id = 'kangleiwatch-evidence' and public.current_app_role() in ('volunteer', 'organisation_admin', 'municipal_reviewer'));
create policy "Authenticated residents can upload only to their own folder"
on storage.objects for insert to authenticated
with check (bucket_id = 'kangleiwatch-evidence' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Organisation administrators can upload evidence"
on storage.objects for insert to authenticated
with check (bucket_id = 'kangleiwatch-evidence' and public.current_app_role() = 'organisation_admin');
