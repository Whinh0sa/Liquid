import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import marketRouter from "../market.js";
import { db } from "../../lib/db.js";
import { ASSET_CATEGORY_KEYS } from "../../services/marketIntelligence.js";

vi.mock("../../middlewares/clerkAuth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.auth = { clerkUserId: "clerk_user_123", dbUserId: "db_user_123" };
    next();
  },
}));

vi.mock("../../lib/db.js", () => ({
  db: {
    select: vi.fn(),
  },
}));

vi.mock("@workspace/db/schema", () => ({
  assets: {
    id: "assets_id",
    make: "assets_make",
    model: "assets_model",
    category: "assets_category",
    userId: "assets_user_id",
    deletedAt: "assets_deleted_at",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((a: unknown, b: unknown) => ({ eq: [a, b] })),
  and: vi.fn((...args: unknown[]) => ({ and: args })),
  isNull: vi.fn((a: unknown) => ({ isNull: a })),
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: any, next: any) => {
    req.log = { info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use("/api/market", marketRouter);
  return app;
}

async function get(app: express.Express, path: string): Promise<{ status: number; json: any }> {
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    const json = await res.json().catch(() => null);
    return { status: res.status, json };
  } finally {
    server.close();
  }
}

describe("Market Intelligence routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("GET /api/market/catalysts returns only catalysts matching user's owned assets", async () => {
    const whereSpy = vi.fn().mockResolvedValue([
      { id: "asset-1", make: "Apple", model: "iPhone 15 Pro Max", category: "TECH" },
      { id: "asset-2", make: "Custom", model: "Handmade Chair", category: "OTHER" },
    ]);
    const fromSpy = vi.fn().mockReturnValue({ where: whereSpy });
    vi.mocked(db.select).mockReturnValue({ from: fromSpy } as any);

    const app = buildApp();
    const res = await get(app, "/api/market/catalysts");

    expect(res.status).toBe(200);
    expect(res.json.catalysts).toHaveLength(1);
    expect(res.json.catalysts[0].affects).toBe("iPhone 15 Pro Max");
    expect(res.json.dataSource).toBeTruthy();
    expect(res.json.updatedAt).toBeTruthy();
  });

  it("GET /api/market/catalysts returns empty list when user owns no matching assets", async () => {
    const whereSpy = vi.fn().mockResolvedValue([
      { id: "asset-9", make: "Unrelated", model: "Wooden Desk", category: "OTHER" },
    ]);
    const fromSpy = vi.fn().mockReturnValue({ where: whereSpy });
    vi.mocked(db.select).mockReturnValue({ from: fromSpy } as any);

    const app = buildApp();
    const res = await get(app, "/api/market/catalysts");

    expect(res.status).toBe(200);
    expect(res.json.catalysts).toEqual([]);
  });

  it("GET /api/market/demand/:category supports all 8 canonical AssetCategoryKeys and rejects invalid keys", async () => {
    const app = buildApp();

    for (const key of ASSET_CATEGORY_KEYS) {
      const res = await get(app, `/api/market/demand/${key}?daysAway=10`);
      expect(res.status).toBe(200);
      expect(res.json.category).toBe(key);
      expect(res.json.dataSource).toBeTruthy();
      expect(res.json.updatedAt).toBeTruthy();
    }

    const bad = await get(app, "/api/market/demand/INVALID_CAT");
    expect(bad.status).toBe(400);
  });

  it("GET /api/market/catalog/match distinguishes verified catalog items from custom text", async () => {
    const app = buildApp();

    const matched = await get(app, "/api/market/catalog/match?make=Apple&model=iPhone%2015%20Pro%20Max&category=TECH");
    expect(matched.status).toBe(200);
    expect(matched.json.matched).toBe(true);
    expect(matched.json.item.model).toBe("iPhone 15 Pro Max");
    expect(matched.json.dataSource).toBeTruthy();

    const unmatched = await get(app, "/api/market/catalog/match?make=Unknown&model=Bespoke%20Widget&category=OTHER");
    expect(unmatched.status).toBe(200);
    expect(unmatched.json.matched).toBe(false);
    expect(unmatched.json.item).toBeNull();
  });

  it("GET /api/market/feeds returns verified feed adapter counts and provenance", async () => {
    const app = buildApp();
    const res = await get(app, "/api/market/feeds");

    expect(res.status).toBe(200);
    expect(typeof res.json.activeFeedCount).toBe("number");
    expect(res.json.totalAdapterCount).toBe(4);
    expect(res.json.dataSource).toBeTruthy();
    expect(res.json.updatedAt).toBeTruthy();
  });
});
