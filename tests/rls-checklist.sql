-- =============================================================================
-- CHECKLIST DE VÉRIFICATION RLS & INTÉGRITÉ (À exécuter après déploiement Supabase)
-- =============================================================================
-- 1. Vérifier que RLS est bien activé sur toutes les tables personnelles
select
  schemaname,
  tablename,
  rowsecurity
from pg_tables
where schemaname = 'public'
  and tablename in (
    'profiles',
    'traites',
    'echeances',
    'paiements',
    'notification_settings',
    'notification_devices',
    'notification_logs'
  )
order by tablename;

-- 2. Lister toutes les politiques RLS actives
select
  tablename,
  policyname,
  cmd,
  qual,
  with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

-- 3. Vérifier l'absence de doublons d'échéances
select traite_id, due_date, count(*)
from public.echeances
group by traite_id, due_date
having count(*) > 1;

-- 4. Vérifier qu'aucune échéance n'a plus d'un paiement confirmé
select echeance_id, count(*)
from public.paiements
where echeance_id is not null and status = 'confirmed'
group by echeance_id
having count(*) > 1;

-- 5. Test de fin de mois & année bissextile
select
  public.compute_monthly_due_date(2024, 2, 31) as feb_2024_leap_day_31, -- attendu: 2024-02-29
  public.compute_monthly_due_date(2025, 2, 31) as feb_2025_day_31,      -- attendu: 2025-02-28
  public.compute_monthly_due_date(2026, 4, 31) as apr_2026_day_31,      -- attendu: 2026-04-30
  public.compute_monthly_due_date(2026, 12, 31) as dec_2026_day_31;     -- attendu: 2026-12-31
