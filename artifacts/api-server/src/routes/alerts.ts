// ─── Multi-Channel Alert Engine Routes ───────────────────────────────────────
//
// Scoped to req.auth.dbUserId (except tokenized GET /api/alerts/calendar.ics).
//
// GET    /api/alerts/calendar.ics          → tokenized or authenticated RFC 5545 .ics feed
// GET    /api/alerts/calendar/token        → generate tokenized .ics feed URL for user
// GET    /api/alerts/vapid-public-key      → public VAPID key for browser Web Push subscription
// GET    /api/alerts/rules                 → list all alert rules across user's assets
// POST   /api/alerts/evaluate              → evaluate rules & dispatch notifications now
// GET    /api/alerts/channels              → list user's notification channels (secrets redacted)
// POST   /api/alerts/channels              → create EMAIL, WEB_PUSH, or WEBHOOK channel
// PATCH  /api/alerts/channels/:channelId   → update channel config / severity / enabled state
// DELETE /api/alerts/channels/:channelId   → delete channel
// POST   /api/alerts/channels/:channelId/test → send test notification & record audit delivery
// GET    /api/alerts/deliveries            → list delivery audit history

import crypto from "node:crypto";
import { Router, type Request, type Response, type NextFunction } from "express";
import { eq, and, isNull, desc } from "drizzle-orm";
import { z } from "zod";
import {
  assets,
  priceAlerts,
  notificationChannels,
  alertDeliveries,
} from "@workspace/db/schema";
import { db } from "../lib/db.js";
import { requireAuth } from "../middlewares/clerkAuth.js";
import { validateWebhookUrl } from "../services/webhookSecurity.js";
import { parseWebPushSubscription } from "../services/alertChannels.js";
import {
  dispatchToChannel,
  evaluateAndDispatchAlertsForUser,
  computeDaysAway,
  isAlertRuleTriggered,
} from "../services/alertDispatcher.js";
import {
  createCalendarFeedToken,
  verifyCalendarFeedToken,
  generateIcsCalendar,
} from "../services/icsGenerator.js";

const router = Router();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function sanitizeChannel(row: typeof notificationChannels.$inferSelect) {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    isEnabled: row.isEnabled,
    minSeverity: row.minSeverity,
    emailAddress: row.emailAddress,
    webhookUrl: row.webhookUrl,
    webhookProvider: row.webhookProvider,
    hasWebhookSecret: Boolean(row.webhookSecret),
    hasPushSubscription: Boolean(row.pushSubscriptionJson),
    consecutiveFailures: row.consecutiveFailures,
    circuitOpenUntil: row.circuitOpenUntil,
    lastSuccessAt: row.lastSuccessAt,
    lastError: row.lastError,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

// ─── GET /api/alerts/calendar.ics ────────────────────────────────────────────
// Supports either a signed `?token=...` query parameter (for external calendar
// subscriptions) OR standard Bearer auth via requireAuth.
async function resolveCalendarUser(req: Request, res: Response, next: NextFunction) {
  const token = typeof req.query.token === "string" ? req.query.token : "";
  if (token) {
    const userId = verifyCalendarFeedToken(token);
    if (!userId) {
      res.status(401).json({ error: "Invalid calendar feed token" });
      return;
    }
    req.auth = { clerkUserId: "calendar_token", dbUserId: userId };
    next();
    return;
  }
  return requireAuth(req, res, next);
}

router.get("/calendar.ics", resolveCalendarUser, async (req, res) => {
  const userAssets = await db
    .select()
    .from(assets)
    .where(and(eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)));

  const userRules = await db
    .select({
      id: priceAlerts.id,
      assetId: priceAlerts.assetId,
      ruleType: priceAlerts.ruleType,
      leadDays: priceAlerts.leadDays,
      targetPrice: priceAlerts.targetPrice,
      isActive: priceAlerts.isActive,
    })
    .from(priceAlerts)
    .innerJoin(assets, eq(priceAlerts.assetId, assets.id))
    .where(
      and(
        eq(assets.userId, req.auth.dbUserId),
        isNull(assets.deletedAt),
        eq(priceAlerts.isActive, true),
      ),
    );

  const ics = generateIcsCalendar(userAssets, userRules);

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader("Content-Disposition", 'attachment; filename="liquid-sell-windows.ics"');
  res.setHeader("Cache-Control", "private, max-age=300");
  res.status(200).send(ics);
});

// All remaining routes require authenticated user
router.use(requireAuth);

// ─── GET /api/alerts/calendar/token ──────────────────────────────────────────
router.get("/calendar/token", (req, res) => {
  const token = createCalendarFeedToken(req.auth.dbUserId);
  const feedPath = `/api/alerts/calendar.ics?token=${encodeURIComponent(token)}`;
  const protocol = req.protocol || "https";
  const host = req.get("host");
  const feedUrl = host ? `${protocol}://${host}${feedPath}` : feedPath;

  res.json({ token, feedPath, feedUrl });
});

// ─── GET /api/alerts/vapid-public-key ────────────────────────────────────────
router.get("/vapid-public-key", (_req, res) => {
  res.json({
    publicKey: process.env.VAPID_PUBLIC_KEY ?? null,
    configured: Boolean(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY),
  });
});

// ─── GET /api/alerts/rules ───────────────────────────────────────────────────
router.get("/rules", async (req, res) => {
  const rows = await db
    .select({
      rule: priceAlerts,
      asset: {
        id: assets.id,
        model: assets.model,
        category: assets.category,
        currentEstimatedValue: assets.currentEstimatedValue,
        projectedDrop: assets.projectedDrop,
        cliffDate: assets.cliffDate,
        cliffReason: assets.cliffReason,
        status: assets.status,
      },
    })
    .from(priceAlerts)
    .innerJoin(assets, eq(priceAlerts.assetId, assets.id))
    .where(and(eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)))
    .orderBy(desc(priceAlerts.createdAt));

  const now = new Date();
  const rules = rows.map(({ rule, asset }) => ({
    ...rule,
    isCurrentlyTriggered: isAlertRuleTriggered(rule, asset, now),
    asset: {
      id: asset.id,
      model: asset.model,
      category: asset.category,
      currentValue: asset.currentEstimatedValue,
      projectedDrop: asset.projectedDrop,
      daysAway: computeDaysAway(asset.cliffDate, now),
      cliffDate: asset.cliffDate.toISOString(),
      cliffReason: asset.cliffReason ?? "Market event",
      status: asset.status,
    },
  }));

  res.json({ rules });
});

// ─── POST /api/alerts/evaluate ───────────────────────────────────────────────
router.post("/evaluate", async (req, res) => {
  const summary = await evaluateAndDispatchAlertsForUser(req.auth.dbUserId);
  req.log?.info({ summary }, "Manual alert evaluation completed");
  res.json(summary);
});

// ─── GET /api/alerts/channels ────────────────────────────────────────────────
router.get("/channels", async (req, res) => {
  const rows = await db
    .select()
    .from(notificationChannels)
    .where(eq(notificationChannels.userId, req.auth.dbUserId))
    .orderBy(desc(notificationChannels.createdAt));

  res.json({ channels: rows.map(sanitizeChannel) });
});

// ─── POST /api/alerts/channels ───────────────────────────────────────────────
const CreateChannelBody = z.object({
  type: z.enum(["EMAIL", "WEB_PUSH", "WEBHOOK"]),
  name: z.string().trim().min(1).max(120),
  isEnabled: z.boolean().optional().default(true),
  minSeverity: z.enum(["INFO", "WARNING", "CRITICAL"]).optional().default("INFO"),
  emailAddress: z.string().trim().email().optional(),
  webhookUrl: z.string().trim().optional(),
  webhookSecret: z.string().trim().max(256).optional(),
  webhookProvider: z.enum(["GENERIC", "SLACK", "TEAMS"]).optional().default("GENERIC"),
  pushSubscriptionJson: z.string().optional(),
});

router.post("/channels", async (req, res) => {
  const parsed = CreateChannelBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;

  if (data.type === "EMAIL" && !data.emailAddress) {
    res.status(400).json({ error: "emailAddress is required for EMAIL channels" });
    return;
  }

  let normalizedWebhookUrl: string | null = null;
  let webhookSecret: string | null = null;
  if (data.type === "WEBHOOK") {
    const check = validateWebhookUrl(data.webhookUrl ?? "");
    if (!check.valid || !check.normalizedUrl) {
      res.status(400).json({ error: check.reason || "Invalid webhook URL" });
      return;
    }
    normalizedWebhookUrl = check.normalizedUrl;
    webhookSecret = data.webhookSecret || crypto.randomBytes(24).toString("hex");
  }

  if (data.type === "WEB_PUSH") {
    const sub = parseWebPushSubscription(data.pushSubscriptionJson ?? "");
    if (!sub) {
      res.status(400).json({ error: "Valid pushSubscriptionJson with endpoint is required" });
      return;
    }
    const endpointCheck = validateWebhookUrl(sub.endpoint);
    if (!endpointCheck.valid) {
      res.status(400).json({ error: `Invalid Web Push endpoint: ${endpointCheck.reason}` });
      return;
    }
  }

  const [created] = await db
    .insert(notificationChannels)
    .values({
      userId: req.auth.dbUserId,
      type: data.type,
      name: data.name,
      isEnabled: data.isEnabled,
      minSeverity: data.minSeverity,
      emailAddress: data.type === "EMAIL" ? data.emailAddress : null,
      webhookUrl: normalizedWebhookUrl,
      webhookSecret,
      webhookProvider: data.type === "WEBHOOK" ? data.webhookProvider : null,
      pushSubscriptionJson: data.type === "WEB_PUSH" ? data.pushSubscriptionJson : null,
    })
    .returning();

  req.log?.info({ channelId: created.id, type: created.type }, "Notification channel created");
  res.status(201).json({
    channel: sanitizeChannel(created),
    ...(data.type === "WEBHOOK" && !data.webhookSecret ? { generatedWebhookSecret: webhookSecret } : {}),
  });
});

// ─── PATCH /api/alerts/channels/:channelId ───────────────────────────────────
const UpdateChannelBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  isEnabled: z.boolean().optional(),
  minSeverity: z.enum(["INFO", "WARNING", "CRITICAL"]).optional(),
  emailAddress: z.string().trim().email().optional(),
  webhookUrl: z.string().trim().optional(),
  webhookSecret: z.string().trim().max(256).optional(),
  webhookProvider: z.enum(["GENERIC", "SLACK", "TEAMS"]).optional(),
  pushSubscriptionJson: z.string().optional(),
});

router.patch("/channels/:channelId", async (req, res) => {
  const { channelId } = req.params;
  if (!UUID_REGEX.test(channelId)) {
    res.status(400).json({ error: "Invalid channel ID" });
    return;
  }

  const parsed = UpdateChannelBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.flatten() });
    return;
  }

  const updates: Partial<typeof notificationChannels.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (parsed.data.name !== undefined) updates.name = parsed.data.name;
  if (parsed.data.isEnabled !== undefined) {
    updates.isEnabled = parsed.data.isEnabled;
    if (parsed.data.isEnabled) {
      updates.consecutiveFailures = 0;
      updates.circuitOpenUntil = null;
    }
  }
  if (parsed.data.minSeverity !== undefined) updates.minSeverity = parsed.data.minSeverity;
  if (parsed.data.emailAddress !== undefined) updates.emailAddress = parsed.data.emailAddress;
  if (parsed.data.webhookProvider !== undefined) updates.webhookProvider = parsed.data.webhookProvider;
  if (parsed.data.webhookSecret !== undefined) updates.webhookSecret = parsed.data.webhookSecret;

  if (parsed.data.webhookUrl !== undefined) {
    const check = validateWebhookUrl(parsed.data.webhookUrl);
    if (!check.valid || !check.normalizedUrl) {
      res.status(400).json({ error: check.reason || "Invalid webhook URL" });
      return;
    }
    updates.webhookUrl = check.normalizedUrl;
  }

  if (parsed.data.pushSubscriptionJson !== undefined) {
    const sub = parseWebPushSubscription(parsed.data.pushSubscriptionJson);
    if (!sub) {
      res.status(400).json({ error: "Invalid pushSubscriptionJson" });
      return;
    }
    const endpointCheck = validateWebhookUrl(sub.endpoint);
    if (!endpointCheck.valid) {
      res.status(400).json({ error: `Invalid Web Push endpoint: ${endpointCheck.reason}` });
      return;
    }
    updates.pushSubscriptionJson = parsed.data.pushSubscriptionJson;
  }

  const [updated] = await db
    .update(notificationChannels)
    .set(updates)
    .where(
      and(
        eq(notificationChannels.id, channelId),
        eq(notificationChannels.userId, req.auth.dbUserId),
      ),
    )
    .returning();

  if (!updated) {
    res.status(404).json({ error: `Channel ${channelId} not found` });
    return;
  }

  res.json({ channel: sanitizeChannel(updated) });
});

// ─── DELETE /api/alerts/channels/:channelId ──────────────────────────────────
router.delete("/channels/:channelId", async (req, res) => {
  const { channelId } = req.params;
  if (!UUID_REGEX.test(channelId)) {
    res.status(400).json({ error: "Invalid channel ID" });
    return;
  }

  const [deleted] = await db
    .delete(notificationChannels)
    .where(
      and(
        eq(notificationChannels.id, channelId),
        eq(notificationChannels.userId, req.auth.dbUserId),
      ),
    )
    .returning({ id: notificationChannels.id });

  if (!deleted) {
    res.status(404).json({ error: `Channel ${channelId} not found` });
    return;
  }

  res.status(204).send();
});

// ─── POST /api/alerts/channels/:channelId/test ───────────────────────────────
router.post("/channels/:channelId/test", async (req, res) => {
  const { channelId } = req.params;
  if (!UUID_REGEX.test(channelId)) {
    res.status(400).json({ error: "Invalid channel ID" });
    return;
  }

  const [channel] = await db
    .select()
    .from(notificationChannels)
    .where(
      and(
        eq(notificationChannels.id, channelId),
        eq(notificationChannels.userId, req.auth.dbUserId),
      ),
    )
    .limit(1);

  if (!channel) {
    res.status(404).json({ error: `Channel ${channelId} not found` });
    return;
  }

  const now = new Date();
  const idempotencyKey = `test:${channel.id}:${now.getTime()}:${crypto.randomBytes(4).toString("hex")}`;

  const outcome = await dispatchToChannel({
    userId: req.auth.dbUserId,
    channel,
    alertRuleId: null,
    idempotencyKey,
    ignoreSeverityCheck: true,
    payload: {
      eventType: "TEST",
      severity: "INFO",
      title: `Liquid Test Delivery (${channel.name})`,
      message:
        "This is a verified test alert from your Liquid Multi-Channel Alert Engine. Your channel is configured and ready for price-floor and cliff lead-time alerts.",
      timestamp: now.toISOString(),
    },
    now,
  });

  res.status(outcome.status === "DELIVERED" ? 200 : 502).json({
    outcome,
  });
});

// ─── GET /api/alerts/deliveries ──────────────────────────────────────────────
router.get("/deliveries", async (req, res) => {
  const limitParam =
    typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : 50;
  const limit = Number.isNaN(limitParam) ? 50 : Math.min(100, Math.max(1, limitParam));

  const rows = await db
    .select({
      delivery: alertDeliveries,
      channelName: notificationChannels.name,
      channelType: notificationChannels.type,
    })
    .from(alertDeliveries)
    .innerJoin(
      notificationChannels,
      eq(alertDeliveries.channelId, notificationChannels.id),
    )
    .where(eq(alertDeliveries.userId, req.auth.dbUserId))
    .orderBy(desc(alertDeliveries.createdAt))
    .limit(limit);

  const deliveries = rows.map(({ delivery, channelName, channelType }) => ({
    ...delivery,
    channelName,
    channelType,
  }));

  res.json({ deliveries });
});

export default router;
