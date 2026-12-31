/**
 * Supabase Edge Function : send-reminders
 *
 * Déclenchée toutes les 5 minutes par Supabase Cron (pg_cron + pg_net)
 * avec l'en-tête `x-cron-secret`, OU manuellement par l'utilisateur authentifié
 * avec `{ action: "test" }` pour tester la réception réelle sur ses appareils.
 *
 * Variables d'environnement requises (Supabase Secrets) :
 * - SUPABASE_URL
 * - SUPABASE_SERVICE_ROLE_KEY
 * - SUPABASE_ANON_KEY
 * - CRON_SECRET
 * - FIREBASE_SERVICE_ACCOUNT_JSON  (JSON complet du compte de service Firebase)
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";
import { corsHeaders, jsonResponse } from "../_shared/cors.ts";
import {
  type FirebaseServiceAccount,
  getAccessToken,
  sendFcmNotification,
} from "../_shared/fcm.ts";

interface NotifSetting {
  id: string;
  user_id: string;
  traite_id: string | null;
  enabled: boolean;
  remind_on_due_day: boolean;
  reminder_time: string; // HH:MM:SS
  days_before: number[];
  repeat_daily_when_unpaid: boolean;
  stop_on_paid: boolean;
  timezone: string;
}

function getLocalDateParts(now: Date, timeZone: string): {
  dateStr: string;
  minutesOfDay: number;
  timeStr: string;
} {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Casablanca",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  }

  const parts = formatter.formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  const year = pick("year");
  const month = pick("month");
  const day = pick("day");
  const hour = Number(pick("hour")) % 24;
  const minute = Number(pick("minute"));

  return {
    dateStr: `${year}-${month}-${day}`,
    minutesOfDay: hour * 60 + minute,
    timeStr: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
  };
}

function parseTimeToMinutes(timeStr: string): number {
  const [h, m] = (timeStr || "09:00").split(":").map(Number);
  return (Number.isFinite(h) ? h : 9) * 60 + (Number.isFinite(m) ? m : 0);
}

function diffCalendarDays(targetDateStr: string, todayDateStr: string): number {
  const [ty, tm, td] = targetDateStr.split("-").map(Number);
  const [ny, nm, nd] = todayDateStr.split("-").map(Number);
  const targetUtc = Date.UTC(ty, tm - 1, td);
  const todayUtc = Date.UTC(ny, nm - 1, nd);
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

function formatMoney(amount: number, currency: string): string {
  const formatted = new Intl.NumberFormat("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return currency === "MAD" ? `${formatted} DH` : `${formatted} ${currency}`;
}

function formatDateFr(dateStr: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(new Date(y, m - 1, d));
}

function loadServiceAccount(): FirebaseServiceAccount {
  const raw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON");
  if (!raw) {
    throw new Error("Secret FIREBASE_SERVICE_ACCOUNT_JSON manquant.");
  }
  const parsed = JSON.parse(raw);
  if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
    throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON invalide ou incomplet.");
  }
  return parsed;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return jsonResponse({ error: "Méthode non autorisée. Utilisez POST." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const cronSecret = Deno.env.get("CRON_SECRET") ?? "";

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Configuration Supabase manquante." }, 500);
  }

  const body = await req.json().catch(() => ({}));
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const providedSecret = req.headers.get("x-cron-secret") ?? "";
  const isCronAuthorized = Boolean(cronSecret && providedSecret === cronSecret);

  // =========================================================================
  // Mode 1 : Test manuel depuis l'interface par un utilisateur authentifié
  // =========================================================================
  if (body?.action === "test") {
    const authHeader = req.headers.get("Authorization") ?? "";
    if (!authHeader.startsWith("Bearer ")) {
      return jsonResponse({ error: "Authentification requise." }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResponse({ error: "Session utilisateur invalide." }, 401);
    }

    const userId = userData.user.id;
    let serviceAccount: FirebaseServiceAccount;
    let accessToken: string;
    try {
      serviceAccount = loadServiceAccount();
      accessToken = await getAccessToken(serviceAccount);
    } catch (err) {
      return jsonResponse({
        error: err instanceof Error ? err.message : "Configuration Firebase absente.",
      }, 500);
    }

    const { data: devices, error: devErr } = await admin
      .from("notification_devices")
      .select("id, fcm_token, device_label, platform")
      .eq("user_id", userId)
      .eq("is_active", true);

    if (devErr) {
      return jsonResponse({ error: devErr.message }, 500);
    }
    if (!devices || devices.length === 0) {
      return jsonResponse({
        error: "Aucun appareil actif enregistré pour ce compte.",
      }, 400);
    }

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const title = "Test de notification — Gestion Pro";
    const message = "Les notifications push FCM sont correctement configurées sur cet appareil.";
    const results: Array<{ device: string; ok: boolean; error?: string }> = [];

    for (const dev of devices) {
      const sendRes = await sendFcmNotification(serviceAccount, accessToken, {
        token: dev.fcm_token,
        title,
        body: message,
        url: "/#/notifications",
        tag: "gestion-pro-test",
        data: { type: "test" },
      });

      if (sendRes.isInvalidToken) {
        await admin
          .from("notification_devices")
          .update({ is_active: false })
          .eq("id", dev.id);
      }

      await admin.from("notification_logs").insert({
        user_id: userId,
        device_id: dev.id,
        reminder_type: "test",
        days_offset: 0,
        scheduled_for: todayIso,
        scheduled_time: now.toISOString().slice(11, 16),
        status: sendRes.ok ? "sent" : sendRes.isInvalidToken ? "invalid_token" : "failed",
        title,
        body: message,
        fcm_message_id: sendRes.messageId ?? null,
        error_message: sendRes.errorMessage ?? null,
        idempotency_key: `test:${dev.id}:${now.getTime()}`,
        sent_at: sendRes.ok ? now.toISOString() : null,
      });

      results.push({
        device: dev.device_label || dev.platform,
        ok: sendRes.ok,
        error: sendRes.errorMessage,
      });
    }

    return jsonResponse({
      ok: results.some((r) => r.ok),
      sent: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      results,
    });
  }

  // =========================================================================
  // Mode 2 : Exécution planifiée (Cron) sécurisée par x-cron-secret
  // =========================================================================
  if (!isCronAuthorized) {
    return jsonResponse({ error: "Accès non autorisé (secret Cron invalide)." }, 401);
  }

  let serviceAccount: FirebaseServiceAccount;
  let accessToken: string;
  try {
    serviceAccount = loadServiceAccount();
    accessToken = await getAccessToken(serviceAccount);
  } catch (err) {
    return jsonResponse({
      error: err instanceof Error ? err.message : "Configuration Firebase invalide.",
    }, 500);
  }

  const now = new Date();
  // Fenêtre de tolérance en minutes (exécution toutes les 5 min => fenêtre de 15 min
  // pour rattraper un léger retard, l'idempotence empêchant tout doublon).
  const WINDOW_MINUTES = 15;

  const { data: echeances, error: echErr } = await admin
    .from("echeances")
    .select(`
      id,
      user_id,
      traite_id,
      due_date,
      expected_amount,
      status,
      traites!inner (
        id,
        name,
        beneficiary,
        status,
        notifications_enabled
      )
    `)
    .in("status", ["upcoming", "due", "overdue"])
    .eq("traites.status", "active");

  if (echErr) {
    return jsonResponse({ error: echErr.message }, 500);
  }

  if (!echeances || echeances.length === 0) {
    return jsonResponse({ ok: true, checked: 0, sent: 0, skipped: 0 });
  }

  const userIds = [...new Set(echeances.map((e) => e.user_id))];

  const [profilesRes, settingsRes, devicesRes, confirmedPayRes] = await Promise.all([
    admin.from("profiles").select("id, currency, timezone").in("id", userIds),
    admin.from("notification_settings").select("*").in("user_id", userIds),
    admin.from("notification_devices").select("*").in("user_id", userIds).eq("is_active", true),
    admin
      .from("paiements")
      .select("echeance_id")
      .in("user_id", userIds)
      .eq("status", "confirmed")
      .not("echeance_id", "is", null),
  ]);

  const profileMap = new Map((profilesRes.data ?? []).map((p) => [p.id, p]));
  const paidSet = new Set((confirmedPayRes.data ?? []).map((p) => p.echeance_id));

  const globalSettingsMap = new Map<string, NotifSetting>();
  const traiteSettingsMap = new Map<string, NotifSetting>();
  for (const s of (settingsRes.data ?? []) as NotifSetting[]) {
    if (s.traite_id) {
      traiteSettingsMap.set(s.traite_id, s);
    } else {
      globalSettingsMap.set(s.user_id, s);
    }
  }

  const devicesByUser = new Map<string, Array<{ id: string; fcm_token: string }>>();
  for (const d of devicesRes.data ?? []) {
    const arr = devicesByUser.get(d.user_id) ?? [];
    arr.push({ id: d.id, fcm_token: d.fcm_token });
    devicesByUser.set(d.user_id, arr);
  }

  let sentCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const ech of echeances) {
    // Arrêt strict si un paiement confirmé existe pour cette échéance
    if (paidSet.has(ech.id)) {
      skippedCount++;
      continue;
    }

    const traite = Array.isArray(ech.traites) ? ech.traites[0] : ech.traites;
    if (!traite || !traite.notifications_enabled) {
      skippedCount++;
      continue;
    }

    const globalSetting = globalSettingsMap.get(ech.user_id);
    if (globalSetting && !globalSetting.enabled) {
      skippedCount++;
      continue;
    }

    const effective: NotifSetting = traiteSettingsMap.get(ech.traite_id) ?? globalSetting ?? {
      id: "",
      user_id: ech.user_id,
      traite_id: null,
      enabled: true,
      remind_on_due_day: true,
      reminder_time: "09:00:00",
      days_before: [3, 1],
      repeat_daily_when_unpaid: false,
      stop_on_paid: true,
      timezone: "Africa/Casablanca",
    };

    if (!effective.enabled) {
      skippedCount++;
      continue;
    }

    const userDevices = devicesByUser.get(ech.user_id) ?? [];
    if (userDevices.length === 0) {
      continue;
    }

    const profile = profileMap.get(ech.user_id);
    const tz = effective.timezone || profile?.timezone || "Africa/Casablanca";
    const currency = profile?.currency || "MAD";
    const local = getLocalDateParts(now, tz);
    const targetMinutes = parseTimeToMinutes(effective.reminder_time);

    // Ne déclenche que si on est dans la fenêtre horaire [targetMinutes, targetMinutes + WINDOW_MINUTES)
    const minuteDelta = local.minutesOfDay - targetMinutes;
    if (minuteDelta < 0 || minuteDelta >= WINDOW_MINUTES) {
      continue;
    }

    const daysDiff = diffCalendarDays(ech.due_date, local.dateStr);
    let reminderType: "before_due" | "due_day" | "daily_overdue" | null = null;

    if (daysDiff > 0 && Array.isArray(effective.days_before) && effective.days_before.includes(daysDiff)) {
      reminderType = "before_due";
    } else if (daysDiff === 0 && effective.remind_on_due_day) {
      reminderType = "due_day";
    } else if (daysDiff < 0 && effective.repeat_daily_when_unpaid) {
      reminderType = "daily_overdue";
    }

    if (!reminderType) {
      continue;
    }

    const amountLabel = formatMoney(Number(ech.expected_amount), currency);
    const dueLabel = formatDateFr(ech.due_date);
    let title = "";
    let message = "";

    if (reminderType === "before_due") {
      title = `Rappel d'échéance (J-${daysDiff})`;
      message = `${traite.name} : ${amountLabel} à payer le ${dueLabel}.`;
    } else if (reminderType === "due_day") {
      title = `Échéance aujourd'hui : ${traite.name}`;
      message = `Montant attendu : ${amountLabel}. Pensez à enregistrer votre paiement.`;
    } else {
      const overdueDays = Math.abs(daysDiff);
      title = `Paiement en retard (+${overdueDays} j)`;
      message = `${traite.name} : ${amountLabel} (échéance du ${dueLabel}).`;
    }

    for (const dev of userDevices) {
      const idempotencyKey = `${ech.id}:${dev.id}:${reminderType}:${daysDiff}:${local.dateStr}`;

      // Vérifie si déjà envoyé aujourd'hui pour cet appareil
      const { data: existing } = await admin
        .from("notification_logs")
        .select("id")
        .eq("idempotency_key", idempotencyKey)
        .maybeSingle();

      if (existing) {
        skippedCount++;
        continue;
      }

      const sendRes = await sendFcmNotification(serviceAccount, accessToken, {
        token: dev.fcm_token,
        title,
        body: message,
        url: `/#/paiements?echeance=${ech.id}`,
        tag: `echeance-${ech.id}`,
        data: {
          type: reminderType,
          echeance_id: ech.id,
          traite_id: ech.traite_id,
          due_date: ech.due_date,
        },
      });

      if (sendRes.isInvalidToken) {
        await admin
          .from("notification_devices")
          .update({ is_active: false })
          .eq("id", dev.id);
      }

      await admin.from("notification_logs").insert({
        user_id: ech.user_id,
        traite_id: ech.traite_id,
        echeance_id: ech.id,
        device_id: dev.id,
        reminder_type: reminderType,
        days_offset: daysDiff,
        scheduled_for: local.dateStr,
        scheduled_time: effective.reminder_time,
        status: sendRes.ok ? "sent" : sendRes.isInvalidToken ? "invalid_token" : "failed",
        title,
        body: message,
        fcm_message_id: sendRes.messageId ?? null,
        error_message: sendRes.errorMessage ?? null,
        idempotency_key: idempotencyKey,
        sent_at: sendRes.ok ? now.toISOString() : null,
      });

      if (sendRes.ok) {
        sentCount++;
      } else {
        failedCount++;
      }
    }
  }

  return jsonResponse({
    ok: true,
    checked: echeances.length,
    sent: sentCount,
    failed: failedCount,
    skipped: skippedCount,
    executed_at: now.toISOString(),
  });
});
