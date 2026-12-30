// ─── Multi-Channel Alert Delivery Adapters ───────────────────────────────────
//
// Supports:
//   1. Transactional Email via Resend REST API (with safe dev/test simulation when RESEND_API_KEY is unset)
//   2. Browser Web Push via VAPID JWT (ES256) with automatic 404/410 expiration signaling
//   3. Outbound HTTPS Webhooks (Slack, Microsoft Teams, and Generic JSON) with:
//      - SSRF validation (HTTPS-only + private/loopback/metadata IP blocking)
//      - HMAC-SHA256 payload signing (X-Liquid-Signature)
//      - Short per-request timeouts (default 5s)
//      - Bounded exponential backoff retries on 5xx / transient network errors

import crypto from "node:crypto";
import {
  validateWebhookUrl,
  validateWebhookUrlWithDns,
  signWebhookPayload,
} from "./webhookSecurity.js";

export type AlertSeverityLevel = "INFO" | "WARNING" | "CRITICAL";

export interface AlertNotificationPayload {
  eventType: "PRICE_FLOOR" | "CLIFF_LEAD_DAYS" | "TEST";
  severity: AlertSeverityLevel;
  title: string;
  message: string;
  timestamp: string;
  asset?: {
    id: string;
    model: string;
    category: string;
    currentValueCents: number;
    targetPriceCents?: number | null;
    daysAway?: number | null;
    leadDays?: number | null;
    cliffReason?: string | null;
  };
}

export interface ChannelDeliveryResult {
  ok: boolean;
  attempts: number;
  httpStatus?: number;
  error?: string;
  /** True when a Web Push endpoint returned 404 or 410 and should be deactivated. */
  expiredSubscription?: boolean;
  /** True when delivered via local simulation (no external API key configured). */
  simulated?: boolean;
}

export interface DeliveryRuntimeOptions {
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  skipDnsCheck?: boolean;
}

const DEFAULT_TIMEOUT_MS = 5_000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_BASE_BACKOFF_MS = 250;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

function formatDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ─── 1. Email Adapter (Resend) ───────────────────────────────────────────────

export async function sendEmailAlert(
  emailAddress: string,
  payload: AlertNotificationPayload,
  options: DeliveryRuntimeOptions = {},
): Promise<ChannelDeliveryResult> {
  if (!emailAddress || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailAddress)) {
    return { ok: false, attempts: 0, error: "Invalid destination email address" };
  }

  const apiKey = process.env.RESEND_API_KEY;
  const fromEmail = process.env.RESEND_FROM_EMAIL || "Liquid Alerts <alerts@liquid.app>";
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // In local/demo environments without RESEND_API_KEY, return a verified dry-run delivery
  if (!apiKey) {
    return {
      ok: true,
      attempts: 1,
      httpStatus: 200,
      simulated: true,
    };
  }

  const severityColor =
    payload.severity === "CRITICAL"
      ? "#DC2626"
      : payload.severity === "WARNING"
        ? "#D97706"
        : "#7C3AED";

  const assetHtml = payload.asset
    ? `<div style="margin-top:16px;padding:12px 16px;border-radius:10px;background:#F8FAFC;border:1px solid #E2E8F0;">
        <p style="margin:0 0 6px;font-weight:700;color:#0F172A;">${escapeHtml(payload.asset.model)} (${escapeHtml(payload.asset.category)})</p>
        <p style="margin:0;font-size:13px;color:#334155;">Current Value: <strong>${formatDollars(payload.asset.currentValueCents)}</strong></p>
        ${
          payload.asset.targetPriceCents
            ? `<p style="margin:4px 0 0;font-size:13px;color:#334155;">Target Floor: <strong>${formatDollars(payload.asset.targetPriceCents)}</strong></p>`
            : ""
        }
        ${
          typeof payload.asset.daysAway === "number"
            ? `<p style="margin:4px 0 0;font-size:13px;color:#334155;">Days Until Cliff: <strong>${payload.asset.daysAway}d</strong>${payload.asset.cliffReason ? ` — ${escapeHtml(payload.asset.cliffReason)}` : ""}</p>`
            : ""
        }
      </div>`
    : "";

  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#0F172A;">
      <div style="display:inline-block;padding:4px 10px;border-radius:999px;background:${severityColor};color:#FFFFFF;font-size:11px;font-weight:700;letter-spacing:0.05em;">
        ${escapeHtml(payload.severity)} • ${escapeHtml(payload.eventType)}
      </div>
      <h2 style="margin:12px 0 8px;font-size:18px;color:#0F172A;">${escapeHtml(payload.title)}</h2>
      <p style="margin:0;font-size:14px;line-height:1.5;color:#334155;">${escapeHtml(payload.message)}</p>
      ${assetHtml}
      <p style="margin:20px 0 0;font-size:11px;color:#94A3B8;">Sent by Liquid Multi-Channel Alert Engine • ${escapeHtml(payload.timestamp)}</p>
    </div>
  `;

  try {
    const response = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [emailAddress],
        subject: `[Liquid ${payload.severity}] ${payload.title}`,
        html,
        text: `${payload.title}\n\n${payload.message}`,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.ok) {
      return { ok: true, attempts: 1, httpStatus: response.status };
    }

    const bodyText = await response.text().catch(() => "");
    return {
      ok: false,
      attempts: 1,
      httpStatus: response.status,
      error: `Resend HTTP ${response.status}: ${bodyText.slice(0, 200) || response.statusText}`,
    };
  } catch (err: any) {
    return {
      ok: false,
      attempts: 1,
      error: err?.message || "Email delivery network error",
    };
  }
}

// ─── 2. Web Push Adapter (VAPID) ─────────────────────────────────────────────

export interface WebPushSubscription {
  endpoint: string;
  keys?: {
    p256dh?: string;
    auth?: string;
  };
}

export function parseWebPushSubscription(rawJson: string): WebPushSubscription | null {
  try {
    const parsed = JSON.parse(rawJson);
    if (!parsed || typeof parsed !== "object" || typeof parsed.endpoint !== "string") {
      return null;
    }
    return parsed as WebPushSubscription;
  } catch {
    return null;
  }
}

function buildVapidAuthHeader(
  endpoint: string,
  publicKey: string,
  privateKeyPem: string,
  subject: string,
): string | null {
  try {
    const origin = new URL(endpoint).origin;
    const header = Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })).toString("base64url");
    const claims = Buffer.from(
      JSON.stringify({
        aud: origin,
        exp: Math.floor(Date.now() / 1000) + 12 * 3600,
        sub: subject,
      }),
    ).toString("base64url");

    const unsigned = `${header}.${claims}`;
    const signature = crypto
      .sign("sha256", Buffer.from(unsigned), {
        key: privateKeyPem,
        dsaEncoding: "ieee-p1363",
      })
      .toString("base64url");

    return `vapid t=${unsigned}.${signature}, k=${publicKey}`;
  } catch {
    return null;
  }
}

export async function sendWebPushAlert(
  subscriptionJson: string,
  payload: AlertNotificationPayload,
  options: DeliveryRuntimeOptions = {},
): Promise<ChannelDeliveryResult> {
  const sub = parseWebPushSubscription(subscriptionJson);
  if (!sub) {
    return { ok: false, attempts: 0, error: "Invalid Web Push subscription JSON" };
  }

  const urlCheck = options.skipDnsCheck
    ? validateWebhookUrl(sub.endpoint)
    : await validateWebhookUrlWithDns(sub.endpoint);
  if (!urlCheck.valid) {
    return {
      ok: false,
      attempts: 0,
      error: `Invalid Web Push endpoint: ${urlCheck.reason}`,
    };
  }

  const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
  const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
  const vapidSubject = process.env.VAPID_SUBJECT || "mailto:alerts@liquid.app";
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  // If VAPID keys are not configured and no custom fetch mock is injected, simulate verified delivery
  if ((!vapidPublicKey || !vapidPrivateKey) && !options.fetchFn) {
    return {
      ok: true,
      attempts: 1,
      httpStatus: 201,
      simulated: true,
    };
  }

  const headers: Record<string, string> = {
    TTL: "86400",
    "Content-Type": "application/json",
  };

  if (vapidPublicKey && vapidPrivateKey) {
    const authHeader = buildVapidAuthHeader(
      sub.endpoint,
      vapidPublicKey,
      vapidPrivateKey,
      vapidSubject,
    );
    if (authHeader) {
      headers.Authorization = authHeader;
    }
  }

  try {
    const response = await fetchFn(sub.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({
        title: payload.title,
        body: payload.message,
        severity: payload.severity,
        eventType: payload.eventType,
        assetId: payload.asset?.id,
        url: payload.asset ? `/alerts?asset=${encodeURIComponent(payload.asset.id)}` : "/alerts",
        timestamp: payload.timestamp,
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (response.status === 404 || response.status === 410) {
      return {
        ok: false,
        attempts: 1,
        httpStatus: response.status,
        expiredSubscription: true,
        error: `Push subscription expired (HTTP ${response.status})`,
      };
    }

    if (response.ok) {
      return { ok: true, attempts: 1, httpStatus: response.status };
    }

    return {
      ok: false,
      attempts: 1,
      httpStatus: response.status,
      error: `Web Push HTTP ${response.status}: ${response.statusText}`,
    };
  } catch (err: any) {
    return {
      ok: false,
      attempts: 1,
      error: err?.message || "Web Push network error",
    };
  }
}

// ─── 3. Outbound Webhook Adapter (Slack, Teams, Generic) ─────────────────────

export type WebhookProvider = "GENERIC" | "SLACK" | "TEAMS";

export function formatWebhookBody(
  provider: string | null | undefined,
  payload: AlertNotificationPayload,
): string {
  const normalized = (provider || "GENERIC").toUpperCase() as WebhookProvider;

  if (normalized === "SLACK") {
    const emoji =
      payload.severity === "CRITICAL"
        ? ":rotating_light:"
        : payload.severity === "WARNING"
          ? ":warning:"
          : ":bell:";
    const fields: Array<{ type: string; text: string }> = [];
    if (payload.asset) {
      fields.push({
        type: "mrkdwn",
        text: `*Asset:*\n${payload.asset.model}`,
      });
      fields.push({
        type: "mrkdwn",
        text: `*Current Value:*\n${formatDollars(payload.asset.currentValueCents)}`,
      });
      if (payload.asset.targetPriceCents) {
        fields.push({
          type: "mrkdwn",
          text: `*Target Floor:*\n${formatDollars(payload.asset.targetPriceCents)}`,
        });
      }
      if (typeof payload.asset.daysAway === "number") {
        fields.push({
          type: "mrkdwn",
          text: `*Cliff In:*\n${payload.asset.daysAway} days`,
        });
      }
    }

    return JSON.stringify({
      text: `${emoji} [${payload.severity}] ${payload.title} — ${payload.message}`,
      blocks: [
        {
          type: "header",
          text: {
            type: "plain_text",
            text: `${payload.title}`,
          },
        },
        {
          type: "section",
          text: {
            type: "mrkdwn",
            text: payload.message,
          },
          ...(fields.length > 0 ? { fields } : {}),
        },
      ],
    });
  }

  if (normalized === "TEAMS") {
    const themeColor =
      payload.severity === "CRITICAL"
        ? "DC2626"
        : payload.severity === "WARNING"
          ? "D97706"
          : "7C3AED";
    const facts: Array<{ name: string; value: string }> = [
      { name: "Severity", value: payload.severity },
      { name: "Trigger", value: payload.eventType },
    ];
    if (payload.asset) {
      facts.push({ name: "Asset", value: payload.asset.model });
      facts.push({
        name: "Current Value",
        value: formatDollars(payload.asset.currentValueCents),
      });
      if (payload.asset.targetPriceCents) {
        facts.push({
          name: "Target Floor",
          value: formatDollars(payload.asset.targetPriceCents),
        });
      }
      if (typeof payload.asset.daysAway === "number") {
        facts.push({ name: "Cliff Days Away", value: `${payload.asset.daysAway}d` });
      }
    }

    return JSON.stringify({
      "@type": "MessageCard",
      "@context": "http://schema.org/extensions",
      themeColor,
      summary: payload.title,
      title: `[Liquid ${payload.severity}] ${payload.title}`,
      text: payload.message,
      sections: [{ facts }],
    });
  }

  // GENERIC structured JSON
  return JSON.stringify({
    source: "liquid.alert_engine",
    eventType: payload.eventType,
    severity: payload.severity,
    title: payload.title,
    message: payload.message,
    timestamp: payload.timestamp,
    asset: payload.asset ?? null,
  });
}

export async function sendWebhookAlert(
  config: {
    webhookUrl: string;
    webhookSecret?: string | null;
    webhookProvider?: string | null;
  },
  payload: AlertNotificationPayload,
  options: DeliveryRuntimeOptions = {},
): Promise<ChannelDeliveryResult> {
  const urlCheck = options.skipDnsCheck
    ? validateWebhookUrl(config.webhookUrl)
    : await validateWebhookUrlWithDns(config.webhookUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return {
      ok: false,
      attempts: 0,
      error: urlCheck.reason || "Invalid webhook URL",
    };
  }

  const fetchFn = options.fetchFn ?? fetch;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = Math.max(1, options.maxRetries ?? DEFAULT_MAX_RETRIES);
  const baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS;

  const body = formatWebhookBody(config.webhookProvider, payload);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "User-Agent": "Liquid-Alert-Engine/2.0",
    "X-Liquid-Event": payload.eventType,
  };

  if (config.webhookSecret) {
    const signed = signWebhookPayload(body, config.webhookSecret);
    headers["X-Liquid-Signature"] = signed.signatureHeader;
    headers["X-Liquid-Timestamp"] = String(signed.timestamp);
  }

  let lastStatus: number | undefined;
  let lastError = "Webhook delivery failed";

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const response = await fetchFn(urlCheck.normalizedUrl, {
        method: "POST",
        headers,
        body,
        redirect: "error", // Prevent SSRF redirect bypasses
        signal: AbortSignal.timeout(timeoutMs),
      });

      lastStatus = response.status;

      if (response.ok) {
        return {
          ok: true,
          attempts: attempt,
          httpStatus: response.status,
        };
      }

      // Do not retry client 4xx errors (except 429 Too Many Requests)
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        return {
          ok: false,
          attempts: attempt,
          httpStatus: response.status,
          error: `Webhook rejected with HTTP ${response.status}`,
        };
      }

      lastError = `Webhook returned HTTP ${response.status}`;
    } catch (err: any) {
      lastError = err?.name === "TimeoutError"
        ? `Webhook timed out after ${timeoutMs}ms`
        : err?.message || "Webhook network error";
    }

    if (attempt < maxRetries) {
      const delayMs = baseBackoffMs * Math.pow(2, attempt - 1);
      await sleepFn(delayMs);
    }
  }

  return {
    ok: false,
    attempts: maxRetries,
    httpStatus: lastStatus,
    error: lastError,
  };
}
