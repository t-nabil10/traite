/**
 * Store réactif en mémoire + cache IndexedDB EN LECTURE SEULE pour consultation hors ligne.
 *
 * IMPORTANT :
 * Supabase PostgreSQL reste la UNIQUE base de données principale.
 * IndexedDB sert uniquement à afficher le dernier instantané synchronisé
 * lorsque l'appareil est hors ligne (aucune écriture locale silencieuse).
 */

const DB_NAME = "gestion-pro-offline-cache";
const DB_VERSION = 1;
const STORE_NAME = "snapshots";

const initialState = {
  user: null,
  profile: null,
  traites: [],
  echeances: [],
  paiements: [],
  notificationSettings: [],
  notificationDevices: [],
  notificationLogs: [],
  syncStatus: "idle", // 'idle' | 'syncing' | 'synced' | 'offline' | 'error'
  lastSyncedAt: null,
  syncError: null,
  isOfflineSnapshot: false,
  deferredInstallPrompt: null,
  swRegistration: null,
  swUpdateAvailable: false,
};

let state = { ...initialState };
const listeners = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  state = { ...state, ...patch };
  for (const fn of listeners) {
    try {
      fn(state);
    } catch (err) {
      console.error("[store] listener error:", err);
    }
  }
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetState() {
  state = {
    ...initialState,
    deferredInstallPrompt: state.deferredInstallPrompt,
    swRegistration: state.swRegistration,
    swUpdateAvailable: state.swUpdateAvailable,
  };
  for (const fn of listeners) {
    try {
      fn(state);
    } catch {
      // ignore
    }
  }
}

function openCacheDb() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) {
      reject(new Error("IndexedDB non supporté"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineSnapshot(userId, snapshot) {
  if (!userId) return;
  try {
    const db = await openCacheDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).put(
        {
          ...snapshot,
          cachedAt: new Date().toISOString(),
        },
        `user:${userId}`,
      );
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Le cache hors ligne est un bonus de confort, jamais bloquant
  }
}

export async function loadOfflineSnapshot(userId) {
  if (!userId) return null;
  try {
    const db = await openCacheDb();
    const data = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(`user:${userId}`);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return data;
  } catch {
    return null;
  }
}

export async function clearOfflineSnapshot(userId) {
  if (!userId) return;
  try {
    const db = await openCacheDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(`user:${userId}`);
      tx.oncomplete = resolve;
      tx.onerror = resolve;
    });
    db.close();
  } catch {
    // ignore
  }
}

/**
 * Helpers métier dérivés du store.
 */
export function getUserCurrency() {
  return state.profile?.currency || "MAD";
}

export function getUserTimezone() {
  return state.profile?.timezone || "Africa/Casablanca";
}

export function getGlobalNotifSetting() {
  return state.notificationSettings.find((s) => !s.traite_id) || null;
}

export function getTraiteNotifSetting(traiteId) {
  return state.notificationSettings.find((s) => s.traite_id === traiteId) || null;
}

export function getBadgeCounts() {
  const overdue = state.echeances.filter((e) => e.status === "overdue").length;
  const due = state.echeances.filter((e) => e.status === "due").length;
  return { overdue, due, alertCount: overdue + due };
}
