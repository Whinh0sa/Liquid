// ─── Multi-Channel Alert Dispatcher & Scheduled Evaluator ────────────────────
//
// Evaluates active PRICE_FLOOR and CLIFF_LEAD_DAYS rules, enforces:
//   - Deterministic idempotency keys (ruleId + channelId + triggerWindow)
//   - Per-channel severity thresholds
//   - Automatic circuit-breaking after repeated consecutive failures
//   - Automatic deactivation of expired Web Push subscriptions (HTTP 404 / 410)
//   - Full delivery audit trail in `alert_deliveries`

import { eq, and, isNull, lte, or } from "drizzle-orm";
import {
  assets,
  priceAlerts,
  notificationChannels,
  alertDeliveries,
} from "@workspace/db/schema";
import { db } from "../lib/db.js";
import { logger } from "../lib/logger.js";
import { checkPriceAlertTriggers } from "./pricingWorker.js";
import {
  sendEmailAlert,
  sendWebPushAlert,
  sendWebhookAlert,
  type AlertNotificationPayload,
  type AlertSeverityLevel,
  type ChannelDeliveryResult,
  type DeliveryRuntimeOptions,
} from "./alertChannels.js";

export const CIRCUIT_BREAKER_THRESHOLD = 5;
export const CIRCUIT_BREAKER_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes

const SEVERITY_RANK: Record<AlertSeverityLevel, number> = {
  INFO: 1,
  WARNING: 2,
  CRITICAL: 3,
};

export function severityMeetsThreshold(
  alertSeverity: AlertSeverityLevel,
  minSeverity: AlertSeverityLevel,
): boolean {
  return (SEVERITY_RANK[alertSeverity] ?? 1) >= (SEVERITY_RANK[minSeverity] ?? 1);
}

/**
 * Deterministic idempotency key preventing duplicate sends for the same
 * (rule, channel, trigger window) tuple across retries or concurrent workers.
 */
export function buildIdempotencyKey(
  ruleId: string,
  channelId: string,
  triggerWindow: string,
): string {
  return `${ruleId}:${channelId}:${triggerWindow}`;
}

export function getDailyTriggerWindow(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
}

export function computeDaysAway(cliffDate: Date, now: Date = new Date()): number {
  const msPerDay = 86_400_000;
  return Math.round((cliffDate.getTime() - now.getTime()) / msPerDay);
}

/**
 * Pure rule evaluator supporting both PRICE_FLOOR (via checkPriceAlertTriggers)
 * and CLIFF_LEAD_DAYS (daysAway <= leadDays).
 */
export function isAlertRuleTriggered(
  rule: {
    ruleType: "PRICE_FLOOR" | "CLIFF_LEAD_DAYS";
    targetPrice: number | null;
    leadDays: number | null;
    isActive: boolean;
    dismissedAt?: Date | null;
  },
  asset: {
    currentEstimatedValue: number;
    cliffDate: Date;
    status: string;
  },
  now: Date = new Date(),
): boolean {
  if (!rule.isActive || rule.dismissedAt) return false;
  if (asset.status === "LIQUIDATE" || asset.status === "IN_TRANSIT") return false;

  if (rule.ruleType === "PRICE_FLOOR") {
    if (typeof rule.targetPrice !== "number" || rule.targetPrice <= 0) return false;
    return checkPriceAlertTriggers([rule.targetPrice], asset.currentEstimatedValue) > 0;
  }

  if (rule.ruleType === "CLIFF_LEAD_DAYS") {
    if (typeof rule.leadDays !== "number" || rule.leadDays <= 0) return false;
    const daysAway = computeDaysAway(asset.cliffDate, now);
    return daysAway <= rule.leadDays;
  }

  return false;
}

function formatDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

export function buildPayloadForRule(
  rule: {
    ruleType: "PRICE_FLOOR" | "CLIFF_LEAD_DAYS";
    targetPrice: number | null;
    leadDays: number | null;
    severity: AlertSeverityLevel;
    label: string | null;
  },
  asset: {
    id: string;
    model: string;
    category: string;
    currentEstimatedValue: number;
    cliffDate: Date;
    cliffReason: string | null;
  },
  now: Date = new Date(),
): AlertNotificationPayload {
  const daysAway = computeDaysAway(asset.cliffDate, now);

  if (rule.ruleType === "PRICE_FLOOR") {
    const floor = rule.targetPrice ?? 0;
    return {
      eventType: "PRICE_FLOOR",
      severity: rule.severity,
      title: `Price Floor Reached: ${asset.model}`,
      message: `${asset.model} is now valued at ${formatDollars(asset.currentEstimatedValue)}, at or below your ${formatDollars(floor)} floor.${rule.label ? ` (${rule.label})` : ""}`,
      timestamp: now.toISOString(),
      asset: {
        id: asset.id,
        model: asset.model,
        category: asset.category,
        currentValueCents: asset.currentEstimatedValue,
        targetPriceCents: floor,
        daysAway,
        cliffReason: asset.cliffReason,
      },
    };
  }

  const leadDays = rule.leadDays ?? 14;
  return {
    eventType: "CLIFF_LEAD_DAYS",
    severity: rule.severity,
    title: `Sell Window Reminder (${daysAway}d to Cliff): ${asset.model}`,
    message: `${asset.model} is ${daysAway} days from its depreciation cliff (${asset.cliffReason ?? "Upcoming catalyst"}), crossing your ${leadDays}-day lead-time rule.${rule.label ? ` (${rule.label})` : ""}`,
    timestamp: now.toISOString(),
    asset: {
      id: asset.id,
      model: asset.model,
      category: asset.category,
      currentValueCents: asset.currentEstimatedValue,
      daysAway,
      leadDays,
      cliffReason: asset.cliffReason,
    },
  };
}

export interface DispatchChannelInput {
  id: string;
  userId: string;
  type: "EMAIL" | "WEB_PUSH" | "WEBHOOK" | "MOBILE_PUSH";
  name: string;
  isEnabled: boolean;
  minSeverity: AlertSeverityLevel;
  emailAddress: string | null;
  webhookUrl: string | null;
  webhookSecret: string | null;
  webhookProvider: string | null;
  pushSubscriptionJson: string | null;
  consecutiveFailures: number;
  circuitOpenUntil: Date | null;
}

export interface DispatchRecordOutcome {
  deliveryId?: string;
  idempotencyKey: string;
  status: "DELIVERED" | "FAILED" | "SKIPPED";
  attempts: number;
  httpStatus?: number;
  error?: string;
  deduplicated?: boolean;
  expiredSubscription?: boolean;
  circuitOpen?: boolean;
}

/**
 * Dispatches a notification payload to a single channel with:
 *   - Idempotency deduplication via `alert_deliveries.idempotency_key`
 *   - Circuit breaker check & state transitions
 *   - Automatic deactivation of expired Web Push subscriptions (404/410)
 */
export async function dispatchToChannel(params: {
  userId: string;
  channel: DispatchChannelInput;
  alertRuleId: string | null;
  idempotencyKey: string;
  payload: AlertNotificationPayload;
  ignoreSeverityCheck?: boolean;
  runtimeOptions?: DeliveryRuntimeOptions;
  now?: Date;
}): Promise<DispatchRecordOutcome> {
  const {
    userId,
    channel,
    alertRuleId,
    idempotencyKey,
    payload,
    ignoreSeverityCheck = false,
    runtimeOptions = {},
    now = new Date(),
  } = params;

  // 1. Check idempotency: if a DELIVERED record already exists for this key, skip duplicate send
  const existing = await db
    .select()
    .from(alertDeliveries)
    .where(eq(alertDeliveries.idempotencyKey, idempotencyKey))
    .limit(1);

  if (existing.length > 0 && existing[0].status === "DELIVERED") {
    return {
      deliveryId: existing[0].id,
      idempotencyKey,
      status: "SKIPPED",
      attempts: 0,
      deduplicated: true,
    };
  }

  // 2. Severity gate (bypassed for explicit manual test deliveries)
  if (!ignoreSeverityCheck && !severityMeetsThreshold(payload.severity, channel.minSeverity)) {
    return {
      idempotencyKey,
      status: "SKIPPED",
      attempts: 0,
    };
  }

  // 3. Circuit breaker check
  if (channel.circuitOpenUntil && channel.circuitOpenUntil.getTime() > now.getTime()) {
    const errorMsg = `Circuit breaker open until ${channel.circuitOpenUntil.toISOString()}`;
    const [skippedRow] = await db
      .insert(alertDeliveries)
      .values({
        userId,
        alertRuleId,
        channelId: channel.id,
        idempotencyKey,
        status: "SKIPPED",
        attemptCount: 0,
        errorMessage: errorMsg,
        payloadSummary: payload.title,
      })
      .onConflictDoNothing()
      .returning();

    return {
      deliveryId: skippedRow?.id ?? existing[0]?.id,
      idempotencyKey,
      status: "SKIPPED",
      attempts: 0,
      error: errorMsg,
      circuitOpen: true,
    };
  }

  // 4. Execute channel-specific transport
  let result: ChannelDeliveryResult;

  if (channel.type === "EMAIL") {
    result = await sendEmailAlert(channel.emailAddress ?? "", payload, runtimeOptions);
  } else if (channel.type === "WEB_PUSH") {
    result = await sendWebPushAlert(channel.pushSubscriptionJson ?? "", payload, runtimeOptions);
  } else if (channel.type === "WEBHOOK") {
    result = await sendWebhookAlert(
      {
        webhookUrl: channel.webhookUrl ?? "",
        webhookSecret: channel.webhookSecret,
        webhookProvider: channel.webhookProvider,
      },
      payload,
      runtimeOptions,
    );
  } else {
    result = {
      ok: false,
      attempts: 0,
      error: `Channel type ${channel.type} is not enabled in web-first phase`,
    };
  }

  const finalStatus = result.ok ? "DELIVERED" : "FAILED";

  // 5. Persist delivery audit record (upsert on idempotencyKey if retrying a previously failed attempt)
  let deliveryId: string | undefined;
  if (existing.length > 0) {
    const [updated] = await db
      .update(alertDeliveries)
      .set({
        status: finalStatus,
        attemptCount: existing[0].attemptCount + result.attempts,
        httpStatus: result.httpStatus ?? null,
        errorMessage: result.error ?? null,
        payloadSummary: payload.title,
        deliveredAt: result.ok ? now : null,
        updatedAt: now,
      })
      .where(eq(alertDeliveries.id, existing[0].id))
      .returning({ id: alertDeliveries.id });
    deliveryId = updated?.id ?? existing[0].id;
  } else {
    const [inserted] = await db
      .insert(alertDeliveries)
      .values({
        userId,
        alertRuleId,
        channelId: channel.id,
        idempotencyKey,
        status: finalStatus,
        attemptCount: result.attempts,
        httpStatus: result.httpStatus ?? null,
        errorMessage: result.error ?? null,
        payloadSummary: payload.title,
        deliveredAt: result.ok ? now : null,
      })
      .returning({ id: alertDeliveries.id });
    deliveryId = inserted?.id;
  }

  // 6. Update channel health / circuit breaker / expired Web Push deactivation
  if (result.ok) {
    await db
      .update(notificationChannels)
      .set({
        consecutiveFailures: 0,
        circuitOpenUntil: null,
        lastSuccessAt: now,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(notificationChannels.id, channel.id));
  } else if (result.expiredSubscription) {
    await db
      .update(notificationChannels)
      .set({
        isEnabled: false,
        consecutiveFailures: channel.consecutiveFailures + 1,
        lastError: result.error ?? "Push subscription expired",
        updatedAt: now,
      })
      .where(eq(notificationChannels.id, channel.id));
  } else {
    const nextFailures = channel.consecutiveFailures + 1;
    const openUntil =
      nextFailures >= CIRCUIT_BREAKER_THRESHOLD
        ? new Date(now.getTime() + CIRCUIT_BREAKER_COOLDOWN_MS)
        : null;

    await db
      .update(notificationChannels)
      .set({
        consecutiveFailures: nextFailures,
        circuitOpenUntil: openUntil,
        lastError: result.error ?? "Delivery failed",
        updatedAt: now,
      })
      .where(eq(notificationChannels.id, channel.id));
  }

  return {
    deliveryId,
    idempotencyKey,
    status: finalStatus,
    attempts: result.attempts,
    httpStatus: result.httpStatus,
    error: result.error,
    expiredSubscription: result.expiredSubscription,
  };
}

export interface UserAlertEvaluationSummary {
  rulesEvaluated: number;
  rulesTriggered: number;
  deliveriesSent: number;
  deliveriesFailed: number;
  deliveriesSkipped: number;
}

/**
 * Evaluates all active alert rules (PRICE_FLOOR and CLIFF_LEAD_DAYS) for a user,
 * marks newly triggered rules, and dispatches notifications across enabled channels.
 */
export async function evaluateAndDispatchAlertsForUser(
  userId: string,
  options: { now?: Date; runtimeOptions?: DeliveryRuntimeOptions } = {},
): Promise<UserAlertEvaluationSummary> {
  const now = options.now ?? new Date();
  const triggerWindow = getDailyTriggerWindow(now);

  const ruleRows = await db
    .select({
      rule: priceAlerts,
      asset: assets,
    })
    .from(priceAlerts)
    .innerJoin(assets, eq(priceAlerts.assetId, assets.id))
    .where(
      and(
        eq(assets.userId, userId),
        isNull(assets.deletedAt),
        eq(priceAlerts.isActive, true),
        isNull(priceAlerts.dismissedAt),
      ),
    );

  const channels = await db
    .select()
    .from(notificationChannels)
    .where(
      and(
        eq(notificationChannels.userId, userId),
        eq(notificationChannels.isEnabled, true),
      ),
    );

  const summary: UserAlertEvaluationSummary = {
    rulesEvaluated: ruleRows.length,
    rulesTriggered: 0,
    deliveriesSent: 0,
    deliveriesFailed: 0,
    deliveriesSkipped: 0,
  };

  for (const { rule, asset } of ruleRows) {
    const triggered = isAlertRuleTriggered(rule, asset, now);
    if (!triggered) continue;

    summary.rulesTriggered++;

    if (!rule.triggeredAt) {
      await db
        .update(priceAlerts)
        .set({ triggeredAt: now, updatedAt: now })
        .where(eq(priceAlerts.id, rule.id));
    }

    const payload = buildPayloadForRule(rule, asset, now);

    for (const channel of channels) {
      const idempotencyKey = buildIdempotencyKey(rule.id, channel.id, triggerWindow);
      const outcome = await dispatchToChannel({
        userId,
        channel,
        alertRuleId: rule.id,
        idempotencyKey,
        payload,
        runtimeOptions: options.runtimeOptions,
        now,
      });

      if (outcome.status === "DELIVERED") summary.deliveriesSent++;
      else if (outcome.status === "FAILED") summary.deliveriesFailed++;
      else summary.deliveriesSkipped++;
    }
  }

  return summary;
}

/**
 * Scheduled worker pass: finds all users with active price-floor rules or
 * assets approaching their cliffDate (leveraging assets_cliff_date_idx) and
 * runs evaluation + multi-channel dispatch.
 */
export async function evaluateAllActiveAlerts(
  options: { now?: Date; maxLeadHorizonDays?: number; runtimeOptions?: DeliveryRuntimeOptions } = {},
): Promise<{ usersProcessed: number; totalTriggered: number; totalDelivered: number }> {
  const now = options.now ?? new Date();
  const horizonDate = new Date(
    now.getTime() + (options.maxLeadHorizonDays ?? 365) * 86_400_000,
  );

  const candidateRows = await db
    .select({ userId: assets.userId })
    .from(priceAlerts)
    .innerJoin(assets, eq(priceAlerts.assetId, assets.id))
    .where(
      and(
        isNull(assets.deletedAt),
        eq(priceAlerts.isActive, true),
        isNull(priceAlerts.dismissedAt),
        or(
          eq(priceAlerts.ruleType, "PRICE_FLOOR"),
          lte(assets.cliffDate, horizonDate),
        ),
      ),
    );

  const uniqueUserIds = Array.from(new Set(candidateRows.map((r) => r.userId)));

  let totalTriggered = 0;
  let totalDelivered = 0;

  for (const userId of uniqueUserIds) {
    try {
      const res = await evaluateAndDispatchAlertsForUser(userId, {
        now,
        runtimeOptions: options.runtimeOptions,
      });
      totalTriggered += res.rulesTriggered;
      totalDelivered += res.deliveriesSent;
    } catch (err) {
      logger.warn({ err, userId }, "Scheduled alert evaluation failed for user");
    }
  }

  return {
    usersProcessed: uniqueUserIds.length,
    totalTriggered,
    totalDelivered,
  };
}

let schedulerHandle: ReturnType<typeof setInterval> | null = null;

/**
 * Starts the periodic background alert evaluator worker.
 */
export function startAlertScheduler(
  intervalMs: number = Number(process.env.ALERT_WORKER_INTERVAL_MS || 5 * 60 * 1000),
): void {
  if (schedulerHandle || process.env.NODE_ENV === "test") return;

  schedulerHandle = setInterval(() => {
    evaluateAllActiveAlerts().catch((err) => {
      logger.warn({ err }, "Scheduled alert worker cycle error");
    });
  }, intervalMs);

  // Do not keep the Node event loop alive solely for this timer
  if (typeof schedulerHandle.unref === "function") {
    schedulerHandle.unref();
  }

  logger.info({ intervalMs }, "Multi-channel alert evaluation worker started");
}

export function stopAlertScheduler(): void {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}
