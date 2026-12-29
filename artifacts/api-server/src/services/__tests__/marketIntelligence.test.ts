import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  ASSET_CATEGORY_KEYS,
  clearMarketIntelligenceCache,
  fetchMarketIntelligenceComps,
  getAllCategoryDemand,
  getCategoryDemand,
  getConnectedFeedSummary,
  matchCatalogAsset,
  matchUserCatalysts,
  normalizeCategoryKey,
  resetMarketProviderAdapters,
  setMarketProviderAdapters,
  type MarketProviderAdapter,
} from "../marketIntelligence.js";

describe("Market Intelligence Service", () => {
  beforeEach(() => {
    clearMarketIntelligenceCache();
    resetMarketProviderAdapters();
  });

  afterEach(() => {
    clearMarketIntelligenceCache();
    resetMarketProviderAdapters();
  });

  it("falls back to explicitly tagged estimated comps when no external adapters are configured", async () => {
    const result = await fetchMarketIntelligenceComps("iPhone 15 Pro", "TECH", 85000);
    expect(result.comps.length).toBeGreaterThan(0);
    expect(result.freshness).toBe("estimated");
    expect(result.isEstimated).toBe(true);
    expect(result.dataSource).toBe("heuristic-estimate");
    expect(Date.parse(result.updatedAt)).not.toBeNaN();
  });

  it("uses live adapter results, caches them with TTL, and degrades to cached on subsequent outage", async () => {
    const fetchComps = vi.fn().mockResolvedValue([
      {
        source: "eBay" as const,
        soldPriceCents: 91000,
        condition: "Excellent",
        soldAt: new Date().toISOString(),
      },
    ]);

    const mockAdapter: MarketProviderAdapter = {
      name: "eBay",
      supportedCategories: ["TECH"],
      timeoutMs: 2000,
      maxRequestsPerMinute: 10,
      isConfigured: () => true,
      fetchComps,
    };
    setMarketProviderAdapters([mockAdapter]);

    // 1. Live fetch
    const live = await fetchMarketIntelligenceComps("MacBook Pro M3", "TECH", 140000);
    expect(live.freshness).toBe("live");
    expect(live.isEstimated).toBe(false);
    expect(live.dataSource).toBe("eBay");
    expect(live.comps[0].soldPriceCents).toBe(91000);
    expect(fetchComps).toHaveBeenCalledTimes(1);

    // 2. Cached hit (does not call adapter again)
    const cached = await fetchMarketIntelligenceComps("MacBook Pro M3", "TECH", 140000);
    expect(cached.freshness).toBe("cached");
    expect(cached.isEstimated).toBe(false);
    expect(cached.dataSource).toBe("eBay");
    expect(fetchComps).toHaveBeenCalledTimes(1);

    // 3. Stale cache fallback when live fetch fails with bypassCache
    fetchComps.mockRejectedValueOnce(new Error("Upstream 503"));
    const staleFallback = await fetchMarketIntelligenceComps("MacBook Pro M3", "TECH", 140000, {
      bypassCache: true,
    });
    expect(staleFallback.freshness).toBe("cached");
    expect(staleFallback.isEstimated).toBe(false);
    expect(staleFallback.comps[0].soldPriceCents).toBe(91000);
  });

  it("enforces request timeouts and rate-limit budgets on provider adapters", async () => {
    const slowAdapter: MarketProviderAdapter = {
      name: "Swappa",
      supportedCategories: ["TECH"],
      timeoutMs: 25,
      maxRequestsPerMinute: 1,
      isConfigured: () => true,
      fetchComps: (_query, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("Aborted by timeout")));
        }),
    };
    setMarketProviderAdapters([slowAdapter]);

    // First call times out and degrades to estimated
    const timedOut = await fetchMarketIntelligenceComps("Pixel 9 Pro", "TECH", 65000);
    expect(timedOut.freshness).toBe("estimated");
    expect(timedOut.isEstimated).toBe(true);

    // Second call within 1 minute hits rate-limit budget and degrades immediately
    const rateLimited = await fetchMarketIntelligenceComps("Pixel 9 Pro XL", "TECH", 75000);
    expect(rateLimited.freshness).toBe("estimated");
    expect(rateLimited.isEstimated).toBe(true);
  });

  it("matches only hardware release catalysts relevant to the user's owned assets", () => {
    const empty = matchUserCatalysts([]);
    expect(empty.catalysts).toEqual([]);
    expect(empty.dataSource).toBeTruthy();
    expect(Date.parse(empty.updatedAt)).not.toBeNaN();

    const matched = matchUserCatalysts([
      { id: "a1", make: "Sony", model: "WH-1000XM5", category: "AUDIO" },
      { id: "a2", make: "Custom", model: "Vintage Desk Lamp", category: "OTHER" },
    ]);

    expect(matched.catalysts).toHaveLength(1);
    expect(matched.catalysts[0].title).toContain("Sony WH-1000X");
    expect(matched.catalysts[0].affectedAssetIds).toEqual(["a1"]);
    expect(matched.catalysts[0].affects).toBe("WH-1000XM5");
  });

  it("returns provenance-tagged demand metrics for all 8 canonical AssetCategoryKey values", () => {
    const all = getAllCategoryDemand();
    for (const key of ASSET_CATEGORY_KEYS) {
      expect(all.categories[key]).toBeDefined();
      expect(all.categories[key].category).toBe(key);
      expect(all.categories[key].score).toBeGreaterThanOrEqual(1);
      expect(all.categories[key].score).toBeLessThanOrEqual(10);
      expect(all.categories[key].dataSource).toBeTruthy();
      expect(all.categories[key].isEstimated).toBe(true);
      expect(Date.parse(all.categories[key].updatedAt)).not.toBeNaN();
    }

    expect(normalizeCategoryKey("Hardware")).toBe("TECH");
    expect(normalizeCategoryKey("Optics")).toBe("CAMERA");
    expect(getCategoryDemand("CAMERA", 5).level).toBe("High");
  });

  it("matches verified catalog assets and rejects arbitrary free text", () => {
    const exact = matchCatalogAsset({ make: "Apple", model: "iPhone 15 Pro Max", category: "TECH" });
    expect(exact.matched).toBe(true);
    expect(exact.matchType).toBe("exact");
    expect(exact.item?.baselineResaleCents).toBeGreaterThan(0);
    expect(exact.dataSource).toBe("liquid-verified-catalog");

    const custom = matchCatalogAsset({ make: "Acme", model: "Custom Quantum Toaster 9000", category: "OTHER" });
    expect(custom.matched).toBe(false);
    expect(custom.matchType).toBe("none");
    expect(custom.item).toBeNull();
    expect(custom.isEstimated).toBe(true);
  });

  it("reports verified connected feed counts accurately", () => {
    const defaultSummary = getConnectedFeedSummary();
    expect(defaultSummary.activeFeedCount).toBe(0);
    expect(defaultSummary.totalAdapterCount).toBe(4);
    expect(defaultSummary.isEstimated).toBe(true);
  });
});
