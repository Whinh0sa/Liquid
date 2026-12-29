// ─── Realized Metrics & Sale Status Validation Service ───────────────────────
//
// Pure helpers for:
//   - Net realized profit calculation (in integer cents)
//   - Portfolio-level realized metrics aggregation (in dollars)
//   - Validating PATCH /api/portfolio/:id payloads and constructing DB updates

import { UpdateAssetStatusBody } from "@workspace/api-zod";
import type { AssetStatus } from "@workspace/db/schema";

export interface RealizedAssetInput {
  status: string;
  purchasePrice: number;
  projectedDrop: number;
  soldPrice: number | null;
  soldFees: number | null;
  shippingCost: number | null;
}

export interface RealizedMetricsSummary {
  count: number;
  grossProceeds: number;
  totalFees: number;
  totalShipping: number;
  netProfit: number;
  depreciationAvoided: number;
}

export interface StatusUpdateFields {
  status: AssetStatus;
  soldPrice: number | null;
  soldPlatform: string | null;
  soldFees: number | null;
  shippingCost: number | null;
  soldAt: Date | null;
  updatedAt: Date;
}

/**
 * Computes net realized profit in integer cents for a sold asset:
 *   soldPrice - purchasePrice - soldFees - shippingCost
 */
export function computeNetProfitCents(asset: {
  soldPrice: number | null;
  purchasePrice: number;
  soldFees: number | null;
  shippingCost: number | null;
}): number {
  const sale = asset.soldPrice ?? 0;
  const fees = asset.soldFees ?? 0;
  const shipping = asset.shippingCost ?? 0;
  return sale - asset.purchasePrice - fees - shipping;
}

/** Round integer cents to a 2-decimal dollar number. */
function centsToDollars(cents: number): number {
  return Math.round(cents) / 100;
}

/**
 * Computes server-side realized performance summary across all SOLD assets.
 */
export function computeRealizedMetrics(
  rows: RealizedAssetInput[],
): RealizedMetricsSummary {
  let count = 0;
  let grossProceedsCents = 0;
  let totalFeesCents = 0;
  let totalShippingCents = 0;
  let netProfitCents = 0;
  let depreciationAvoidedCents = 0;

  for (const row of rows) {
    if (row.status !== "SOLD") continue;
    count++;
    const sale = row.soldPrice ?? 0;
    const fees = row.soldFees ?? 0;
    const shipping = row.shippingCost ?? 0;

    grossProceedsCents += sale;
    totalFeesCents += fees;
    totalShippingCents += shipping;
    netProfitCents += computeNetProfitCents(row);
    depreciationAvoidedCents += row.projectedDrop;
  }

  return {
    count,
    grossProceeds: centsToDollars(grossProceedsCents),
    totalFees: centsToDollars(totalFeesCents),
    totalShipping: centsToDollars(totalShippingCents),
    netProfit: centsToDollars(netProfitCents),
    depreciationAvoided: centsToDollars(depreciationAvoidedCents),
  };
}

export type ValidationResult =
  | { success: true; data: StatusUpdateFields }
  | { success: false; error: string };

/**
 * Validates a PATCH /api/portfolio/:id request body against UpdateAssetStatusBody
 * and enforces integer-cent accounting rules:
 *   - When status === "SOLD": soldPrice is required and must be a non-negative integer;
 *     soldFees and shippingCost default to 0 (non-negative integers); soldAt defaults to now.
 *   - When status !== "SOLD": all five sale columns are cleared to null.
 */
export function validateAndBuildStatusUpdate(
  rawBody: unknown,
  now: Date = new Date(),
): ValidationResult {
  const parsed = UpdateAssetStatusBody.safeParse(rawBody);
  if (!parsed.success) {
    return {
      success: false,
      error: parsed.error.issues[0]?.message ?? "Invalid status payload",
    };
  }

  const { status, soldPrice, soldPlatform, soldFees, shippingCost, soldAt } =
    parsed.data;

  if (status === "SOLD") {
    if (soldPrice === undefined || !Number.isInteger(soldPrice) || soldPrice < 0) {
      return {
        success: false,
        error: "soldPrice must be a non-negative integer (in cents) when marking an asset as SOLD",
      };
    }

    const fees = soldFees ?? 0;
    if (!Number.isInteger(fees) || fees < 0) {
      return {
        success: false,
        error: "soldFees must be a non-negative integer (in cents)",
      };
    }

    const shipping = shippingCost ?? 0;
    if (!Number.isInteger(shipping) || shipping < 0) {
      return {
        success: false,
        error: "shippingCost must be a non-negative integer (in cents)",
      };
    }

    const resolvedSoldAt = soldAt ?? now;
    if (Number.isNaN(resolvedSoldAt.getTime())) {
      return {
        success: false,
        error: "soldAt must be a valid ISO-8601 date",
      };
    }

    const trimmedPlatform = soldPlatform?.trim();

    return {
      success: true,
      data: {
        status,
        soldPrice,
        soldPlatform: trimmedPlatform ? trimmedPlatform : null,
        soldFees: fees,
        shippingCost: shipping,
        soldAt: resolvedSoldAt,
        updatedAt: now,
      },
    };
  }

  // Reverting to or moving between active statuses clears any prior sale fields.
  return {
    success: true,
    data: {
      status,
      soldPrice: null,
      soldPlatform: null,
      soldFees: null,
      shippingCost: null,
      soldAt: null,
      updatedAt: now,
    },
  };
}
