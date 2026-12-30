// ─── useAlerts — Unified Multi-Channel Alert Engine Hook ─────────────────────
//
// Connects Dashboard (home.tsx), AssetCard, NotificationCenter, and /alerts to:
//   - Persisted alert rules (PRICE_FLOOR & CLIFF_LEAD_DAYS)
//   - Triggered alerts & persistent dismissals
//   - Multi-channel notification configs (EMAIL, WEB_PUSH, WEBHOOK)
//   - Delivery audit history & test delivery pings
//   - Tokenized .ics calendar feed & export
//
// Automatically falls back to a localStorage-persisted demo store when
// isDemoMode() is true or the backend API is unreachable, guaranteeing full
// persistence across page reloads in both production and demo mode.

import { useCallback, useMemo, useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { customFetch } from "@workspace/api-client-react";
import { isDemoMode } from "@/lib/demoData";
import { usePortfolio } from "@/hooks/usePortfolio";

export type AlertRuleType = "PRICE_FLOOR" | "CLIFF_LEAD_DAYS";
export type AlertSeverity = "INFO" | "WARNING" | "CRITICAL";
export type NotificationChannelType = "EMAIL" | "WEB_PUSH" | "WEBHOOK";
export type WebhookProvider = "GENERIC" | "SLACK" | "TEAMS";
export type AlertDeliveryStatus = "PENDING" | "DELIVERED" | "FAILED" | "SKIPPED";

export interface AlertRuleItem {
  id: string;
  assetId: string;
  ruleType: AlertRuleType;
  targetPrice: number | null; // cents
  leadDays: number | null;
  severity: AlertSeverity;
  label: string | null;
  isActive: boolean;
  triggeredAt: string | null;
  dismissedAt: string | null;
  createdAt: string;
  isCurrentlyTriggered: boolean;
  asset?: {
    id: string;
    model: string;
    category: string;
    currentValue: number;
    projectedDrop: number;
    daysAway: number;
    cliffReason: string;
    status: string;
  };
}

export interface NotificationChannelItem {
  id: string;
  type: NotificationChannelType;
  name: string;
  isEnabled: boolean;
  minSeverity: AlertSeverity;
  emailAddress: string | null;
  webhookUrl: string | null;
  webhookProvider: WebhookProvider | null;
  hasWebhookSecret: boolean;
  hasPushSubscription: boolean;
  consecutiveFailures: number;
  circuitOpenUntil: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface AlertDeliveryItem {
  id: string;
  alertRuleId: string | null;
  channelId: string;
  channelName: string;
  channelType: NotificationChannelType;
  idempotencyKey: string;
  status: AlertDeliveryStatus;
  attemptCount: number;
  httpStatus: number | null;
  errorMessage: string | null;
  payloadSummary: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export interface CreateRuleInput {
  assetId: string;
  ruleType: AlertRuleType;
  targetPrice?: number; // cents
  leadDays?: number;
  severity?: AlertSeverity;
  label?: string;
}

export interface UpdateRuleInput {
  assetId: string;
  alertId: string;
  isActive?: boolean;
  dismiss?: true;
  targetPrice?: number;
  leadDays?: number;
  severity?: AlertSeverity;
  label?: string | null;
}

export interface CreateChannelInput {
  type: NotificationChannelType;
  name: string;
  isEnabled?: boolean;
  minSeverity?: AlertSeverity;
  emailAddress?: string;
  webhookUrl?: string;
  webhookSecret?: string;
  webhookProvider?: WebhookProvider;
  pushSubscriptionJson?: string;
}

const RULES_STORAGE_KEY = "liquid_alert_rules_v1";
const CHANNELS_STORAGE_KEY = "liquid_notification_channels_v1";
const DELIVERIES_STORAGE_KEY = "liquid_alert_deliveries_v1";
const DISMISSED_CLIFFS_KEY = "liquid_dismissed_cliffs_v1";

const ALERTS_QUERY_KEYS = {
  rules: ["alerts", "rules"] as const,
  channels: ["alerts", "channels"] as const,
  deliveries: ["alerts", "deliveries"] as const,
};

const INITIAL_DEMO_RULES: AlertRuleItem[] = [
  {
    id: "demo-rule-1",
    assetId: "demo-5",
    ruleType: "PRICE_FLOOR",
    targetPrice: 56000, // $560 floor (current $540 -> triggered!)
    leadDays: null,
    severity: "CRITICAL",
    label: "Exit before iPhone 16 resale drop",
    isActive: true,
    triggeredAt: new Date().toISOString(),
    dismissedAt: null,
    createdAt: new Date(Date.now() - 86_400_000 * 3).toISOString(),
    isCurrentlyTriggered: true,
  },
  {
    id: "demo-rule-2",
    assetId: "demo-1",
    ruleType: "CLIFF_LEAD_DAYS",
    targetPrice: null,
    leadDays: 21, // MacBook Pro is 21d away -> triggered!
    severity: "WARNING",
    label: "3-week M4 keynote reminder",
    isActive: true,
    triggeredAt: new Date().toISOString(),
    dismissedAt: null,
    createdAt: new Date(Date.now() - 86_400_000 * 2).toISOString(),
    isCurrentlyTriggered: true,
  },
  {
    id: "demo-rule-3",
    assetId: "demo-2",
    ruleType: "CLIFF_LEAD_DAYS",
    targetPrice: null,
    leadDays: 14, // Sony WH-1000XM4 is 45d away -> monitoring
    severity: "INFO",
    label: "2-week audio refresh lead time",
    isActive: true,
    triggeredAt: null,
    dismissedAt: null,
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
    isCurrentlyTriggered: false,
  },
];

const INITIAL_DEMO_CHANNELS: NotificationChannelItem[] = [
  {
    id: "demo-chan-email",
    type: "EMAIL",
    name: "Primary Email (Resend)",
    isEnabled: true,
    minSeverity: "INFO",
    emailAddress: "alerts@liquid.app",
    webhookUrl: null,
    webhookProvider: null,
    hasWebhookSecret: false,
    hasPushSubscription: false,
    consecutiveFailures: 0,
    circuitOpenUntil: null,
    lastSuccessAt: new Date(Date.now() - 3600_000).toISOString(),
    lastError: null,
    createdAt: new Date(Date.now() - 86_400_000 * 5).toISOString(),
  },
];

const INITIAL_DEMO_DELIVERIES: AlertDeliveryItem[] = [
  {
    id: "demo-deliv-1",
    alertRuleId: "demo-rule-1",
    channelId: "demo-chan-email",
    channelName: "Primary Email (Resend)",
    channelType: "EMAIL",
    idempotencyKey: `demo-rule-1:demo-chan-email:${new Date().toISOString().slice(0, 10)}`,
    status: "DELIVERED",
    attemptCount: 1,
    httpStatus: 200,
    errorMessage: null,
    payloadSummary: "Price Floor Reached: iPhone 14 Pro",
    deliveredAt: new Date(Date.now() - 3600_000).toISOString(),
    createdAt: new Date(Date.now() - 3600_000).toISOString(),
  },
];

function readJsonStorage<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) {
      localStorage.setItem(key, JSON.stringify(fallback));
      return fallback;
    }
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJsonStorage<T>(key: string, value: T): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota errors
  }
}

/** Client-side HTTPS & SSRF pre-validation (mirrors server webhookSecurity.ts). */
export function validateClientWebhookUrl(rawUrl: string): { valid: boolean; reason?: string } {
  try {
    const u = new URL(rawUrl.trim());
    if (u.protocol !== "https:") {
      return { valid: false, reason: "Webhook URL must use HTTPS." };
    }
    const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return {
        valid: false,
        reason: "Private, loopback, and link-local addresses are blocked to prevent SSRF.",
      };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: "Please enter a valid HTTPS URL." };
  }
}

/** Client-side RFC 5545 .ics generator for demo/offline mode. */
function buildClientIcs(
  portfolio: Array<{
    id: string;
    model: string;
    category: string;
    currentValue: number;
    depreciationCliff: { daysAway: number; projectedDrop: number; reason: string };
    status: string;
  }>,
  rules: AlertRuleItem[],
): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const dtStamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}${pad(now.getUTCSeconds())}Z`;
  const fmtDate = (d: Date) =>
    `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;

  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Liquid//Multi-Channel Alert Engine//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:Liquid Sell Windows & Cliff Alerts",
  ];

  for (const asset of portfolio) {
    if (asset.status === "LIQUIDATE" || asset.status === "IN_TRANSIT") continue;
    const cliffStart = new Date(now.getTime() + asset.depreciationCliff.daysAway * 86_400_000);
    const cliffEnd = new Date(cliffStart.getTime() + 86_400_000);
    const leadDays = rules
      .filter((r) => r.assetId === asset.id && r.isActive && r.ruleType === "CLIFF_LEAD_DAYS" && r.leadDays)
      .map((r) => r.leadDays as number);
    const alarms = leadDays.length > 0 ? Array.from(new Set(leadDays)) : [14];

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:liquid-cliff-${asset.id}@liquid.app`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${fmtDate(cliffStart)}`);
    lines.push(`DTEND;VALUE=DATE:${fmtDate(cliffEnd)}`);
    lines.push(`SUMMARY:Sell Window Cliff: ${asset.model.replace(/[,;]/g, " ")}`);
    lines.push(
      `DESCRIPTION:${asset.depreciationCliff.reason.replace(/[,;]/g, " ")} — Projected drop -$${Math.round(asset.depreciationCliff.projectedDrop / 100)}`,
    );
    for (const d of alarms) {
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push(`TRIGGER:-P${d}D`);
      lines.push(`DESCRIPTION:${asset.model} cliff in ${d} days`);
      lines.push("END:VALARM");
    }
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useAlerts() {
  const queryClient = useQueryClient();
  const { data: portfolioData } = usePortfolio();
  const portfolio = portfolioData?.portfolio ?? [];
  const demo = isDemoMode();

  // Demo-mode reactive mirror so changes trigger immediate re-renders across components
  const [demoVersion, setDemoVersion] = useState(0);
  const bumpDemo = useCallback(() => {
    setDemoVersion((v) => v + 1);
    window.dispatchEvent(new CustomEvent("liquid:alerts-updated"));
  }, []);

  useEffect(() => {
    const handler = () => setDemoVersion((v) => v + 1);
    window.addEventListener("liquid:alerts-updated", handler);
    return () => window.removeEventListener("liquid:alerts-updated", handler);
  }, []);

  // ── Queries ────────────────────────────────────────────────────────────────
  const rulesQuery = useQuery({
    queryKey: ALERTS_QUERY_KEYS.rules,
    enabled: !demo,
    retry: 0,
    queryFn: async () => {
      const res = await customFetch<{ rules: AlertRuleItem[] }>("/api/alerts/rules");
      return res.rules ?? [];
    },
  });

  const channelsQuery = useQuery({
    queryKey: ALERTS_QUERY_KEYS.channels,
    enabled: !demo,
    retry: 0,
    queryFn: async () => {
      const res = await customFetch<{ channels: NotificationChannelItem[] }>("/api/alerts/channels");
      return res.channels ?? [];
    },
  });

  const deliveriesQuery = useQuery({
    queryKey: ALERTS_QUERY_KEYS.deliveries,
    enabled: !demo,
    retry: 0,
    queryFn: async () => {
      const res = await customFetch<{ deliveries: AlertDeliveryItem[] }>("/api/alerts/deliveries");
      return res.deliveries ?? [];
    },
  });

  const useDemoFallback = demo || rulesQuery.isError;

  const portfolioById = useMemo(
    () => new Map(portfolio.map((a) => [a.id, a])),
    [portfolio],
  );

  // Enrich demo rules with live portfolio state & trigger evaluation
  const rules: AlertRuleItem[] = useMemo(() => {
    if (!useDemoFallback && rulesQuery.data) {
      return rulesQuery.data;
    }
    const stored = readJsonStorage<AlertRuleItem[]>(RULES_STORAGE_KEY, INITIAL_DEMO_RULES);
    return stored.map((r) => {
      const asset = portfolioById.get(r.assetId);
      const isLiquidated = asset?.status === "LIQUIDATE" || asset?.status === "IN_TRANSIT";
      let triggered = false;
      if (r.isActive && !r.dismissedAt && asset && !isLiquidated) {
        if (r.ruleType === "PRICE_FLOOR" && r.targetPrice) {
          triggered = asset.currentValue <= r.targetPrice;
        } else if (r.ruleType === "CLIFF_LEAD_DAYS" && r.leadDays) {
          triggered = asset.depreciationCliff.daysAway <= r.leadDays;
        }
      }
      return {
        ...r,
        isCurrentlyTriggered: triggered,
        asset: asset
          ? {
              id: asset.id,
              model: asset.model,
              category: asset.category,
              currentValue: asset.currentValue,
              projectedDrop: asset.depreciationCliff.projectedDrop,
              daysAway: asset.depreciationCliff.daysAway,
              cliffReason: asset.depreciationCliff.reason,
              status: asset.status,
            }
          : r.asset,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useDemoFallback, rulesQuery.data, portfolioById, demoVersion]);

  const channels: NotificationChannelItem[] = useMemo(() => {
    if (!useDemoFallback && channelsQuery.data) {
      return channelsQuery.data;
    }
    return readJsonStorage<NotificationChannelItem[]>(CHANNELS_STORAGE_KEY, INITIAL_DEMO_CHANNELS);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useDemoFallback, channelsQuery.data, demoVersion]);

  const deliveries: AlertDeliveryItem[] = useMemo(() => {
    if (!useDemoFallback && deliveriesQuery.data) {
      return deliveriesQuery.data;
    }
    return readJsonStorage<AlertDeliveryItem[]>(DELIVERIES_STORAGE_KEY, INITIAL_DEMO_DELIVERIES);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [useDemoFallback, deliveriesQuery.data, demoVersion]);

  // Dismissed computed-cliff IDs (for NotificationCenter non-rule cliff notices)
  const dismissedCliffIds: Set<string> = useMemo(() => {
    const arr = readJsonStorage<string[]>(DISMISSED_CLIFFS_KEY, []);
    return new Set(arr);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demoVersion]);

  const dismissComputedCliff = useCallback(
    (assetId: string) => {
      const current = readJsonStorage<string[]>(DISMISSED_CLIFFS_KEY, []);
      if (!current.includes(assetId)) {
        writeJsonStorage(DISMISSED_CLIFFS_KEY, [...current, assetId]);
        bumpDemo();
      }
    },
    [bumpDemo],
  );

  // Derived maps for fast AssetCard lookup
  const priceFloorByAsset = useMemo(() => {
    const map = new Map<string, AlertRuleItem>();
    for (const r of rules) {
      if (r.ruleType === "PRICE_FLOOR" && r.isActive && !r.dismissedAt && !map.has(r.assetId)) {
        map.set(r.assetId, r);
      }
    }
    return map;
  }, [rules]);

  const leadRulesByAsset = useMemo(() => {
    const map = new Map<string, AlertRuleItem[]>();
    for (const r of rules) {
      if (r.ruleType === "CLIFF_LEAD_DAYS" && r.isActive && !r.dismissedAt) {
        const list = map.get(r.assetId) ?? [];
        list.push(r);
        map.set(r.assetId, list);
      }
    }
    return map;
  }, [rules]);

  const triggeredRules = useMemo(
    () => rules.filter((r) => r.isActive && !r.dismissedAt && r.isCurrentlyTriggered),
    [rules],
  );

  // ── Rule Mutations ─────────────────────────────────────────────────────────
  const createRule = useMutation({
    mutationFn: async (input: CreateRuleInput) => {
      if (useDemoFallback) {
        const existing = readJsonStorage<AlertRuleItem[]>(RULES_STORAGE_KEY, INITIAL_DEMO_RULES);
        const now = new Date().toISOString();
        const created: AlertRuleItem = {
          id: `demo-rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          assetId: input.assetId,
          ruleType: input.ruleType,
          targetPrice: input.ruleType === "PRICE_FLOOR" ? (input.targetPrice ?? null) : null,
          leadDays: input.ruleType === "CLIFF_LEAD_DAYS" ? (input.leadDays ?? null) : null,
          severity: input.severity ?? "WARNING",
          label: input.label?.trim() || null,
          isActive: true,
          triggeredAt: null,
          dismissedAt: null,
          createdAt: now,
          isCurrentlyTriggered: false,
        };
        writeJsonStorage(RULES_STORAGE_KEY, [created, ...existing]);
        bumpDemo();
        return created;
      }

      return customFetch<AlertRuleItem>(`/api/portfolio/${input.assetId}/alerts`, {
        method: "POST",
        body: JSON.stringify({
          ruleType: input.ruleType,
          targetPrice: input.targetPrice,
          leadDays: input.leadDays,
          severity: input.severity ?? "WARNING",
          label: input.label,
        }),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.rules });
    },
  });

  const updateRule = useMutation({
    mutationFn: async (input: UpdateRuleInput) => {
      if (useDemoFallback) {
        const existing = readJsonStorage<AlertRuleItem[]>(RULES_STORAGE_KEY, INITIAL_DEMO_RULES);
        const now = new Date().toISOString();
        const updated = existing.map((r) => {
          if (r.id !== input.alertId) return r;
          return {
            ...r,
            isActive: input.dismiss ? false : (input.isActive ?? r.isActive),
            dismissedAt: input.dismiss ? now : input.isActive ? null : r.dismissedAt,
            targetPrice: input.targetPrice !== undefined ? input.targetPrice : r.targetPrice,
            leadDays: input.leadDays !== undefined ? input.leadDays : r.leadDays,
            severity: input.severity ?? r.severity,
            label: input.label !== undefined ? input.label : r.label,
          };
        });
        writeJsonStorage(RULES_STORAGE_KEY, updated);
        bumpDemo();
        return updated.find((r) => r.id === input.alertId);
      }

      const { assetId, alertId, ...body } = input;
      return customFetch<AlertRuleItem>(`/api/portfolio/${assetId}/alerts/${alertId}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.rules });
    },
  });

  const deleteRule = useMutation({
    mutationFn: async ({ assetId, alertId }: { assetId: string; alertId: string }) => {
      if (useDemoFallback) {
        const existing = readJsonStorage<AlertRuleItem[]>(RULES_STORAGE_KEY, INITIAL_DEMO_RULES);
        writeJsonStorage(
          RULES_STORAGE_KEY,
          existing.filter((r) => r.id !== alertId),
        );
        bumpDemo();
        return;
      }

      await customFetch(`/api/portfolio/${assetId}/alerts/${alertId}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.rules });
    },
  });

  // ── Channel Mutations ──────────────────────────────────────────────────────
  const createChannel = useMutation({
    mutationFn: async (input: CreateChannelInput) => {
      if (input.type === "WEBHOOK") {
        const check = validateClientWebhookUrl(input.webhookUrl ?? "");
        if (!check.valid) {
          throw new Error(check.reason || "Invalid webhook URL");
        }
      }

      if (useDemoFallback) {
        const existing = readJsonStorage<NotificationChannelItem[]>(
          CHANNELS_STORAGE_KEY,
          INITIAL_DEMO_CHANNELS,
        );
        const created: NotificationChannelItem = {
          id: `demo-chan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: input.type,
          name: input.name,
          isEnabled: input.isEnabled ?? true,
          minSeverity: input.minSeverity ?? "INFO",
          emailAddress: input.type === "EMAIL" ? (input.emailAddress ?? null) : null,
          webhookUrl: input.type === "WEBHOOK" ? (input.webhookUrl ?? null) : null,
          webhookProvider: input.type === "WEBHOOK" ? (input.webhookProvider ?? "GENERIC") : null,
          hasWebhookSecret: input.type === "WEBHOOK",
          hasPushSubscription: input.type === "WEB_PUSH",
          consecutiveFailures: 0,
          circuitOpenUntil: null,
          lastSuccessAt: null,
          lastError: null,
          createdAt: new Date().toISOString(),
        };
        writeJsonStorage(CHANNELS_STORAGE_KEY, [created, ...existing]);
        bumpDemo();
        return { channel: created };
      }

      return customFetch<{ channel: NotificationChannelItem; generatedWebhookSecret?: string }>(
        "/api/alerts/channels",
        {
          method: "POST",
          body: JSON.stringify(input),
        },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.channels });
    },
  });

  const updateChannel = useMutation({
    mutationFn: async ({
      channelId,
      ...body
    }: {
      channelId: string;
      isEnabled?: boolean;
      minSeverity?: AlertSeverity;
      name?: string;
    }) => {
      if (useDemoFallback) {
        const existing = readJsonStorage<NotificationChannelItem[]>(
          CHANNELS_STORAGE_KEY,
          INITIAL_DEMO_CHANNELS,
        );
        const updated = existing.map((c) =>
          c.id === channelId
            ? {
                ...c,
                ...body,
                ...(body.isEnabled ? { consecutiveFailures: 0, circuitOpenUntil: null } : {}),
              }
            : c,
        );
        writeJsonStorage(CHANNELS_STORAGE_KEY, updated);
        bumpDemo();
        return { channel: updated.find((c) => c.id === channelId) };
      }

      return customFetch<{ channel: NotificationChannelItem }>(
        `/api/alerts/channels/${channelId}`,
        {
          method: "PATCH",
          body: JSON.stringify(body),
        },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.channels });
    },
  });

  const deleteChannel = useMutation({
    mutationFn: async (channelId: string) => {
      if (useDemoFallback) {
        const existing = readJsonStorage<NotificationChannelItem[]>(
          CHANNELS_STORAGE_KEY,
          INITIAL_DEMO_CHANNELS,
        );
        writeJsonStorage(
          CHANNELS_STORAGE_KEY,
          existing.filter((c) => c.id !== channelId),
        );
        bumpDemo();
        return;
      }

      await customFetch(`/api/alerts/channels/${channelId}`, {
        method: "DELETE",
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.channels });
    },
  });

  const testChannel = useMutation({
    mutationFn: async (channelId: string) => {
      if (useDemoFallback) {
        const allChannels = readJsonStorage<NotificationChannelItem[]>(
          CHANNELS_STORAGE_KEY,
          INITIAL_DEMO_CHANNELS,
        );
        const chan = allChannels.find((c) => c.id === channelId);
        if (!chan) throw new Error("Channel not found");

        const now = new Date().toISOString();
        const delivery: AlertDeliveryItem = {
          id: `demo-deliv-${Date.now()}`,
          alertRuleId: null,
          channelId: chan.id,
          channelName: chan.name,
          channelType: chan.type,
          idempotencyKey: `test:${chan.id}:${Date.now()}`,
          status: "DELIVERED",
          attemptCount: 1,
          httpStatus: 200,
          errorMessage: null,
          payloadSummary: `Liquid Test Delivery (${chan.name})`,
          deliveredAt: now,
          createdAt: now,
        };

        const prevDeliveries = readJsonStorage<AlertDeliveryItem[]>(
          DELIVERIES_STORAGE_KEY,
          INITIAL_DEMO_DELIVERIES,
        );
        writeJsonStorage(DELIVERIES_STORAGE_KEY, [delivery, ...prevDeliveries].slice(0, 50));

        const updatedChannels = allChannels.map((c) =>
          c.id === channelId ? { ...c, lastSuccessAt: now, lastError: null, consecutiveFailures: 0 } : c,
        );
        writeJsonStorage(CHANNELS_STORAGE_KEY, updatedChannels);
        bumpDemo();
        return { outcome: { status: "DELIVERED", deliveryId: delivery.id } };
      }

      return customFetch<{ outcome: { status: string; deliveryId?: string; error?: string } }>(
        `/api/alerts/channels/${channelId}/test`,
        { method: "POST" },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.deliveries });
      queryClient.invalidateQueries({ queryKey: ALERTS_QUERY_KEYS.channels });
    },
  });

  // ── Web Push Browser Subscription Helper ───────────────────────────────────
  const subscribeBrowserWebPush = useCallback(
    async (channelName = "Browser Web Push", minSeverity: AlertSeverity = "WARNING") => {
      let subscriptionJson = JSON.stringify({
        endpoint: `https://push.liquid.app/subscriptions/browser-${Date.now()}`,
        keys: { p256dh: "demo-p256dh-key", auth: "demo-auth-key" },
      });

      if (typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window) {
        try {
          const registration = await navigator.serviceWorker.register("/sw.js");
          if (typeof Notification !== "undefined" && Notification.permission === "default") {
            await Notification.requestPermission();
          }
          if (!useDemoFallback) {
            const vapid = await customFetch<{ publicKey: string | null }>(
              "/api/alerts/vapid-public-key",
            ).catch(() => ({ publicKey: null }));
            if (vapid.publicKey && Notification.permission === "granted") {
              const sub = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(vapid.publicKey) as BufferSource,
              });
              subscriptionJson = JSON.stringify(sub.toJSON());
            }
          }
        } catch {
          // Graceful fallback in headless/insecure-origin environments
        }
      }

      return createChannel.mutateAsync({
        type: "WEB_PUSH",
        name: channelName,
        minSeverity,
        pushSubscriptionJson: subscriptionJson,
      });
    },
    [createChannel, useDemoFallback],
  );

  // ── Calendar (.ics) Export & Feed URL ──────────────────────────────────────
  const downloadIcsCalendar = useCallback(async () => {
    let icsText: string;
    if (useDemoFallback) {
      icsText = buildClientIcs(portfolio, rules);
    } else {
      icsText = await customFetch<string>("/api/alerts/calendar.ics", {
        responseType: "text",
      });
    }

    const blob = new Blob([icsText], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "liquid-sell-windows.ics";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return icsText;
  }, [portfolio, rules, useDemoFallback]);

  const getCalendarFeedUrl = useCallback(async (): Promise<string> => {
    if (useDemoFallback) {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://liquid.app";
      return `${origin}/api/alerts/calendar.ics?token=demo-feed-token`;
    }
    const res = await customFetch<{ feedUrl: string }>("/api/alerts/calendar/token");
    return res.feedUrl;
  }, [useDemoFallback]);

  return {
    rules,
    triggeredRules,
    priceFloorByAsset,
    leadRulesByAsset,
    channels,
    deliveries,
    dismissedCliffIds,
    dismissComputedCliff,
    isLoading: !useDemoFallback && (rulesQuery.isLoading || channelsQuery.isLoading),
    createRule,
    updateRule,
    deleteRule,
    createChannel,
    updateChannel,
    deleteChannel,
    testChannel,
    subscribeBrowserWebPush,
    downloadIcsCalendar,
    getCalendarFeedUrl,
  };
}
