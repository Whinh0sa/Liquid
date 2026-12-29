import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import portfolioRouter from "../portfolio.js";
import { db } from "../../lib/db.js";
import {
  computeNetProfitCents,
  computeRealizedMetrics,
  validateAndBuildStatusUpdate,
} from "../../services/realizedMetrics.js";

// ─── Mocks ────────────────────────────────────────────────────────────────────

vi.mock("../../middlewares/clerkAuth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.auth = { clerkUserId: "clerk_user_1", dbUserId: "db_user_1" };
    next();
  },
}));

vi.mock("../../lib/db.js", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: any, next: any) => {
    req.log = { info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use("/api", portfolioRouter);
  return app;
}

async function request(
  app: express.Express,
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
): Promise<{ status: number; json: any }> {
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    server.close();
  }
}

// ─── Pure unit tests: Net profit math & Zod validation ───────────────────────

describe("realizedMetrics service", () => {
  it("computes net realized profit in integer cents accurately", () => {
    // Sold for $900, bought for $700, fees $85.50, shipping $14.50 => +$100.00 (10000 cents)
    expect(
      computeNetProfitCents({
        soldPrice: 90000,
        purchasePrice: 70000,
        soldFees: 8550,
        shippingCost: 1450,
      }),
    ).toBe(10000);

    // Loss scenario: sold for $500, bought for $1000, fees $50, shipping $20 => -$570 (-57000 cents)
    expect(
      computeNetProfitCents({
        soldPrice: 50000,
        purchasePrice: 100000,
        soldFees: 5000,
        shippingCost: 2000,
      }),
    ).toBe(-57000);

    // Null fees/shipping default to 0
    expect(
      computeNetProfitCents({
        soldPrice: 65000,
        purchasePrice: 60000,
        soldFees: null,
        shippingCost: null,
      }),
    ).toBe(5000);
  });

  it("aggregates realizedMetrics only across SOLD rows", () => {
    const metrics = computeRealizedMetrics([
      {
        status: "HOLD",
        purchasePrice: 100000,
        projectedDrop: 20000,
        soldPrice: null,
        soldFees: null,
        shippingCost: null,
      },
      {
        status: "LISTED",
        purchasePrice: 50000,
        projectedDrop: 10000,
        soldPrice: null,
        soldFees: null,
        shippingCost: null,
      },
      {
        status: "SOLD",
        purchasePrice: 100000,
        projectedDrop: 15000,
        soldPrice: 125000,
        soldFees: 12500,
        shippingCost: 2500,
      },
      {
        status: "SOLD",
        purchasePrice: 50000,
        projectedDrop: 8000,
        soldPrice: 42000,
        soldFees: 2000,
        shippingCost: 1000,
      },
    ]);

    expect(metrics).toEqual({
      count: 2,
      grossProceeds: 1670,
      totalFees: 145,
      totalShipping: 35,
      netProfit: -10, // (+100) + (-110) = -10
      depreciationAvoided: 230,
    });
  });

  it("validates SOLD payloads, applies defaults, and rejects invalid cents", () => {
    const fixedNow = new Date("2026-12-29T12:00:00.000Z");

    // Valid SOLD with defaults for fees, shipping, soldAt
    const ok = validateAndBuildStatusUpdate(
      { status: "SOLD", soldPrice: 85000, soldPlatform: "  eBay  " },
      fixedNow,
    );
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data).toEqual({
        status: "SOLD",
        soldPrice: 85000,
        soldPlatform: "eBay",
        soldFees: 0,
        shippingCost: 0,
        soldAt: fixedNow,
        updatedAt: fixedNow,
      });
    }

    // Missing soldPrice on SOLD
    expect(validateAndBuildStatusUpdate({ status: "SOLD" }).success).toBe(false);

    // Negative cents rejected
    expect(
      validateAndBuildStatusUpdate({ status: "SOLD", soldPrice: -100 }).success,
    ).toBe(false);
    expect(
      validateAndBuildStatusUpdate({
        status: "SOLD",
        soldPrice: 50000,
        soldFees: -50,
      }).success,
    ).toBe(false);
    expect(
      validateAndBuildStatusUpdate({
        status: "SOLD",
        soldPrice: 50000,
        shippingCost: -1,
      }).success,
    ).toBe(false);

    // Non-integer float cents rejected
    expect(
      validateAndBuildStatusUpdate({ status: "SOLD", soldPrice: 500.5 }).success,
    ).toBe(false);

    // Invalid status rejected
    expect(validateAndBuildStatusUpdate({ status: "ARCHIVED" }).success).toBe(
      false,
    );
  });

  it("clears all five sale columns when reverting to HOLD or LISTED", () => {
    const fixedNow = new Date("2026-12-29T12:00:00.000Z");

    for (const status of ["HOLD", "LISTED"] as const) {
      const result = validateAndBuildStatusUpdate({ status }, fixedNow);
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data).toEqual({
          status,
          soldPrice: null,
          soldPlatform: null,
          soldFees: null,
          shippingCost: null,
          soldAt: null,
          updatedAt: fixedNow,
        });
      }
    }
  });
});

// ─── Route integration tests (mocked DB) ─────────────────────────────────────

describe("Portfolio routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/portfolio excludes SOLD items from active totalNetWorth and capitalAtRisk and returns realizedMetrics", async () => {
    const soonCliff = new Date(Date.now() + 5 * 86_400_000);
    const soldAtDate = new Date("2026-12-20T12:00:00.000Z");

    const mockRows = [
      {
        id: "asset-active",
        userId: "db_user_1",
        category: "TECH",
        make: "Apple",
        model: "iPhone 14 Pro",
        storageCapacity: "256GB",
        purchasePrice: 109900,
        currentEstimatedValue: 60000,
        projectedDrop: 10000,
        cliffDate: soonCliff,
        cliffReason: "Keynote",
        status: "HOLD",
        soldPrice: null,
        soldPlatform: null,
        soldFees: null,
        shippingCost: null,
        soldAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      },
      {
        id: "asset-sold",
        userId: "db_user_1",
        category: "AUDIO",
        make: "Sony",
        model: "WH-1000XM5",
        storageCapacity: null,
        purchasePrice: 35000,
        currentEstimatedValue: 22000,
        projectedDrop: 5000,
        cliffDate: soonCliff,
        cliffReason: "XM6 Launch",
        status: "SOLD",
        soldPrice: 40000,
        soldPlatform: "eBay",
        soldFees: 3000,
        shippingCost: 1500,
        soldAt: soldAtDate,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      },
    ];

    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          orderBy: vi.fn().mockResolvedValue(mockRows),
        }),
      }),
    });

    const app = buildApp();
    const res = await request(app, "GET", "/api/portfolio");

    expect(res.status).toBe(200);
    // Active net worth excludes the SOLD Sony item ($600 only, not $820)
    expect(res.json.metrics.totalNetWorth).toBe(600);
    // Capital at risk excludes the SOLD Sony item ($100 only, not $150)
    expect(res.json.metrics.capitalAtRisk).toBe(100);
    // Server-computed realizedMetrics
    expect(res.json.realizedMetrics).toEqual({
      count: 1,
      grossProceeds: 400,
      totalFees: 30,
      totalShipping: 15,
      netProfit: 5, // 400 - 350 - 30 - 15
      depreciationAvoided: 50,
    });

    // Backward-compatible optional properties on active vs sold asset
    const activeApiAsset = res.json.portfolio.find((a: any) => a.id === "asset-active");
    expect(activeApiAsset.soldPrice).toBeUndefined();
    const soldApiAsset = res.json.portfolio.find((a: any) => a.id === "asset-sold");
    expect(soldApiAsset.soldPrice).toBe(40000);
    expect(soldApiAsset.soldPlatform).toBe("eBay");
    expect(soldApiAsset.soldAt).toBe(soldAtDate.toISOString());
  });

  it("PATCH /api/portfolio/:id saves sale fields on SOLD and clears them when reverting to HOLD", async () => {
    const soldAtDate = new Date("2026-12-25T12:00:00.000Z");
    const setSpy = vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([
          {
            id: "asset-1",
            userId: "db_user_1",
            category: "TECH",
            make: "Apple",
            model: "MacBook Pro",
            storageCapacity: null,
            purchasePrice: 150000,
            currentEstimatedValue: 110000,
            projectedDrop: 15000,
            cliffDate: new Date(Date.now() + 30 * 86_400_000),
            cliffReason: "Refresh",
            status: "SOLD",
            soldPrice: 120000,
            soldPlatform: "Swappa",
            soldFees: 3500,
            shippingCost: 2500,
            soldAt: soldAtDate,
            createdAt: new Date(),
            updatedAt: new Date(),
            deletedAt: null,
          },
        ]),
      }),
    });
    (db.update as any).mockReturnValue({ set: setSpy });

    const app = buildApp();
    const res = await request(app, "PATCH", "/api/portfolio/asset-1", {
      status: "SOLD",
      soldPrice: 120000,
      soldPlatform: "Swappa",
      soldFees: 3500,
      shippingCost: 2500,
      soldAt: soldAtDate.toISOString(),
    });

    expect(res.status).toBe(200);
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "SOLD",
        soldPrice: 120000,
        soldPlatform: "Swappa",
        soldFees: 3500,
        shippingCost: 2500,
      }),
    );
    expect(res.json.status).toBe("SOLD");
    expect(res.json.soldPrice).toBe(120000);

    // Now revert to HOLD and verify all 5 sale columns are cleared to null
    setSpy.mockClear();
    const revertRes = await request(app, "PATCH", "/api/portfolio/asset-1", {
      status: "HOLD",
    });
    expect(revertRes.status).toBe(200);
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "HOLD",
        soldPrice: null,
        soldPlatform: null,
        soldFees: null,
        shippingCost: null,
        soldAt: null,
      }),
    );
  });

  it("PATCH /api/portfolio/:id returns 400 when SOLD payload omits soldPrice or uses negative fees", async () => {
    const app = buildApp();

    const missingPrice = await request(app, "PATCH", "/api/portfolio/asset-1", {
      status: "SOLD",
    });
    expect(missingPrice.status).toBe(400);

    const negativeFees = await request(app, "PATCH", "/api/portfolio/asset-1", {
      status: "SOLD",
      soldPrice: 50000,
      soldFees: -100,
    });
    expect(negativeFees.status).toBe(400);
  });

  it("POST /api/portfolio/sync-pricing skips SOLD assets", async () => {
    (db.select as any).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          {
            id: "asset-sold",
            userId: "db_user_1",
            category: "TECH",
            make: "Apple",
            model: "iPhone 14 Pro",
            currentEstimatedValue: 60000,
            status: "SOLD",
          },
          {
            id: "asset-hold",
            userId: "db_user_1",
            category: "TECH",
            make: "Apple",
            model: "iPad Pro",
            currentEstimatedValue: 70000,
            status: "HOLD",
          },
        ]),
      }),
    });

    (db.update as any).mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([]),
      }),
    });

    const app = buildApp();
    const res = await request(app, "POST", "/api/portfolio/sync-pricing");

    expect(res.status).toBe(200);
    expect(res.json.syncedCount).toBe(1);
    expect(res.json.results.map((r: any) => r.assetId)).toEqual(["asset-hold"]);
  });
});
