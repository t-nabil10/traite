/**
 * Client Firebase Cloud Messaging (FCM) HTTP v1 sans dépendance externe.
 * Signe un JWT OAuth2 (RS256) avec l'API native Web Crypto de Deno.
 */

export interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface FcmSendResult {
  ok: boolean;
  messageId?: string;
  errorCode?: string;
  errorMessage?: string;
  isInvalidToken?: boolean;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === "string"
    ? new TextEncoder().encode(input)
    : input;
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const cleaned = pem
    .replace(/\\n/g, "\n")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export async function getAccessToken(
  serviceAccount: FirebaseServiceAccount,
): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.expiresAt > nowSec + 60) {
    return cachedToken.token;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: serviceAccount.client_email,
      sub: serviceAccount.client_email,
      aud: "https://oauth2.googleapis.com/token",
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );

  const signingInput = `${header}.${payload}`;
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const signature = new Uint8Array(
    await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      cryptoKey,
      new TextEncoder().encode(signingInput),
    ),
  );

  const assertion = `${signingInput}.${base64UrlEncode(signature)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Impossible d'obtenir le token OAuth2 Firebase: ${res.status} ${errText}`);
  }

  const data = await res.json();
  cachedToken = {
    token: data.access_token,
    expiresAt: nowSec + (data.expires_in ?? 3500),
  };
  return cachedToken.token;
}

export async function sendFcmNotification(
  serviceAccount: FirebaseServiceAccount,
  accessToken: string,
  params: {
    token: string;
    title: string;
    body: string;
    url?: string;
    tag?: string;
    data?: Record<string, string>;
  },
): Promise<FcmSendResult> {
  const endpoint =
    `https://fcm.googleapis.com/v1/projects/${serviceAccount.project_id}/messages:send`;

  const payload = {
    message: {
      token: params.token,
      notification: {
        title: params.title,
        body: params.body,
      },
      data: {
        url: params.url ?? "/#/paiements",
        tag: params.tag ?? "gestion-pro-rappel",
        ...(params.data ?? {}),
      },
      webpush: {
        headers: {
          Urgency: "high",
          TTL: "86400",
        },
        notification: {
          title: params.title,
          body: params.body,
          icon: "/assets/icons/icon-192.png",
          badge: "/assets/icons/badge-72.png",
          tag: params.tag ?? "gestion-pro-rappel",
          renotify: true,
        },
        fcm_options: {
          link: params.url ?? "/#/paiements",
        },
      },
      android: {
        priority: "high",
        notification: {
          title: params.title,
          body: params.body,
          color: "#0EA5A4",
        },
      },
    },
  };

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.ok) {
      const json = await res.json();
      return { ok: true, messageId: json.name };
    }

    const errJson = await res.json().catch(() => ({}));
    const statusCode = errJson?.error?.status ?? String(res.status);
    const details = Array.isArray(errJson?.error?.details)
      ? errJson.error.details
      : [];
    const fcmErrorCode = details.find((d: { errorCode?: string }) => d.errorCode)?.errorCode;
    const isInvalidToken =
      fcmErrorCode === "UNREGISTERED" ||
      statusCode === "NOT_FOUND" ||
      (statusCode === "INVALID_ARGUMENT" &&
        String(errJson?.error?.message ?? "").toLowerCase().includes("token"));

    return {
      ok: false,
      errorCode: fcmErrorCode ?? statusCode,
      errorMessage: errJson?.error?.message ?? `Erreur FCM HTTP ${res.status}`,
      isInvalidToken,
    };
  } catch (err) {
    return {
      ok: false,
      errorCode: "NETWORK_ERROR",
      errorMessage: err instanceof Error ? err.message : String(err),
    };
  }
}
