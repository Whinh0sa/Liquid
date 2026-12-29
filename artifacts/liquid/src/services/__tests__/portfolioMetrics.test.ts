import { describe, it, expect } from "vitest";
import { computePortfolioMetrics, type MetricAsset } from "../portfolioMetrics";

describe("portfolioMetrics service", () => {
  it("computes accurate aggregates for an empty portfolio", () => {
    const result = computePortfolioMetrics([]);
    expect(result.totalNetWorthDollars).toBe(0);
    expect(result.windowOpenCount).toBe(0);
    expect(result.urgentCount).toBe(0);
    expect(result.cliffCount).toBe(0);
    expect(result.atRiskTotalDollars).toBe(0);
    expect(result.dailyDecayRateDollars).toBe(0);
    expect(result.batchSellTargets.length).toBe(0);
  });

  it("calculates net worth and categorizes urgency tiers correctly", () => {
    const mockAssets: MetricAsset[] = [
      {
        id: "1",
        currentValue: 100000, // $1000
        purchasePrice: 120000,
        depreciationCliff: { daysAway: 10, projectedDrop: 20000, reason: "Keynote" }, // WINDOW
        status: "HOLD",
      },
      {
        id: "2",
        currentValue: 50000, // $500
        purchasePrice: 60000,
        depreciationCliff: { daysAway: 2, projectedDrop: 10000, reason: "Imminent Refresh" }, // URGENT
        status: "HOLD",
      },
      {
        id: "3",
        currentValue: 30000, // $300
        purchasePrice: 40000,
        depreciationCliff: { daysAway: 45, projectedDrop: 5000, reason: "Next Year" }, // PLANNED
        status: "HOLD",
      },
    ];

    const result = computePortfolioMetrics(mockAssets);

    expect(result.totalNetWorthDollars).toBe(1800); // 1000 + 500 + 300
    expect(result.atRiskTotalDollars).toBe(350); // 200 + 100 + 50
    expect(result.windowOpenCount).toBe(1);
    expect(result.urgentCount).toBe(1);
    expect(result.batchSellTargets.length).toBe(2); // items 1 and 2
  });

  it("excludes already liquidated or in-transit items from batch sell targets", () => {
    const mockAssets: MetricAsset[] = [
      {
        id: "1",
        currentValue: 100000,
        purchasePrice: 120000,
        depreciationCliff: { daysAway: 10, projectedDrop: 20000 },
        status: "LIQUIDATE",
      },
      {
        id: "2",
        currentValue: 50000,
        purchasePrice: 60000,
        depreciationCliff: { daysAway: 2, projectedDrop: 10000 },
        status: "HOLD",
      },
    ];

    const result = computePortfolioMetrics(mockAssets);
    expect(result.batchSellTargets.length).toBe(1);
    expect(result.batchSellTargets[0].id).toBe("2");
  });

  it("excludes SOLD assets from active net worth, at-risk capital, and batch targets while computing realized profit", () => {
    const mockAssets: MetricAsset[] = [
      {
        id: "active-1",
        currentValue: 80000, // $800
        purchasePrice: 100000,
        depreciationCliff: { daysAway: 5, projectedDrop: 12000, reason: "Keynote" },
        status: "HOLD",
      },
      {
        id: "sold-1",
        currentValue: 60000, // should NOT be counted in active net worth
        purchasePrice: 50000, // $500 basis
        depreciationCliff: { daysAway: 3, projectedDrop: 15000, reason: "Launch" },
        status: "SOLD",
        soldPrice: 70000, // $700 actual sale
        soldPlatform: "eBay",
        soldFees: 7000, // $70 fees
        shippingCost: 1500, // $15 shipping
        soldAt: "2026-12-20T12:00:00.000Z",
      },
    ];

    const result = computePortfolioMetrics(mockAssets);

    expect(result.totalNetWorthDollars).toBe(800);
    expect(result.atRiskTotalDollars).toBe(120);
    expect(result.batchSellTargets.map((a) => a.id)).toEqual(["active-1"]);
    expect(result.realized).toEqual({
      count: 1,
      grossProceedsDollars: 700,
      totalFeesDollars: 70,
      totalShippingDollars: 15,
      netProfitDollars: 115, // 700 - 500 - 70 - 15
      depreciationAvoidedDollars: 150,
    });
    expect(result.totalSavedDollars).toBe(150);
  });
});
