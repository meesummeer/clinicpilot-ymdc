-- ============================================================
-- ClinicPilot — Migration v18: patient profile
-- Three new tables behind the Patients > profile window:
--   patient_soap_notes      SOAP notes (Subjective / Objective / Assessment / Plan)
--   patient_treatment_plans planned procedures with cost and status
--   patient_pending_payments money a patient still owes (a TRACKER only — it is
--                            not revenue; real payments are still entered in Billing)
--
-- Who can do what (effective role: a csr with has_expenses_access = "manager"):
--   SOAP notes        read: admin, doctor, manager, csr
--                     write: admin, doctor, manager               delete: admin
--   Treatment plans   read: admin, ceo, doctor, manager, csr
--                     write: admin, doctor, manager               delete: admin
--   Pending payments  read + write: admin, manager, csr           delete: admin
-- Every change is written to audit_log by the existing audit_trigger().
-- Safe to re-run. Run in the Supabase SQL Editor BEFORE the new front-end deploys.
-- ============================================================

create or replace function public.pp_role() returns text
language sql stable security definer set search_path = public as $$
  select case when sp.role = 'csr' and coalesce(sp.has_expenses_access, false) then 'manager' else sp.role end
  from public.staff_profiles sp where sp.id = auth.uid();
$$;
revoke all on function public.pp_role() from public, anon;
grant execute on function public.pp_role() to authenticated;

create or replace function public.pp_set_updated_at() returns trigger
language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ── SOAP notes ───────────────────────────────────────────────
create table if not exists public.patient_soap_notes (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  note_date   date not null default current_date,
  doctor_id   uuid references public.doctors(id),
  subjective  text,
  objective   text,
  assessment  text,
  plan        text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists patient_soap_notes_patient_idx on public.patient_soap_notes (patient_id, note_date desc);

-- ── Treatment plans ──────────────────────────────────────────
create table if not exists public.patient_treatment_plans (
  id           uuid primary key default gen_random_uuid(),
  patient_id   uuid not null references public.patients(id) on delete cascade,
  title        text not null check (btrim(title) <> ''),
  details      text,
  planned_cost numeric not null default 0 check (planned_cost >= 0),
  planned_date date,
  status       text not null default 'planned' check (status in ('planned','in_progress','completed','cancelled')),
  doctor_id    uuid references public.doctors(id),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists patient_treatment_plans_patient_idx on public.patient_treatment_plans (patient_id, created_at desc);

-- ── Pending payments ─────────────────────────────────────────
create table if not exists public.patient_pending_payments (
  id          uuid primary key default gen_random_uuid(),
  patient_id  uuid not null references public.patients(id) on delete cascade,
  description text not null check (btrim(description) <> ''),
  amount      numeric not null check (amount > 0),
  due_date    date,
  status      text not null default 'pending' check (status in ('pending','paid','cancelled')),
  settled_at  timestamptz,
  settled_note text,
  created_by  uuid default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists patient_pending_payments_patient_idx on public.patient_pending_payments (patient_id, status);

-- ── updated_at + audit triggers ──────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['patient_soap_notes','patient_treatment_plans','patient_pending_payments'] loop
    execute format('drop trigger if exists %1$s_updated_at on public.%1$I', t);
    execute format('create trigger %1$s_updated_at before update on public.%1$I for each row execute function public.pp_set_updated_at()', t);
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I for each row execute function public.audit_trigger()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;

-- ── RLS policies ─────────────────────────────────────────────
-- SOAP notes
drop policy if exists soap_select on public.patient_soap_notes;
create policy soap_select on public.patient_soap_notes for select to authenticated
  using (public.pp_role() in ('admin','doctor','manager','csr'));
drop policy if exists soap_insert on public.patient_soap_notes;
create policy soap_insert on public.patient_soap_notes for insert to authenticated
  with check (public.pp_role() in ('admin','doctor','manager'));
drop policy if exists soap_update on public.patient_soap_notes;
create policy soap_update on public.patient_soap_notes for update to authenticated
  using (public.pp_role() in ('admin','doctor','manager'))
  with check (public.pp_role() in ('admin','doctor','manager'));
drop policy if exists soap_delete on public.patient_soap_notes;
create policy soap_delete on public.patient_soap_notes for delete to authenticated
  using (public.pp_role() = 'admin');

-- Treatment plans
drop policy if exists plans_select on public.patient_treatment_plans;
create policy plans_select on public.patient_treatment_plans for select to authenticated
  using (public.pp_role() in ('admin','ceo','doctor','manager','csr'));
drop policy if exists plans_insert on public.patient_treatment_plans;
create policy plans_insert on public.patient_treatment_plans for insert to authenticated
  with check (public.pp_role() in ('admin','doctor','manager'));
drop policy if exists plans_update on public.patient_treatment_plans;
create policy plans_update on public.patient_treatment_plans for update to authenticated
  using (public.pp_role() in ('admin','doctor','manager'))
  with check (public.pp_role() in ('admin','doctor','manager'));
drop policy if exists plans_delete on public.patient_treatment_plans;
create policy plans_delete on public.patient_treatment_plans for delete to authenticated
  using (public.pp_role() = 'admin');

-- Pending payments
drop policy if exists pending_select on public.patient_pending_payments;
create policy pending_select on public.patient_pending_payments for select to authenticated
  using (public.pp_role() in ('admin','ceo','manager','csr'));
drop policy if exists pending_insert on public.patient_pending_payments;
create policy pending_insert on public.patient_pending_payments for insert to authenticated
  with check (public.pp_role() in ('admin','manager','csr'));
drop policy if exists pending_update on public.patient_pending_payments;
create policy pending_update on public.patient_pending_payments for update to authenticated
  using (public.pp_role() in ('admin','manager','csr'))
  with check (public.pp_role() in ('admin','manager','csr'));
drop policy if exists pending_delete on public.patient_pending_payments;
create policy pending_delete on public.patient_pending_payments for delete to authenticated
  using (public.pp_role() = 'admin');
