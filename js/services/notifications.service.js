/**
 * Service des notifications push (Firebase Cloud Messaging + Supabase Edge Functions).
 *
 * IMPORTANT :
 * - Aucune simulation locale / setTimeout pour les rappels.
 * - Les notifications en arrière-plan sont déclenchées côté serveur par
 *   Supabase Cron + Edge Function `send-reminders` -> FCM HTTP v1.
 */

import { getSupabase } from "../supabase.js";
import { getConfig } from "../config.js";
import { getState, getUserTimezone } from "../store.js";

const FIREBASE_APP_CDN = "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
const FIREBASE_MSG_CDN = "https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging.js";

export async function fetchNotificationData(userId) {
  const supabase = await getSupabase();
  const [settingsRes, devicesRes, logsRes] = await Promise.all([
    supabase
      .from("notification_settings")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true }),
    supabase
      .from("notification_devices")
      .select("*")
      .eq("user_id", userId)
      .order("last_seen_at", { ascending: false }),
    supabase
      .from("notification_logs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
  ]);

  if (settingsRes.error) throw settingsRes.error;
  if (devicesRes.error) throw devicesRes.error;
  if (logsRes.error) throw logsRes.error;

  return {
    notificationSettings: settingsRes.data || [],
    notificationDevices: devicesRes.data || [],
    notificationLogs: logsRes.data || [],
  };
}

export function detectPlatform() {
  const ua = navigator.userAgent || "";
  if (/iphone|ipad|ipod/i.test(ua)) return "ios";
  if (/android/i.test(ua)) return "android";
  if (/mobile/i.test(ua)) return "web";
  return "desktop";
}

export function isIosSafariNotStandalone() {
  const ua = navigator.userAgent || "";
  const isIos = /iphone|ipad|ipod/i.test(ua);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  return isIos && !isStandalone;
}

export function getDefaultDeviceLabel() {
  const p = detectPlatform();
  if (p === "ios") return "iPhone / iPad (PWA)";
  if (p === "android") return "Android";
  if (p === "desktop") return "Ordinateur";
  return "Navigateur web";
}

export async function saveGlobalNotificationSettings(input) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const existing = getState().notificationSettings.find((s) => !s.traite_id);
  const payload = {
    user_id: user.id,
    traite_id: null,
    enabled: Boolean(input.enabled),
    remind_on_due_day: Boolean(input.remind_on_due_day),
    reminder_time: input.reminder_time || "09:00",
    days_before: cleanDaysBefore(input.days_before),
    repeat_daily_when_unpaid: Boolean(input.repeat_daily_when_unpaid),
    stop_on_paid: input.stop_on_paid !== false,
    timezone: input.timezone || getUserTimezone(),
  };

  if (existing) {
    const { data, error } = await supabase
      .from("notification_settings")
      .update(payload)
      .eq("id", existing.id)
      .eq("user_id", user.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from("notification_settings")
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function saveTraiteNotificationSettings(traiteId, input) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const existing = getState().notificationSettings.find((s) => s.traite_id === traiteId);
  const payload = {
    user_id: user.id,
    traite_id: traiteId,
    enabled: Boolean(input.enabled),
    remind_on_due_day: Boolean(input.remind_on_due_day),
    reminder_time: input.reminder_time || "09:00",
    days_before: cleanDaysBefore(input.days_before),
    repeat_daily_when_unpaid: Boolean(input.repeat_daily_when_unpaid),
    stop_on_paid: input.stop_on_paid !== false,
    timezone: input.timezone || getUserTimezone(),
  };

  if (existing) {
    const { data, error } = await supabase
      .from("notification_settings")
      .update(payload)
      .eq("id", existing.id)
      .eq("user_id", user.id)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  const { data, error } = await supabase
    .from("notification_settings")
    .insert(payload)
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function deleteTraiteNotificationOverride(traiteId) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { error } = await supabase
    .from("notification_settings")
    .delete()
    .eq("user_id", user.id)
    .eq("traite_id", traiteId);
  if (error) throw error;
}

function cleanDaysBefore(arr) {
  if (!Array.isArray(arr)) return [];
  const nums = arr
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 1 && n <= 90);
  return [...new Set(nums)].sort((a, b) => b - a);
}

/**
 * Demande la permission système, récupère le vrai token FCM et l'enregistre dans Supabase.
 */
export async function registerCurrentDeviceForPush(customLabel = "") {
  const cfg = getConfig();
  if (!cfg.hasFirebase) {
    throw new Error(
      "Firebase Cloud Messaging (FCM) n'est pas encore configuré. Renseignez vos clés Firebase publiques et la clé VAPID dans config/config.js ou dans les paramètres.",
    );
  }

  if (!("Notification" in window) || !("serviceWorker" in navigator)) {
    throw new Error(
      "Ce navigateur ne prend pas en charge les notifications Web Push. Sur iOS, installez d'abord la PWA via Safari > Ajouter à l'écran d'accueil (iOS 16.4+).",
    );
  }

  if (isIosSafariNotStandalone()) {
    throw new Error(
      "Sur iPhone/iPad, les notifications Push fonctionnent uniquement après avoir ajouté l'application à l'écran d'accueil (mode standalone).",
    );
  }

  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error(
      permission === "denied"
        ? "Permission refusée. Autorisez les notifications dans les réglages de votre navigateur ou appareil."
        : "Permission de notification non accordée.",
    );
  }

  const swReg = await navigator.serviceWorker.ready;
  // Transmet la config Firebase publique au Service Worker pour gérer les push en arrière-plan
  swReg.active?.postMessage({
    type: "SET_FIREBASE_CONFIG",
    config: cfg.firebase,
  });

  const { initializeApp, getApps } = await import(FIREBASE_APP_CDN);
  const { getMessaging, getToken, isSupported } = await import(FIREBASE_MSG_CDN);

  const supported = await isSupported();
  if (!supported) {
    throw new Error("Firebase Messaging n'est pas supporté sur cet environnement.");
  }

  const app = getApps().length ? getApps()[0] : initializeApp(cfg.firebase);
  const messaging = getMessaging(app);
  const token = await getToken(messaging, {
    vapidKey: cfg.firebase.vapidKey,
    serviceWorkerRegistration: swReg,
  });

  if (!token) {
    throw new Error("Impossible d'obtenir un token FCM pour cet appareil.");
  }

  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { data, error } = await supabase
    .from("notification_devices")
    .upsert(
      {
        user_id: user.id,
        fcm_token: token,
        platform: detectPlatform(),
        device_label: (customLabel || "").trim() || getDefaultDeviceLabel(),
        user_agent: navigator.userAgent.slice(0, 300),
        is_active: true,
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "user_id,fcm_token" },
    )
    .select()
    .single();
  if (error) throw error;
  return data;
}

export async function removeDevice(deviceId) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { error } = await supabase
    .from("notification_devices")
    .delete()
    .eq("id", deviceId)
    .eq("user_id", user.id);
  if (error) throw error;
}

export async function toggleDeviceActive(deviceId, isActive) {
  const supabase = await getSupabase();
  const user = getState().user;
  if (!user) throw new Error("Utilisateur non connecté.");

  const { error } = await supabase
    .from("notification_devices")
    .update({ is_active: Boolean(isActive) })
    .eq("id", deviceId)
    .eq("user_id", user.id);
  if (error) throw error;
}

/**
 * Appelle réellement l'Edge Function `send-reminders` en mode test.
 */
export async function sendTestPushNotification() {
  const supabase = await getSupabase();
  const { data, error } = await supabase.functions.invoke("send-reminders", {
    body: { action: "test" },
  });
  if (error) {
    throw new Error(
      `Échec de l'appel à l'Edge Function send-reminders : ${error.message}. Vérifiez qu'elle est déployée et que FIREBASE_SERVICE_ACCOUNT_JSON est configuré.`,
    );
  }
  if (!data?.ok) {
    throw new Error(data?.error || "Aucun appareil n'a pu recevoir la notification de test.");
  }
  return data;
}
