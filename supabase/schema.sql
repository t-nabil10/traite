-- =============================================================================
-- GESTION PRO – TRAITES & ÉCHÉANCES
-- Schéma PostgreSQL complet pour Supabase (Tables, Index, Contraintes,
-- Triggers d'audit & d'intégrité, Fonctions métier, RLS et Configuration Cron)
-- =============================================================================
-- Exécuter ce fichier dans l'éditeur SQL de Supabase (SQL Editor).
-- Compatible avec PostgreSQL 15+ / Supabase.
-- IMPORTANT : Ne jamais exposer la clé SERVICE_ROLE dans le frontend.
-- =============================================================================

-- 1. Extensions nécessaires
create extension if not exists "pgcrypto";

-- =============================================================================
-- 2. Fonctions utilitaires communes
-- =============================================================================

-- Mise à jour automatique de updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Calcul exact d'une date mensuelle en gérant 28, 29, 30, 31 jours (années bissextiles incluses)
create or replace function public.compute_monthly_due_date(
  p_year integer,
  p_month integer,
  p_payment_day integer
)
returns date
language plpgsql
immutable
as $$
declare
  v_first_of_month date;
  v_last_day integer;
  v_day integer;
begin
  if p_month < 1 or p_month > 12 then
    raise exception 'Mois invalide: %', p_month;
  end if;
  v_first_of_month := make_date(p_year, p_month, 1);
  v_last_day := extract(day from (v_first_of_month + interval '1 month - 1 day'))::integer;
  v_day := greatest(1, least(p_payment_day, v_last_day));
  return make_date(p_year, p_month, v_day);
end;
$$;

-- =============================================================================
-- 3. TABLE: profiles
-- =============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text not null default '',
  currency text not null default 'MAD'
    check (currency in ('MAD', 'EUR', 'USD', 'CAD', 'CHF', 'TND', 'DZD', 'XOF')),
  timezone text not null default 'Africa/Casablanca',
  default_notification_time time without time zone not null default '09:00',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Création automatique du profil et des paramètres globaux de notification à l'inscription
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  )
  on conflict (id) do nothing;

  insert into public.notification_settings (
    user_id,
    traite_id,
    enabled,
    remind_on_due_day,
    reminder_time,
    days_before,
    repeat_daily_when_unpaid,
    stop_on_paid,
    timezone
  )
  values (
    new.id,
    null,
    true,
    true,
    '09:00',
    array[3, 1]::integer[],
    false,
    true,
    'Africa/Casablanca'
  )
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =============================================================================
-- 4. TABLE: traites
-- =============================================================================
create table if not exists public.traites (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 140),
  description text,
  beneficiary text not null default '' check (char_length(beneficiary) <= 140),
  monthly_amount numeric(14, 2) not null check (monthly_amount > 0),
  first_due_date date not null,
  payment_day integer not null check (payment_day between 1 and 31),
  total_installments integer check (total_installments is null or total_installments between 1 and 1200),
  end_date date,
  total_commitment_amount numeric(14, 2) check (total_commitment_amount is null or total_commitment_amount >= 0),
  status text not null default 'active' check (status in ('active', 'suspended', 'completed')),
  notifications_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint traites_end_date_after_start check (end_date is null or end_date >= first_due_date)
);

create index if not exists idx_traites_user_id on public.traites(user_id);
create index if not exists idx_traites_user_status on public.traites(user_id, status);

drop trigger if exists trg_traites_updated_at on public.traites;
create trigger trg_traites_updated_at
  before update on public.traites
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 5. TABLE: echeances
-- =============================================================================
create table if not exists public.echeances (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  traite_id uuid not null references public.traites(id) on delete cascade,
  sequence_number integer not null check (sequence_number >= 1),
  due_date date not null,
  expected_amount numeric(14, 2) not null check (expected_amount > 0),
  status text not null default 'upcoming'
    check (status in ('upcoming', 'due', 'paid', 'overdue', 'cancelled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Protection stricte contre les doublons
  constraint uq_echeances_traite_due_date unique (traite_id, due_date),
  constraint uq_echeances_traite_seq unique (traite_id, sequence_number)
);

create index if not exists idx_echeances_user_due_date on public.echeances(user_id, due_date);
create index if not exists idx_echeances_user_status on public.echeances(user_id, status);
create index if not exists idx_echeances_traite_id on public.echeances(traite_id);
create index if not exists idx_echeances_due_open on public.echeances(due_date, status)
  where status in ('upcoming', 'due', 'overdue');

drop trigger if exists trg_echeances_updated_at on public.echeances;
create trigger trg_echeances_updated_at
  before update on public.echeances
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 6. TABLE: paiements (Historique permanent, jamais perdu lors d'une modif/suppression de traite)
-- =============================================================================
create table if not exists public.paiements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- ON DELETE SET NULL préserve définitivement l'historique des paiements
  traite_id uuid references public.traites(id) on delete set null,
  echeance_id uuid references public.echeances(id) on delete set null,
  -- Instantanés conservés même si la traite est renommée ou supprimée
  traite_name_snapshot text not null,
  beneficiary_snapshot text not null default '',
  due_date_snapshot date,
  paid_date date not null,
  paid_amount numeric(14, 2) not null check (paid_amount > 0),
  observation text,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  revision integer not null default 1 check (revision >= 1),
  -- Journal JSONB immuable des modifications et annulations
  audit_history jsonb not null default '[]'::jsonb,
  cancelled_at timestamptz,
  cancelled_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Un seul paiement confirmé actif par échéance (évite le double paiement accidentel)
create unique index if not exists uq_paiements_active_echeance
  on public.paiements(echeance_id)
  where echeance_id is not null and status = 'confirmed';

create index if not exists idx_paiements_user_paid_date on public.paiements(user_id, paid_date desc);
create index if not exists idx_paiements_user_status on public.paiements(user_id, status);
create index if not exists idx_paiements_traite_id on public.paiements(traite_id);
create index if not exists idx_paiements_echeance_id on public.paiements(echeance_id);

drop trigger if exists trg_paiements_updated_at on public.paiements;
create trigger trg_paiements_updated_at
  before update on public.paiements
  for each row execute function public.set_updated_at();

-- Trigger de traçabilité automatique sur chaque modification/annulation de paiement
create or replace function public.audit_paiement_changes()
returns trigger
language plpgsql
as $$
declare
  v_entry jsonb;
begin
  if (
    old.paid_amount is distinct from new.paid_amount or
    old.paid_date is distinct from new.paid_date or
    old.observation is distinct from new.observation or
    old.status is distinct from new.status or
    old.cancelled_reason is distinct from new.cancelled_reason
  ) then
    new.revision := old.revision + 1;
    v_entry := jsonb_build_object(
      'revision', old.revision,
      'changed_at', now(),
      'action', case when old.status <> 'cancelled' and new.status = 'cancelled' then 'cancelled' else 'modified' end,
      'previous', jsonb_build_object(
        'paid_amount', old.paid_amount,
        'paid_date', old.paid_date,
        'observation', old.observation,
        'status', old.status
      ),
      'next', jsonb_build_object(
        'paid_amount', new.paid_amount,
        'paid_date', new.paid_date,
        'observation', new.observation,
        'status', new.status,
        'cancelled_reason', new.cancelled_reason
      )
    );
    new.audit_history := coalesce(old.audit_history, '[]'::jsonb) || jsonb_build_array(v_entry);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_paiements_audit on public.paiements;
create trigger trg_paiements_audit
  before update on public.paiements
  for each row execute function public.audit_paiement_changes();

-- Protection supplémentaire : empêcher la suppression physique (hard delete) d'un paiement
create or replace function public.prevent_paiement_delete()
returns trigger
language plpgsql
as $$
begin
  raise exception 'La suppression définitive d''un paiement est interdite. Utilisez l''annulation afin de conserver la trace d''audit.';
end;
$$;

drop trigger if exists trg_paiements_no_delete on public.paiements;
create trigger trg_paiements_no_delete
  before delete on public.paiements
  for each row execute function public.prevent_paiement_delete();

-- Synchronisation du statut d'une échéance lorsqu'un paiement est créé ou annulé
create or replace function public.sync_echeance_status_from_paiement()
returns trigger
language plpgsql
as $$
declare
  v_today date := current_date;
  v_due date;
begin
  if new.echeance_id is null then
    return new;
  end if;

  if new.status = 'confirmed' then
    update public.echeances
    set status = 'paid'
    where id = new.echeance_id
      and user_id = new.user_id
      and status <> 'paid';
  elsif new.status = 'cancelled' then
    select due_date into v_due
    from public.echeances
    where id = new.echeance_id and user_id = new.user_id;

    if v_due is not null then
      update public.echeances
      set status = case
        when v_due < v_today then 'overdue'
        when v_due = v_today then 'due'
        else 'upcoming'
      end
      where id = new.echeance_id
        and user_id = new.user_id
        and not exists (
          select 1 from public.paiements p
          where p.echeance_id = new.echeance_id
            and p.status = 'confirmed'
            and p.id <> new.id
        );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_paiements_sync_echeance on public.paiements;
create trigger trg_paiements_sync_echeance
  after insert or update of status on public.paiements
  for each row execute function public.sync_echeance_status_from_paiement();

-- =============================================================================
-- 7. TABLE: notification_settings (Paramètres globaux & par traite)
-- =============================================================================
create table if not exists public.notification_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  -- NULL = paramètre global par défaut ; sinon surcharge spécifique à une traite
  traite_id uuid references public.traites(id) on delete cascade,
  enabled boolean not null default true,
  remind_on_due_day boolean not null default true,
  reminder_time time without time zone not null default '09:00',
  -- Tableau de jours avant échéance (ex: {7, 3, 1}) — plusieurs rappels supportés
  days_before integer[] not null default array[3, 1]::integer[],
  repeat_daily_when_unpaid boolean not null default false,
  stop_on_paid boolean not null default true,
  timezone text not null default 'Africa/Casablanca',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint notif_days_before_valid check (
    cardinality(days_before) <= 15
  )
);

-- Un seul réglage global par utilisateur
create unique index if not exists uq_notification_settings_global
  on public.notification_settings(user_id)
  where traite_id is null;

-- Un seul réglage spécifique par traite
create unique index if not exists uq_notification_settings_traite
  on public.notification_settings(user_id, traite_id)
  where traite_id is not null;

create index if not exists idx_notification_settings_user on public.notification_settings(user_id);

drop trigger if exists trg_notification_settings_updated_at on public.notification_settings;
create trigger trg_notification_settings_updated_at
  before update on public.notification_settings
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 8. TABLE: notification_devices (Tokens FCM par appareil)
-- =============================================================================
create table if not exists public.notification_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  fcm_token text not null check (char_length(trim(fcm_token)) >= 16),
  platform text not null default 'web'
    check (platform in ('android', 'ios', 'desktop', 'web')),
  device_label text not null default 'Appareil',
  user_agent text,
  is_active boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_notification_devices_user_token unique (user_id, fcm_token)
);

create index if not exists idx_notification_devices_user_active
  on public.notification_devices(user_id, is_active)
  where is_active = true;

drop trigger if exists trg_notification_devices_updated_at on public.notification_devices;
create trigger trg_notification_devices_updated_at
  before update on public.notification_devices
  for each row execute function public.set_updated_at();

-- =============================================================================
-- 9. TABLE: notification_logs (Journal d'envoi & anti-doublon idempotent)
-- =============================================================================
create table if not exists public.notification_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  traite_id uuid references public.traites(id) on delete set null,
  echeance_id uuid references public.echeances(id) on delete set null,
  device_id uuid references public.notification_devices(id) on delete set null,
  reminder_type text not null
    check (reminder_type in ('before_due', 'due_day', 'daily_overdue', 'test')),
  days_offset integer not null default 0,
  scheduled_for date not null,
  scheduled_time time without time zone,
  status text not null check (status in ('sent', 'failed', 'skipped', 'invalid_token')),
  title text,
  body text,
  fcm_message_id text,
  error_message text,
  -- Clé d'idempotence empêchant l'envoi en double du même rappel sur un même appareil
  idempotency_key text not null unique,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notification_logs_user_created
  on public.notification_logs(user_id, created_at desc);
create index if not exists idx_notification_logs_echeance
  on public.notification_logs(echeance_id);

-- =============================================================================
-- 10. Fonctions RPC métier côté serveur (génération d'échéances & rafraîchissement statuts)
-- =============================================================================

create or replace function public.generate_echeances_for_traite(
  p_traite_id uuid,
  p_months_ahead integer default 12
)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_traite public.traites%rowtype;
  v_user_id uuid;
  v_horizon date;
  v_start_year integer;
  v_start_month integer;
  v_offset integer := 0;
  v_seq integer := 1;
  v_year integer;
  v_month integer;
  v_due date;
  v_today date;
  v_status text;
  v_inserted integer := 0;
  v_tz text;
begin
  select * into v_traite from public.traites where id = p_traite_id;
  if not found then
    raise exception 'Traite introuvable: %', p_traite_id;
  end if;

  -- Vérification sécurité RLS/caller
  v_user_id := auth.uid();
  if v_user_id is not null and v_traite.user_id <> v_user_id then
    raise exception 'Accès refusé';
  end if;

  if v_traite.status <> 'active' then
    return 0;
  end if;

  select coalesce(timezone, 'Africa/Casablanca') into v_tz
  from public.profiles where id = v_traite.user_id;
  v_today := (now() at time zone coalesce(v_tz, 'Africa/Casablanca'))::date;

  v_horizon := (v_today + make_interval(months => greatest(1, least(p_months_ahead, 60))))::date;
  if v_traite.end_date is not null and v_traite.end_date < v_horizon then
    v_horizon := v_traite.end_date;
  end if;

  v_start_year := extract(year from v_traite.first_due_date)::integer;
  v_start_month := extract(month from v_traite.first_due_date)::integer;

  loop
    v_year := v_start_year + ((v_start_month - 1 + v_offset) / 12);
    v_month := ((v_start_month - 1 + v_offset) % 12) + 1;
    v_due := public.compute_monthly_due_date(v_year, v_month, v_traite.payment_day);

    -- Première échéance doit respecter first_due_date exacte si elle tombe le même mois
    if v_offset = 0 and v_due < v_traite.first_due_date then
      v_offset := v_offset + 1;
      continue;
    end if;

    exit when v_traite.end_date is not null and v_due > v_traite.end_date;
    exit when v_traite.total_installments is not null and v_seq > v_traite.total_installments;
    exit when v_traite.total_installments is null and v_due > v_horizon;

    v_status := case
      when v_due < v_today then 'overdue'
      when v_due = v_today then 'due'
      else 'upcoming'
    end;

    insert into public.echeances (
      user_id, traite_id, sequence_number, due_date, expected_amount, status
    )
    values (
      v_traite.user_id, v_traite.id, v_seq, v_due, v_traite.monthly_amount, v_status
    )
    on conflict do nothing;

    if found then
      v_inserted := v_inserted + 1;
    end if;

    v_seq := v_seq + 1;
    v_offset := v_offset + 1;

    -- Garde-fou anti-boucle
    exit when v_offset > 1200;
  end loop;

  return v_inserted;
end;
$$;

-- Met à jour les statuts (upcoming -> due -> overdue) sans jamais toucher aux 'paid' ou 'cancelled'
create or replace function public.refresh_echeance_statuses()
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_tz text := 'Africa/Casablanca';
  v_today date;
  v_updated integer := 0;
begin
  if v_user_id is null then
    raise exception 'Authentification requise';
  end if;

  select coalesce(timezone, 'Africa/Casablanca') into v_tz
  from public.profiles where id = v_user_id;
  v_today := (now() at time zone coalesce(v_tz, 'Africa/Casablanca'))::date;

  update public.echeances
  set status = case
    when due_date < v_today then 'overdue'
    when due_date = v_today then 'due'
    else 'upcoming'
  end
  where user_id = v_user_id
    and status in ('upcoming', 'due', 'overdue')
    and status <> (case
      when due_date < v_today then 'overdue'
      when due_date = v_today then 'due'
      else 'upcoming'
    end);

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

-- Synchronise toutes les traites actives de l'utilisateur connecté
create or replace function public.sync_all_user_echeances(p_months_ahead integer default 12)
returns integer
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_traite record;
  v_total integer := 0;
begin
  for v_traite in
    select id from public.traites
    where user_id = auth.uid() and status = 'active'
  loop
    v_total := v_total + public.generate_echeances_for_traite(v_traite.id, p_months_ahead);
  end loop;

  perform public.refresh_echeance_statuses();
  return v_total;
end;
$$;

-- =============================================================================
-- 11. ROW LEVEL SECURITY (RLS) COMPLÈTE SUR TOUTES LES TABLES
-- =============================================================================

alter table public.profiles enable row level security;
alter table public.traites enable row level security;
alter table public.echeances enable row level security;
alter table public.paiements enable row level security;
alter table public.notification_settings enable row level security;
alter table public.notification_devices enable row level security;
alter table public.notification_logs enable row level security;

-- PROFILES
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert with check (auth.uid() = id);
drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- TRAITES
drop policy if exists "traites_select_own" on public.traites;
create policy "traites_select_own" on public.traites
  for select using (auth.uid() = user_id);
drop policy if exists "traites_insert_own" on public.traites;
create policy "traites_insert_own" on public.traites
  for insert with check (auth.uid() = user_id);
drop policy if exists "traites_update_own" on public.traites;
create policy "traites_update_own" on public.traites
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "traites_delete_own" on public.traites;
create policy "traites_delete_own" on public.traites
  for delete using (auth.uid() = user_id);

-- ECHEANCES
drop policy if exists "echeances_select_own" on public.echeances;
create policy "echeances_select_own" on public.echeances
  for select using (auth.uid() = user_id);
drop policy if exists "echeances_insert_own" on public.echeances;
create policy "echeances_insert_own" on public.echeances
  for insert with check (auth.uid() = user_id);
drop policy if exists "echeances_update_own" on public.echeances;
create policy "echeances_update_own" on public.echeances
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "echeances_delete_own" on public.echeances;
create policy "echeances_delete_own" on public.echeances
  for delete using (auth.uid() = user_id);

-- PAIEMENTS (pas de DELETE autorisé)
drop policy if exists "paiements_select_own" on public.paiements;
create policy "paiements_select_own" on public.paiements
  for select using (auth.uid() = user_id);
drop policy if exists "paiements_insert_own" on public.paiements;
create policy "paiements_insert_own" on public.paiements
  for insert with check (auth.uid() = user_id);
drop policy if exists "paiements_update_own" on public.paiements;
create policy "paiements_update_own" on public.paiements
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- NOTIFICATION_SETTINGS
drop policy if exists "notif_settings_select_own" on public.notification_settings;
create policy "notif_settings_select_own" on public.notification_settings
  for select using (auth.uid() = user_id);
drop policy if exists "notif_settings_insert_own" on public.notification_settings;
create policy "notif_settings_insert_own" on public.notification_settings
  for insert with check (auth.uid() = user_id);
drop policy if exists "notif_settings_update_own" on public.notification_settings;
create policy "notif_settings_update_own" on public.notification_settings
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "notif_settings_delete_own" on public.notification_settings;
create policy "notif_settings_delete_own" on public.notification_settings
  for delete using (auth.uid() = user_id);

-- NOTIFICATION_DEVICES
drop policy if exists "notif_devices_select_own" on public.notification_devices;
create policy "notif_devices_select_own" on public.notification_devices
  for select using (auth.uid() = user_id);
drop policy if exists "notif_devices_insert_own" on public.notification_devices;
create policy "notif_devices_insert_own" on public.notification_devices
  for insert with check (auth.uid() = user_id);
drop policy if exists "notif_devices_update_own" on public.notification_devices;
create policy "notif_devices_update_own" on public.notification_devices
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "notif_devices_delete_own" on public.notification_devices;
create policy "notif_devices_delete_own" on public.notification_devices
  for delete using (auth.uid() = user_id);

-- NOTIFICATION_LOGS (lecture seule pour l'utilisateur ; écriture réservée à l'Edge Function Service Role)
drop policy if exists "notif_logs_select_own" on public.notification_logs;
create policy "notif_logs_select_own" on public.notification_logs
  for select using (auth.uid() = user_id);

-- =============================================================================
-- 12. CONFIGURATION SUPABASE CRON (pg_cron + pg_net)
-- =============================================================================
-- Activez d'abord les extensions pg_cron et pg_net dans Dashboard > Database > Extensions.
-- Puis stockez votre secret dans Supabase Vault :
--   select vault.create_secret('https://<PROJECT_REF>.supabase.co', 'project_url');
--   select vault.create_secret('<CRON_SECRET_LONG_ALEATOIRE>', 'cron_secret');
-- Ensuite décommentez et exécutez le bloc ci-dessous :
--
-- create extension if not exists pg_cron;
-- create extension if not exists pg_net;
--
-- select cron.schedule(
--   'gestion-pro-send-reminders',
--   '*/5 * * * *', -- vérifie toutes les 5 minutes pour respecter l'heure exacte définie
--   $$
--   select net.http_post(
--     url := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
--            || '/functions/v1/send-reminders',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')
--     ),
--     body := jsonb_build_object('source', 'pg_cron', 'triggered_at', now())
--   );
--   $$
-- );
-- =============================================================================
