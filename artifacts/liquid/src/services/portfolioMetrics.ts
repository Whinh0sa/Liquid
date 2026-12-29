// ─── Portfolio Metrics Service ────────────────────────────────────────────────
//
// Pure, deterministic business logic for calculating executive aggregates:
//   - Net Worth & Purchase Baseline
//   - Window Open Counts (actionable exit timing)
//   - Urgent Approaching Cliffs (<14 days)
//   - Capital At Risk & Amortized Daily Decay
//   - Batch Exit Candidates

import { computeSellWindow } from "@/lib/sellWindow";

export interface MetricAsset {
  id: string;
  category?: string;
  model?: string;
  currentValue: number;       // in cents
  purchasePrice: number;      // in cents
  depreciationCliff: {
    daysAway: number;
    projectedDrop: number;    // in cents
    reason?: string;
  };
  status: string;
  soldPrice?: number;         // in cents
  soldPlatform?: string;
  soldFees?: number;          // in cents
  shippingCost?: number;      // in cents
  soldAt?: string;
}

export interface RealizedSummary {
  count: number;
  grossProceedsDollars: number;
  totalFeesDollars: number;
  totalShippingDollars: number;
  netProfitDollars: number;
  depreciationAvoidedDollars: number;
}

export interface ComputedPortfolioMetrics<T extends MetricAsset = MetricAsset> {
  totalNetWorthDollars: number;
  totalPurchaseBasisDollars: number;
  totalSavedDollars: number;
  atRiskTotalDollars: number;
  dailyDecayRateDollars: number;
  windowOpenCount: number;
  urgentCount: number;
  cliffCount: number;
  actionableAssets: T[];
  batchSellTargets: T[];
  realized: RealizedSummary;
}

/**
 * Computes net realized profit in cents for a sold asset:
 *   soldPrice - purchasePrice - soldFees - shippingCost
 */
export function computeAssetNetProfitCents(asset: {
  soldPrice?: number;
  purchasePrice: number;
  soldFees?: number;
  shippingCost?: number;
}): number {
  const sale = asset.soldPrice ?? 0;
  const fees = asset.soldFees ?? 0;
  const shipping = asset.shippingCost ?? 0;
  return sale - asset.purchasePrice - fees - shipping;
}

/**
 * Computes portfolio metrics from persisted asset list.
 * Excludes SOLD items from active net worth, at-risk capital, and batch sell targets.
 */
export function computePortfolioMetrics<T extends MetricAsset = MetricAsset>(
  assets: T[],
  sellingIds: Set<string> = new Set(),
): ComputedPortfolioMetrics<T> {
  let totalNetWorthCents = 0;
  let totalPurchaseBasisCents = 0;
  let atRiskTotalCents = 0;
  let dailyDecayCents = 0;
  let windowOpenCount = 0;
  let urgentCount = 0;
  let cliffCount = 0;

  let realizedCount = 0;
  let realizedGrossProceedsCents = 0;
  let realizedFeesCents = 0;
  let realizedShippingCents = 0;
  let realizedNetProfitCents = 0;
  let realizedDepreciationAvoidedCents = 0;

  const actionableAssets: T[] = [];
  const batchSellTargets: T[] = [];

  for (const asset of assets) {
    if (asset.status === "SOLD") {
      realizedCount++;
      realizedGrossProceedsCents += asset.soldPrice ?? 0;
      realizedFeesCents += asset.soldFees ?? 0;
      realizedShippingCents += asset.shippingCost ?? 0;
      realizedNetProfitCents += computeAssetNetProfitCents(asset);
      realizedDepreciationAvoidedCents += asset.depreciationCliff.projectedDrop;
      continue;
    }

    totalNetWorthCents += asset.currentValue;
    totalPurchaseBasisCents += asset.purchasePrice;
    atRiskTotalCents += asset.depreciationCliff.projectedDrop;

    const daysAway = asset.depreciationCliff.daysAway;
    const dropCents = asset.depreciationCliff.projectedDrop;
    const safeDays = Math.max(1, Math.abs(daysAway));

    // Amortized daily decay
    if (dropCents > 0) {
      dailyDecayCents += dropCents / safeDays;
    }

    const sw = computeSellWindow(daysAway, dropCents / 100);

    if (sw.urgency === "WINDOW") {
      windowOpenCount++;
    } else if (sw.urgency === "URGENT") {
      urgentCount++;
    } else if (sw.urgency === "CLIFF") {
      cliffCount++;
    }

    const isPendingExit =
      asset.status === "LIQUIDATE" ||
      asset.status === "IN_TRANSIT" ||
      sellingIds.has(asset.id);

    if (!isPendingExit && (sw.urgency === "WINDOW" || sw.urgency === "URGENT")) {
      actionableAssets.push(asset);
      batchSellTargets.push(asset);
    }
  }

  const realized: RealizedSummary = {
    count: realizedCount,
    grossProceedsDollars: Math.round(realizedGrossProceedsCents) / 100,
    totalFeesDollars: Math.round(realizedFeesCents) / 100,
    totalShippingDollars: Math.round(realizedShippingCents) / 100,
    netProfitDollars: Math.round(realizedNetProfitCents) / 100,
    depreciationAvoidedDollars: Math.round(realizedDepreciationAvoidedCents) / 100,
  };

  return {
    totalNetWorthDollars: Math.round(totalNetWorthCents / 100),
    totalPurchaseBasisDollars: Math.round(totalPurchaseBasisCents / 100),
    totalSavedDollars: realized.depreciationAvoidedDollars,
    atRiskTotalDollars: Math.round(atRiskTotalCents / 100),
    dailyDecayRateDollars: Math.round((dailyDecayCents / 100) * 100) / 100,
    windowOpenCount,
    urgentCount,
    cliffCount,
    actionableAssets,
    batchSellTargets,
    realized,
  };
}
