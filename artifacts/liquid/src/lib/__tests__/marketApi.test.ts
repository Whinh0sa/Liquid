import { describe, it, expect } from "vitest";
import {
  ASSET_CATEGORY_KEYS,
  buildEstimatedCategoryDemand,
  matchLocalCatalogAsset,
  matchLocalPortfolioCatalysts,
  normalizeCategoryKey,
} from "../marketApi";

describe("marketApi frontend helpers", () => {
  it("normalizes legacy and canonical category keys to uppercase AssetCategoryKey", () => {
    expect(normalizeCategoryKey("Hardware")).toBe("TECH");
    expect(normalizeCategoryKey("Optics")).toBe("CAMERA");
    expect(normalizeCategoryKey("Audio")).toBe("AUDIO");
    expect(normalizeCategoryKey("SNEAKER")).toBe("SNEAKER");
    expect(normalizeCategoryKey("unknown-cat")).toBe("OTHER");
  });

  it("produces explicitly estimated category demand for all 8 canonical keys", () => {
    for (const key of ASSET_CATEGORY_KEYS) {
      const demand = buildEstimatedCategoryDemand(key, 10);
      expect(demand.category).toBe(key);
      expect(demand.isEstimated).toBe(true);
      expect(demand.freshness).toBe("estimated");
      expect(demand.dataSource).toBe("category-liquidity-baseline");
      expect(Date.parse(demand.updatedAt)).not.toBeNaN();
    }
  });

  it("matches local catalysts strictly against owned portfolio assets", () => {
    const empty = matchLocalPortfolioCatalysts([
      { id: "1", model: "Custom Walnut Desk", category: "OTHER" },
    ]);
    expect(empty.catalysts).toEqual([]);
    expect(empty.isEstimated).toBe(true);

    const matched = matchLocalPortfolioCatalysts([
      { id: "2", model: "iPhone 14 Pro", category: "TECH" },
      { id: "3", model: "Custom Walnut Desk", category: "OTHER" },
    ]);
    expect(matched.catalysts).toHaveLength(1);
    expect(matched.catalysts[0].affectedAssetIds).toEqual(["2"]);
    expect(matched.catalysts[0].affects).toBe("iPhone 14 Pro");
  });

  it("distinguishes verified catalog matches from custom free-text assets", () => {
    const known = matchLocalCatalogAsset("Apple", "iPhone 15 Pro Max");
    expect(known.matched).toBe(true);
    expect(known.item?.model).toBe("iPhone 15 Pro Max");

    const custom = matchLocalCatalogAsset("MyBrand", "Homemade Prototype X");
    expect(custom.matched).toBe(false);
    expect(custom.item).toBeNull();
    expect(custom.isEstimated).toBe(true);
  });
});
