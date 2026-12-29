// ─── Market Intelligence Routes ───────────────────────────────────────────────
//
// GET /api/market/catalysts           → authenticated, user-scoped release catalysts
// GET /api/market/demand              → category liquidity metrics for all 8 AssetCategoryKeys
// GET /api/market/demand/:category    → single category demand metric
// GET /api/market/catalog/match       → verified catalog search by make/model/category
// GET /api/market/feeds               → verified active market adapter counts

import { Router } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { assets } from "@workspace/db/schema";
import { db } from "../lib/db.js";
import { requireAuth } from "../middlewares/clerkAuth.js";
import {
  ASSET_CATEGORY_KEYS,
  getAllCategoryDemand,
  getCategoryDemand,
  getConnectedFeedSummary,
  isValidCategoryKey,
  matchCatalogAsset,
  matchUserCatalysts,
} from "../services/marketIntelligence.js";

const router = Router();

// ─── GET /api/market/catalysts (Authenticated, user-scoped) ───────────────────
router.get("/catalysts", requireAuth, async (req, res) => {
  const userAssets = await db
    .select({
      id: assets.id,
      make: assets.make,
      model: assets.model,
      category: assets.category,
    })
    .from(assets)
    .where(and(eq(assets.userId, req.auth.dbUserId), isNull(assets.deletedAt)));

  const payload = matchUserCatalysts(userAssets);
  req.log.info(
    { matchedCount: payload.catalysts.length, assetCount: userAssets.length },
    "Market catalysts matched for user portfolio",
  );
  res.json(payload);
});

// ─── GET /api/market/demand ───────────────────────────────────────────────────
router.get("/demand", (_req, res) => {
  res.json(getAllCategoryDemand());
});

// ─── GET /api/market/demand/:category ─────────────────────────────────────────
router.get("/demand/:category", (req, res) => {
  const rawCategory = req.params.category;
  if (!rawCategory || !isValidCategoryKey(rawCategory)) {
    res.status(400).json({
      error: `Invalid category "${rawCategory}". Expected one of: ${ASSET_CATEGORY_KEYS.join(", ")}`,
    });
    return;
  }

  const daysAwayRaw = typeof req.query.daysAway === "string" ? Number(req.query.daysAway) : undefined;
  const daysAway = daysAwayRaw !== undefined && Number.isFinite(daysAwayRaw) ? daysAwayRaw : undefined;

  res.json(getCategoryDemand(rawCategory, daysAway));
});

// ─── GET /api/market/catalog/match ────────────────────────────────────────────
router.get("/catalog/match", (req, res) => {
  const make = typeof req.query.make === "string" ? req.query.make : undefined;
  const model = typeof req.query.model === "string" ? req.query.model : undefined;
  const category = typeof req.query.category === "string" ? req.query.category : undefined;

  res.json(matchCatalogAsset({ make, model, category }));
});

// ─── GET /api/market/feeds ────────────────────────────────────────────────────
router.get("/feeds", (_req, res) => {
  res.json(getConnectedFeedSummary());
});

export default router;
