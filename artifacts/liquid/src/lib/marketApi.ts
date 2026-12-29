// ─── Liquid Frontend Market Intelligence Client ──────────────────────────────
//
// Consumes backend /api/market/* endpoints with explicit provenance metadata
// (`dataSource`, `freshness`, `isEstimated`, `updatedAt`) and graceful
// offline/demo degradation that always badges estimated fallbacks honestly.

import { customFetch } from "@workspace/api-client-react";
import { isDemoMode } from "@/lib/demoData";

export const ASSET_CATEGORY_KEYS = [
  "TECH",
  "AUDIO",
  "CAMERA",
  "GAMING",
  "WATCH",
  "FASHION",
  "SNEAKER",
  "OTHER",
] as const;

export type AssetCategoryKey = (typeof ASSET_CATEGORY_KEYS)[number];

export type DataFreshness = "live" | "cached" | "estimated";

export interface ProvenanceMeta {
  dataSource: string;
  freshness: DataFreshness;
  isEstimated: boolean;
  updatedAt: string;
}

export interface MatchedCatalystEvent extends ProvenanceMeta {
  id: string;
  title: string;
  category: AssetCategoryKey;
  daysAway: number;
  impactPercent: number;
  severity: "critical" | "high" | "medium" | "low";
  affects: string;
  affectedAssetIds: string[];
  affectedModels: string[];
}

export interface CatalystsResponse extends ProvenanceMeta {
  catalysts: MatchedCatalystEvent[];
}

export interface CategoryDemandMetric extends ProvenanceMeta {
  category: AssetCategoryKey;
  score: number;
  level: "High" | "Moderate" | "Low";
  trend: string;
  liquidityNote: string;
  compSampleCount: number | null;
}

export interface CatalogItem {
  id: string;
  make: string;
  model: string;
  category: AssetCategoryKey;
  msrpCents: number;
  baselineResaleCents: number;
  defaultDropRate: number;
  typicalCliffDays: number;
  catalystNote: string;
}

export interface CatalogMatchResult extends ProvenanceMeta {
  matched: boolean;
  matchType: "exact" | "fuzzy" | "none";
  item: CatalogItem | null;
}

export interface ConnectedFeedStatus extends ProvenanceMeta {
  activeFeedCount: number;
  totalAdapterCount: number;
}

const CATEGORY_ALIASES: Record<string, AssetCategoryKey> = {
  TECH: "TECH",
  HARDWARE: "TECH",
  ELECTRONICS: "TECH",
  AUDIO: "AUDIO",
  HIFI: "AUDIO",
  CAMERA: "CAMERA",
  OPTICS: "CAMERA",
  GAMING: "GAMING",
  GPU: "GAMING",
  WATCH: "WATCH",
  HOROLOGY: "WATCH",
  FASHION: "FASHION",
  APPAREL: "FASHION",
  SNEAKER: "SNEAKER",
  SNEAKERS: "SNEAKER",
  OTHER: "OTHER",
};

export function normalizeCategoryKey(category: string | undefined | null): AssetCategoryKey {
  if (!category) return "OTHER";
  return CATEGORY_ALIASES[category.trim().toUpperCase()] ?? "OTHER";
}

export function formatSourceName(dataSource: string): string {
  const labels: Record<string, string> = {
    "liquid-verified-catalog": "Verified Catalog",
    "liquid-release-calendar": "Release Calendar",
    "local-release-calendar": "Local Schedule",
    "category-liquidity-baseline": "Category Baseline",
    "heuristic-estimate": "Estimated Model",
    "market-adapter-registry": "Adapter Registry",
    "configured-market-adapters": "Connected Feeds",
  };
  return labels[dataSource] ?? dataSource;
}

export function formatUpdatedTime(updatedAt: string): string {
  const ts = Date.parse(updatedAt);
  if (Number.isNaN(ts)) return "just now";
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return "just now";
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  return `${diffHr}h ago`;
}

// ─── Local fallback catalog & catalyst matchers (used only in demo/outage) ────

const FALLBACK_DEMAND_BASELINES: Record<AssetCategoryKey, { baseScore: number; liquidityNote: string }> = {
  TECH: { baseScore: 8, liquidityNote: "High turnover across smartphones, laptops, and tablets" },
  AUDIO: { baseScore: 6, liquidityNote: "Steady demand for flagship ANC headphones and studio gear" },
  CAMERA: { baseScore: 7, liquidityNote: "Consistent enthusiast demand for mirrorless bodies and lenses" },
  GAMING: { baseScore: 8, liquidityNote: "Active secondary liquidity for current-gen GPUs and consoles" },
  WATCH: { baseScore: 7, liquidityNote: "Reference-driven collector liquidity with narrower spreads" },
  FASHION: { baseScore: 5, liquidityNote: "Selective buyer pool; condition and provenance drive velocity" },
  SNEAKER: { baseScore: 7, liquidityNote: "Size-sensitive turnover led by deadstock and retro releases" },
  OTHER: { baseScore: 5, liquidityNote: "Category-estimated liquidity; verify comps before listing" },
};

export function buildEstimatedCategoryDemand(
  rawCategory: string,
  daysAway?: number,
): CategoryDemandMetric {
  const category = normalizeCategoryKey(rawCategory);
  const baseline = FALLBACK_DEMAND_BASELINES[category];
  let score = baseline.baseScore;
  if (typeof daysAway === "number" && Number.isFinite(daysAway)) {
    if (daysAway <= 7) score += 2;
    else if (daysAway <= 14) score += 1;
    else if (daysAway >= 60) score -= 1;
  }
  score = Math.min(10, Math.max(1, score));

  const level: "High" | "Moderate" | "Low" =
    score >= 8 ? "High" : score >= 5 ? "Moderate" : "Low";
  const trend =
    typeof daysAway === "number" && daysAway <= 14
      ? "Rising urgency — approaching release cliff compresses resale spreads"
      : typeof daysAway === "number" && daysAway >= 60
        ? "Stable — no imminent catalyst pressure"
        : "Steady secondary resale activity";

  return {
    category,
    score,
    level,
    trend,
    liquidityNote: baseline.liquidityNote,
    compSampleCount: null,
    dataSource: "category-liquidity-baseline",
    freshness: "estimated",
    isEstimated: true,
    updatedAt: new Date().toISOString(),
  };
}

export async function fetchCategoryDemand(
  category: string,
  daysAway?: number,
): Promise<CategoryDemandMetric> {
  const normalized = normalizeCategoryKey(category);
  if (isDemoMode()) {
    return buildEstimatedCategoryDemand(normalized, daysAway);
  }
  try {
    const qs = typeof daysAway === "number" && Number.isFinite(daysAway) ? `?daysAway=${Math.round(daysAway)}` : "";
    return await customFetch<CategoryDemandMetric>(`/api/market/demand/${normalized}${qs}`, {
      method: "GET",
    });
  } catch {
    return buildEstimatedCategoryDemand(normalized, daysAway);
  }
}

const LOCAL_CATALYST_RULES: Array<{
  id: string;
  title: string;
  category: AssetCategoryKey;
  daysAway: number;
  impactPercent: number;
  severity: "critical" | "high" | "medium" | "low";
  matchKeywords: string[];
}> = [
  { id: "cat-iphone-keynote", title: "Next-Gen Apple iPhone Keynote", category: "TECH", daysAway: 14, impactPercent: -18, severity: "critical", matchKeywords: ["iphone"] },
  { id: "cat-macbook-silicon", title: "Apple Silicon MacBook Pro Refresh", category: "TECH", daysAway: 21, impactPercent: -15, severity: "high", matchKeywords: ["macbook"] },
  { id: "cat-ipad-refresh", title: "Apple iPad Pro Hardware Refresh", category: "TECH", daysAway: 95, impactPercent: -12, severity: "medium", matchKeywords: ["ipad"] },
  { id: "cat-sony-alpha", title: "Sony Alpha Full-Frame Announcement", category: "CAMERA", daysAway: 38, impactPercent: -15, severity: "high", matchKeywords: ["a7", "fx3", "alpha"] },
  { id: "cat-sony-wh1000x", title: "Sony WH-1000X Generation Launch", category: "AUDIO", daysAway: 45, impactPercent: -14, severity: "medium", matchKeywords: ["wh-1000", "xm4", "xm5"] },
  { id: "cat-nvidia-rtx", title: "NVIDIA GeForce RTX Next-Gen Launch", category: "GAMING", daysAway: 55, impactPercent: -18, severity: "high", matchKeywords: ["rtx", "geforce", "4080", "4090"] },
  { id: "cat-lg-oled-displays", title: "4K & OLED Monitor Seasonal Repricing", category: "TECH", daysAway: 18, impactPercent: -14, severity: "high", matchKeywords: ["monitor", "27uk850", "oled"] },
  { id: "cat-watches-wonders", title: "Watches & Wonders Catalog Update", category: "WATCH", daysAway: 110, impactPercent: -6, severity: "low", matchKeywords: ["rolex", "submariner", "daytona", "omega"] },
  { id: "cat-nintendo-console", title: "Nintendo Next-Gen Console Launch", category: "GAMING", daysAway: 28, impactPercent: -20, severity: "critical", matchKeywords: ["switch"] },
  { id: "cat-jordan-retro", title: "Jordan Brand Seasonal Retro Restock", category: "SNEAKER", daysAway: 40, impactPercent: -12, severity: "medium", matchKeywords: ["jordan", "dunk", "nike"] },
];

export function matchLocalPortfolioCatalysts(
  portfolio: Array<{ id: string; model: string; category: string }>,
): CatalystsResponse {
  const updatedAt = new Date().toISOString();
  const dataSource = "local-release-calendar";
  const matched: MatchedCatalystEvent[] = [];

  for (const rule of LOCAL_CATALYST_RULES) {
    const hits = portfolio.filter((asset) => {
      const text = asset.model.toLowerCase();
      return rule.matchKeywords.some((kw) => text.includes(kw));
    });
    if (hits.length > 0) {
      matched.push({
        id: rule.id,
        title: rule.title,
        category: rule.category,
        daysAway: rule.daysAway,
        impactPercent: rule.impactPercent,
        severity: rule.severity,
        affects: hits.map((h) => h.model).join(", "),
        affectedAssetIds: hits.map((h) => h.id),
        affectedModels: hits.map((h) => h.model),
        dataSource,
        freshness: "estimated",
        isEstimated: true,
        updatedAt,
      });
    }
  }

  matched.sort((a, b) => a.daysAway - b.daysAway);
  return {
    catalysts: matched,
    dataSource,
    freshness: "estimated",
    isEstimated: true,
    updatedAt,
  };
}

export async function fetchMarketCatalysts(
  portfolio: Array<{ id: string; model: string; category: string }>,
): Promise<CatalystsResponse> {
  if (isDemoMode()) {
    return matchLocalPortfolioCatalysts(portfolio);
  }
  try {
    return await customFetch<CatalystsResponse>("/api/market/catalysts", { method: "GET" });
  } catch {
    return matchLocalPortfolioCatalysts(portfolio);
  }
}

const LOCAL_VERIFIED_CATALOG: readonly CatalogItem[] = [
  { id: "apple-iphone-16-pro", make: "Apple", model: "iPhone 16 Pro", category: "TECH", msrpCents: 99900, baselineResaleCents: 82000, defaultDropRate: 0.16, typicalCliffDays: 45, catalystNote: "Annual September iPhone keynote cycle" },
  { id: "apple-iphone-15-pro-max", make: "Apple", model: "iPhone 15 Pro Max", category: "TECH", msrpCents: 119900, baselineResaleCents: 89000, defaultDropRate: 0.16, typicalCliffDays: 14, catalystNote: "Next-gen iPhone launch accelerates prior-gen trade-ins" },
  { id: "apple-iphone-14-pro", make: "Apple", model: "iPhone 14 Pro", category: "TECH", msrpCents: 109900, baselineResaleCents: 54000, defaultDropRate: 0.18, typicalCliffDays: 12, catalystNote: "Secondary supply surge around iPhone keynote" },
  { id: "apple-macbook-pro-m3", make: "Apple", model: "MacBook Pro M3", category: "TECH", msrpCents: 199900, baselineResaleCents: 145000, defaultDropRate: 0.15, typicalCliffDays: 35, catalystNote: "Apple Silicon M-series refresh cycle" },
  { id: "apple-ipad-pro-m4", make: "Apple", model: "iPad Pro M4", category: "TECH", msrpCents: 99900, baselineResaleCents: 78000, defaultDropRate: 0.14, typicalCliffDays: 90, catalystNote: "Next-gen iPad Pro refresh cycle" },
  { id: "apple-airpods-max", make: "Apple", model: "AirPods Max", category: "AUDIO", msrpCents: 54900, baselineResaleCents: 38000, defaultDropRate: 0.12, typicalCliffDays: 60, catalystNote: "Audio hardware refresh cycle" },
  { id: "sony-wh-1000xm5", make: "Sony", model: "WH-1000XM5", category: "AUDIO", msrpCents: 39900, baselineResaleCents: 24500, defaultDropRate: 0.14, typicalCliffDays: 45, catalystNote: "Sony WH-1000X generation refresh" },
  { id: "sony-a7iv-body", make: "Sony", model: "A7IV Body", category: "CAMERA", msrpCents: 249900, baselineResaleCents: 185000, defaultDropRate: 0.11, typicalCliffDays: 38, catalystNote: "Sony Alpha full-frame successor announcement" },
  { id: "sony-ps5-pro", make: "Sony", model: "PlayStation 5 Pro", category: "GAMING", msrpCents: 69900, baselineResaleCents: 61000, defaultDropRate: 0.15, typicalCliffDays: 75, catalystNote: "Holiday bundle discounting cycle" },
  { id: "sony-fx3", make: "Sony", model: "FX3 Cinema Line", category: "CAMERA", msrpCents: 389900, baselineResaleCents: 315000, defaultDropRate: 0.1, typicalCliffDays: 90, catalystNote: "Cinema Line refresh cycle" },
  { id: "canon-eos-r5-mark-ii", make: "Canon", model: "EOS R5 Mark II", category: "CAMERA", msrpCents: 429900, baselineResaleCents: 365000, defaultDropRate: 0.1, typicalCliffDays: 120, catalystNote: "Canon RF flagship refresh window" },
  { id: "leica-m11", make: "Leica", model: "M11 Rangefinder", category: "CAMERA", msrpCents: 899500, baselineResaleCents: 740000, defaultDropRate: 0.08, typicalCliffDays: 150, catalystNote: "Leica M-series limited edition releases" },
  { id: "nvidia-rtx-4090", make: "NVIDIA", model: "GeForce RTX 4090", category: "GAMING", msrpCents: 159900, baselineResaleCents: 148000, defaultDropRate: 0.2, typicalCliffDays: 30, catalystNote: "RTX 5000 series flagship release" },
  { id: "nvidia-rtx-4080-super", make: "NVIDIA", model: "GeForce RTX 4080 Super", category: "GAMING", msrpCents: 99900, baselineResaleCents: 72000, defaultDropRate: 0.18, typicalCliffDays: 55, catalystNote: "RTX 5000 series announcement" },
  { id: "nintendo-switch-oled", make: "Nintendo", model: "Switch OLED", category: "GAMING", msrpCents: 34900, baselineResaleCents: 22500, defaultDropRate: 0.22, typicalCliffDays: 28, catalystNote: "Next-generation Nintendo console release" },
  { id: "rolex-submariner-date", make: "Rolex", model: "Submariner Date", category: "WATCH", msrpCents: 1025000, baselineResaleCents: 1280000, defaultDropRate: 0.06, typicalCliffDays: 120, catalystNote: "Watches & Wonders catalog adjustments" },
  { id: "rolex-daytona", make: "Rolex", model: "Daytona Chronograph", category: "WATCH", msrpCents: 1510000, baselineResaleCents: 2650000, defaultDropRate: 0.06, typicalCliffDays: 120, catalystNote: "Watches & Wonders reference updates" },
  { id: "nike-air-jordan-1-high-og", make: "Nike", model: "Air Jordan 1 High OG", category: "SNEAKER", msrpCents: 18000, baselineResaleCents: 24500, defaultDropRate: 0.15, typicalCliffDays: 40, catalystNote: "Seasonal colorway retro restock cycle" },
  { id: "samsung-galaxy-s24-ultra", make: "Samsung", model: "Galaxy S24 Ultra", category: "TECH", msrpCents: 129900, baselineResaleCents: 79000, defaultDropRate: 0.18, typicalCliffDays: 25, catalystNote: "Galaxy Unpacked flagship launch" },
];

function norm(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function matchLocalCatalogAsset(make: string, model: string): CatalogMatchResult {
  const updatedAt = new Date().toISOString();
  const mNorm = norm(make);
  const modNorm = norm(model);
  if (!modNorm) {
    return {
      matched: false,
      matchType: "none",
      item: null,
      dataSource: "liquid-verified-catalog",
      freshness: "estimated",
      isEstimated: true,
      updatedAt,
    };
  }
  for (const item of LOCAL_VERIFIED_CATALOG) {
    const itemMake = norm(item.make);
    const itemModel = norm(item.model);
    if ((!mNorm || itemMake === mNorm) && (itemModel === modNorm || norm(`${item.make} ${item.model}`) === modNorm)) {
      return {
        matched: true,
        matchType: "exact",
        item,
        dataSource: "liquid-verified-catalog",
        freshness: "cached",
        isEstimated: false,
        updatedAt,
      };
    }
  }
  return {
    matched: false,
    matchType: "none",
    item: null,
    dataSource: "liquid-verified-catalog",
    freshness: "estimated",
    isEstimated: true,
    updatedAt,
  };
}

export async function fetchCatalogMatch(
  make: string,
  model: string,
  category: AssetCategoryKey,
): Promise<CatalogMatchResult> {
  if (isDemoMode()) {
    return matchLocalCatalogAsset(make, model);
  }
  try {
    const params = new URLSearchParams({ make, model, category });
    return await customFetch<CatalogMatchResult>(`/api/market/catalog/match?${params.toString()}`, {
      method: "GET",
    });
  } catch {
    return matchLocalCatalogAsset(make, model);
  }
}

export async function fetchConnectedFeeds(): Promise<ConnectedFeedStatus> {
  const fallback: ConnectedFeedStatus = {
    activeFeedCount: 0,
    totalAdapterCount: 4,
    dataSource: "market-adapter-registry",
    freshness: "estimated",
    isEstimated: true,
    updatedAt: new Date().toISOString(),
  };
  if (isDemoMode()) return fallback;
  try {
    return await customFetch<ConnectedFeedStatus>("/api/market/feeds", { method: "GET" });
  } catch {
    return fallback;
  }
}
