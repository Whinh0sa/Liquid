// ─── Portfolio Routes ─────────────────────────────────────────────────────────
//
// All routes require Clerk authentication via requireAuth middleware.
// Every DB query is scoped to req.auth.dbUserId — users never see each other's data.
//
// GET    /api/portfolio             → full portfolio + computed metrics
// POST   /api/portfolio             → add a new asset
// PATCH  /api/portfolio/:id         → update asset lifecycle status
// DELETE /api/portfolio/:id         → remove an asset
// GET    /api/portfolio/:id/alerts  → list price alerts for one asset
// POST   /api/portfolio/:id/alerts  → create a price alert
// PATCH  /api/portfolio/:id/alerts/:alertId → activate / deactivate / dismiss
// DELETE /api/portfolio/:id/alerts/:alertId → hard-delete an alert

import { Router } from "express";
import { eq, and, isNull, lte, inArray } from "drizzle-orm";
import { z } from "zod";
import {
  UpdateAssetStatusParams,
  UpdateAssetStatusBody,
} from "@workspace/api-zod";
import { assets, priceAlerts, insertAssetSchema } from "@workspace/db/schema";
import { db } from "../lib/db.js";
import { requireAuth } from "../middlewares/clerkAuth.js";

const router = Router();

// Apply Clerk auth to every portfolio route
router.use(requireAuth);

// ─── Shared helpers ──────────────────────────────────────────────────────────

import { STARTER_ASSETS } from "../services/starterAssets.js";
import { fetchMarketSoldComps, calculateFairMarketValue } from "../services/pricingWorker.js";
import {
  evaluateAndDispatchAlertsForUser,
  isAlertRuleTriggered,
} from "../services/alertDispatcher.js";


/** Compute daysAway from a stored cliffDate (UTC, integer, may be negative). */
function daysAwayFromCliff(cliffDate: Date): number {
  const msPerDay = 86_400_000;
  return Math.round((cliffDate.getTime() - Date.now()) / msPerDay);
}

/** Map a DB asset row into the API response shape the frontend expects. */
function toApiAsset(row: typeof assets.$inferSelect) {
  const daysAway = daysAwayFromCliff(row.cliffDate);
  return {
    id: row.id,
    category: row.category,
    make: row.make,
    model: row.model,
    storageCapacity: row.storageCapacity ?? undefined,
    purchasePrice: row.purchasePrice,         // cents
    currentValue: row.currentEstimatedValue,  // cents  (matches frontend key)
    depreciationCliff: {
      daysAway,
      projectedDrop: row.projectedDrop,       // cents
      reason: row.cliffReason ?? "Market event",
    },
    status: row.status,
  };
}

// ─── GET /api/portfolio ───────────────────────────────────────────────────────
router.get("/portfolio", async (req, res) => {
  const limitParam = typeof req.query.limit === "string" ? parseInt(req.query.limit, 10) : undefined;
  const offsetParam = typeof req.query.offset === "string" ? parseInt(req.query.offset, 10) : undefined;
  const limit = limitParam && !isNaN(limitParam) ? Math.min(100, Math.max(1, limitParam)) : undefined;
  const offset = offsetParam && !isNaN(offsetParam) ? Math.max(0, offsetParam) : undefined;

  let query = db
    .select()
    .from(assets)
    .where(and(eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)))
    .orderBy(assets.cliffDate);

  if (limit !== undefined) {
    query = (query as any).limit(limit);
  }
  if (offset !== undefined) {
    query = (query as any).offset(offset);
  }

  const rows = await query;

  const portfolio = rows.map(toApiAsset);

  const totalNetWorth = portfolio.reduce((s, a) => s + a.currentValue, 0) / 100;

  const capitalAtRisk =
    portfolio
      .filter((a) => a.depreciationCliff.daysAway < 15)
      .reduce((s, a) => s + a.depreciationCliff.projectedDrop, 0) / 100;

  res.json({
    portfolio,
    metrics: { totalNetWorth, capitalAtRisk },
    pagination: limit !== undefined ? { limit, offset: offset ?? 0, returned: rows.length } : undefined,
  });
});

// ─── POST /api/portfolio ──────────────────────────────────────────────────────
const CreateAssetBody = insertAssetSchema.omit({ userId: true });

router.post("/portfolio", async (req, res) => {
  const result = CreateAssetBody.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: result.error.flatten() });
    return;
  }

  const [inserted] = await db
    .insert(assets)
    .values({ ...result.data, userId: req.auth.dbUserId })
    .returning();

  req.log.info({ id: inserted.id, model: inserted.model }, "Asset created");
  res.status(201).json(toApiAsset(inserted));
});

// ─── POST /api/portfolio/seed ───────────────────────────────────────────
router.post("/portfolio/seed", async (req, res) => {
  const existing = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)))
    .limit(1);

  if (existing.length > 0) {
    res.status(400).json({ error: "Portfolio already has assets" });
    return;
  }

  const seeded = [];
  for (const asset of STARTER_ASSETS) {
    const [row] = await db
      .insert(assets)
      .values({ ...asset, userId: req.auth.dbUserId })
      .returning();
    seeded.push(toApiAsset(row));
  }

  req.log.info({ count: seeded.length }, "Starter assets seeded");
  res.status(201).json({ portfolio: seeded, message: "Starter assets seeded successfully" });
});

// ─── POST /api/portfolio/sync-pricing ─────────────────────────────────────────
router.post("/portfolio/sync-pricing", async (req, res) => {
  const userAssets = await db
    .select()
    .from(assets)
    .where(and(eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)));

  const syncResults = [];

  for (const asset of userAssets) {
    const comps = fetchMarketSoldComps(
      asset.model,
      asset.category,
      asset.currentEstimatedValue,
    );
    const updatedValue = calculateFairMarketValue(
      asset.currentEstimatedValue,
      comps,
    );

    if (updatedValue !== asset.currentEstimatedValue) {
      await db
        .update(assets)
        .set({ currentEstimatedValue: updatedValue, updatedAt: new Date() })
        .where(eq(assets.id, asset.id));
    }

    syncResults.push({
      assetId: asset.id,
      model: asset.model,
      previousValue: asset.currentEstimatedValue,
      updatedValue,
      delta: updatedValue - asset.currentEstimatedValue,
      comps,
    });
  }

  let alertEvaluation = {
    rulesEvaluated: 0,
    rulesTriggered: 0,
    deliveriesSent: 0,
    deliveriesFailed: 0,
    deliveriesSkipped: 0,
  };
  try {
    alertEvaluation = await evaluateAndDispatchAlertsForUser(req.auth.dbUserId);
  } catch (err) {
    req.log.warn({ err }, "Alert evaluation during pricing sync failed");
  }

  req.log.info(
    { count: syncResults.length, alertEvaluation },
    "Portfolio pricing synced",
  );
  res.json({
    syncedCount: syncResults.length,
    results: syncResults,
    alertEvaluation,
  });
});

// ─── PATCH /api/portfolio/:id ─────────────────────────────────────────────────
router.patch("/portfolio/:id", async (req, res) => {
  const paramsResult = UpdateAssetStatusParams.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({ error: "Invalid asset ID" });
    return;
  }

  const bodyResult = UpdateAssetStatusBody.safeParse(req.body);
  if (!bodyResult.success) {
    res.status(400).json({ error: "Invalid status value" });
    return;
  }

  const { id } = paramsResult.data;
  const { status } = bodyResult.data;

  const [updated] = await db
    .update(assets)
    .set({ status, updatedAt: new Date() })
    .where(and(eq(assets.id, id), eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)))
    .returning();

  if (!updated) {
    res.status(404).json({ error: `Asset ${id} not found` });
    return;
  }

  req.log.info({ id, status }, "Asset status updated");
  res.json(toApiAsset(updated));
});

// ─── POST /api/portfolio/batch-liquidate ──────────────────────────────────────
const BatchLiquidateBody = z.object({
  assetIds: z.array(z.string()).min(1).max(100),
});

router.post("/portfolio/batch-liquidate", async (req, res) => {
  const result = BatchLiquidateBody.safeParse(req.body);
  if (!result.success) {
    res.status(400).json({ error: result.error.flatten() });
    return;
  }

  const { assetIds } = result.data;

  const updatedRows = await db
    .update(assets)
    .set({ status: "LIQUIDATE", updatedAt: new Date() })
    .where(
      and(
        inArray(assets.id, assetIds),
        eq(assets.userId, req.auth.dbUserId),
        isNull(assets.deletedAt),
      ),
    )
    .returning();

  req.log.info({ count: updatedRows.length, assetIds }, "Batch liquidation complete");

  res.json({
    liquidatedCount: updatedRows.length,
    assets: updatedRows.map(toApiAsset),
  });
});

// ─── DELETE /api/portfolio/:id ────────────────────────────────────────────────
router.delete("/portfolio/:id", async (req, res) => {
  const { id } = req.params;

  const [deleted] = await db
    .update(assets)
    .set({ deletedAt: new Date() })
    .where(and(eq(assets.id, id), eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)))
    .returning({ id: assets.id });

  if (!deleted) {
    res.status(404).json({ error: `Asset ${id} not found` });
    return;
  }

  req.log.info({ id }, "Asset deleted");
  res.status(204).send();
});

// ─── Reusable asset-existence guard (scoped to user) ─────────────────────────
async function requireAsset(id: string, userId: string) {
  const [row] = await db
    .select({ id: assets.id })
    .from(assets)
    .where(and(eq(assets.id, id), eq(assets.userId, userId), isNull(assets.deletedAt)))
    .limit(1);
  return row ?? null;
}

// ─── GET /api/portfolio/:id/alerts ───────────────────────────────────────────
router.get("/portfolio/:id/alerts", async (req, res) => {
  const { id } = req.params;

  if (!(await requireAsset(id, req.auth.dbUserId))) {
    res.status(404).json({ error: `Asset ${id} not found` });
    return;
  }

  const rows = await db
    .select()
    .from(priceAlerts)
    .where(eq(priceAlerts.assetId, id))
    .orderBy(priceAlerts.createdAt);

  res.json({ alerts: rows });
});

// ─── POST /api/portfolio/:id/alerts ──────────────────────────────────────────
const CreateAlertBody = z
  .object({
    ruleType: z.enum(["PRICE_FLOOR", "CLIFF_LEAD_DAYS"]).optional().default("PRICE_FLOOR"),
    targetPrice: z.number().int().positive().nullable().optional(), // floor price in cents
    leadDays: z.number().int().min(1).max(365).nullable().optional(), // days before cliffDate
    severity: z.enum(["INFO", "WARNING", "CRITICAL"]).optional().default("WARNING"),
    label: z.string().trim().max(160).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (data.ruleType === "PRICE_FLOOR" && (!data.targetPrice || data.targetPrice <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["targetPrice"],
        message: "targetPrice (integer, cents) is required for PRICE_FLOOR rules",
      });
    }
    if (data.ruleType === "CLIFF_LEAD_DAYS" && (!data.leadDays || data.leadDays <= 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["leadDays"],
        message: "leadDays (integer 1-365) is required for CLIFF_LEAD_DAYS rules",
      });
    }
  });

router.post("/portfolio/:id/alerts", async (req, res) => {
  const { id } = req.params;

  if (!(await requireAsset(id, req.auth.dbUserId))) {
    res.status(404).json({ error: `Asset ${id} not found` });
    return;
  }

  const bodyResult = CreateAlertBody.safeParse(req.body);
  if (!bodyResult.success) {
    res.status(400).json({ error: bodyResult.error.flatten() });
    return;
  }

  const data = bodyResult.data;

  const [alert] = await db
    .insert(priceAlerts)
    .values({
      assetId: id,
      ruleType: data.ruleType,
      targetPrice: data.ruleType === "PRICE_FLOOR" ? (data.targetPrice ?? null) : null,
      leadDays: data.ruleType === "CLIFF_LEAD_DAYS" ? (data.leadDays ?? null) : null,
      severity: data.severity,
      label: data.label ?? null,
    })
    .returning();

  req.log.info(
    {
      assetId: id,
      ruleType: data.ruleType,
      targetPrice: data.targetPrice,
      leadDays: data.leadDays,
    },
    "Alert rule created",
  );
  res.status(201).json(alert);
});

// ─── PATCH /api/portfolio/:id/alerts/:alertId ─────────────────────────────────
const PatchAlertBody = z.object({
  isActive: z.boolean().optional(),
  dismiss: z.literal(true).optional(),
  targetPrice: z.number().int().positive().nullable().optional(),
  leadDays: z.number().int().min(1).max(365).nullable().optional(),
  severity: z.enum(["INFO", "WARNING", "CRITICAL"]).optional(),
  label: z.string().trim().max(160).nullable().optional(),
});

router.patch("/portfolio/:id/alerts/:alertId", async (req, res) => {
  const { id, alertId } = req.params;

  if (!(await requireAsset(id, req.auth.dbUserId))) {
    res.status(404).json({ error: `Asset ${id} not found` });
    return;
  }

  const bodyResult = PatchAlertBody.safeParse(req.body);
  if (!bodyResult.success) {
    res.status(400).json({ error: bodyResult.error.flatten() });
    return;
  }

  const now = new Date();
  const updates: Partial<typeof priceAlerts.$inferInsert> = {
    updatedAt: now,
  };

  if (bodyResult.data.dismiss) {
    updates.isActive = false;
    updates.dismissedAt = now;
    updates.triggeredAt = now;
  } else if (typeof bodyResult.data.isActive === "boolean") {
    updates.isActive = bodyResult.data.isActive;
    if (bodyResult.data.isActive) {
      updates.dismissedAt = null;
    }
  }

  if (bodyResult.data.targetPrice !== undefined) {
    updates.targetPrice = bodyResult.data.targetPrice;
  }
  if (bodyResult.data.leadDays !== undefined) {
    updates.leadDays = bodyResult.data.leadDays;
  }
  if (bodyResult.data.severity !== undefined) {
    updates.severity = bodyResult.data.severity;
  }
  if (bodyResult.data.label !== undefined) {
    updates.label = bodyResult.data.label;
  }

  const [updated] = await db
    .update(priceAlerts)
    .set(updates)
    // Security: scope update to the validated assetId to prevent IDOR
    .where(and(eq(priceAlerts.id, alertId), eq(priceAlerts.assetId, id)))
    .returning();

  if (!updated) {
    res.status(404).json({ error: `Alert ${alertId} not found` });
    return;
  }

  req.log.info({ alertId, updates }, "Alert rule updated");
  res.json(updated);
});

// ─── DELETE /api/portfolio/:id/alerts/:alertId ───────────────────────────────
router.delete("/portfolio/:id/alerts/:alertId", async (req, res) => {
  const { id, alertId } = req.params;

  if (!(await requireAsset(id, req.auth.dbUserId))) {
    res.status(404).json({ error: `Asset ${id} not found` });
    return;
  }

  const [deleted] = await db
    .delete(priceAlerts)
    // Security: scope delete to the validated assetId to prevent IDOR
    .where(and(eq(priceAlerts.id, alertId), eq(priceAlerts.assetId, id)))
    .returning({ id: priceAlerts.id });

  if (!deleted) {
    res.status(404).json({ error: `Alert ${alertId} not found` });
    return;
  }

  req.log.info({ alertId }, "Price alert deleted");
  res.status(204).send();
});

// ─── GET /api/portfolio/alerts/triggered ─────────────────────────────────────
router.get("/portfolio/alerts/triggered", async (req, res) => {
  const activeRows = await db
    .select({
      rule: priceAlerts,
      asset: assets,
    })
    .from(priceAlerts)
    .innerJoin(assets, eq(priceAlerts.assetId, assets.id))
    .where(
      and(
        eq(assets.userId, req.auth.dbUserId),
        isNull(assets.deletedAt),
        eq(priceAlerts.isActive, true),
        isNull(priceAlerts.dismissedAt),
      ),
    );

  const now = new Date();
  const triggered = activeRows
    .filter(({ rule, asset }) => isAlertRuleTriggered(rule, asset, now))
    .map(({ rule, asset }) => ({
      alertId: rule.id,
      assetId: rule.assetId,
      ruleType: rule.ruleType,
      severity: rule.severity,
      label: rule.label,
      targetPrice: rule.targetPrice,
      leadDays: rule.leadDays,
      currentValue: asset.currentEstimatedValue,
      daysAway: daysAwayFromCliff(asset.cliffDate),
      projectedDrop: asset.projectedDrop,
      cliffReason: asset.cliffReason ?? "Market event",
      model: asset.model,
      category: asset.category,
      triggeredAt: rule.triggeredAt ?? now,
    }));

  res.json({ triggered });
});

export default router;
