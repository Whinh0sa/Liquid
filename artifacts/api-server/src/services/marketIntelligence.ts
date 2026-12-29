// ─── Liquid — Secondary Market Intelligence & Catalyst Service ───────────────
//
// Provides provenance-tagged secondary market intelligence across:
//   - Pluggable secondary-market provider adapters (eBay, Swappa, StockX, Chrono24)
//     with per-provider request timeouts, sliding-window rate-limit budgets, and
//     in-memory TTL response caching.
//   - Graceful degradation: live adapter -> cached snapshot -> explicitly badged
//     estimated heuristic.
//   - User-scoped hardware release catalyst matching.
//   - Canonical AssetCategoryKey liquidity & demand metrics.
//   - Verified hardware catalog lookup for AddItemModal.
//   - Connected feed status summary for the landing page.

import { logger } from "../lib/logger.js";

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

export type MarketProviderName = "eBay" | "Swappa" | "StockX" | "Chrono24";

export interface MarketComp {
  source: MarketProviderName;
  soldPriceCents: number;
  condition: string;
  soldAt: string;
}

export interface MarketCompsResult extends ProvenanceMeta {
  comps: MarketComp[];
}

export interface MarketProviderAdapter {
  readonly name: MarketProviderName;
  readonly supportedCategories: readonly AssetCategoryKey[];
  readonly timeoutMs: number;
  readonly maxRequestsPerMinute: number;
  isConfigured(): boolean;
  fetchComps(
    query: { model: string; category: AssetCategoryKey; baselineCents: number },
    signal: AbortSignal,
  ): Promise<MarketComp[]>;
}

// ─── Category Normalization ───────────────────────────────────────────────────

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
  const upper = category.trim().toUpperCase();
  return CATEGORY_ALIASES[upper] ?? "OTHER";
}

export function isValidCategoryKey(category: string): category is AssetCategoryKey {
  return (ASSET_CATEGORY_KEYS as readonly string[]).includes(category.trim().toUpperCase());
}

// ─── TTL Cache & Rate-Limit Budget ────────────────────────────────────────────

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  cachedAt: string;
}

const DEFAULT_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes
const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;
const RATE_WINDOW_MS = 60_000;

const compsCache = new Map<string, CacheEntry<{ comps: MarketComp[]; dataSource: string }>>();
const providerRequestTimestamps = new Map<MarketProviderName, number[]>();

export function clearMarketIntelligenceCache(): void {
  compsCache.clear();
  providerRequestTimestamps.clear();
}

function consumeRateLimitBudget(provider: MarketProviderName, maxPerMinute: number): boolean {
  const now = Date.now();
  const cutoff = now - RATE_WINDOW_MS;
  const existing = (providerRequestTimestamps.get(provider) ?? []).filter((ts) => ts > cutoff);
  if (existing.length >= maxPerMinute) {
    providerRequestTimestamps.set(provider, existing);
    return false;
  }
  existing.push(now);
  providerRequestTimestamps.set(provider, existing);
  return true;
}

async function fetchWithTimeout<T>(
  timeoutMs: number,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await run(controller.signal);
  } finally {
    clearTimeout(timer);
  }
}

// ─── Built-in Pluggable HTTP Provider Adapters ────────────────────────────────

function createHttpProviderAdapter(config: {
  name: MarketProviderName;
  envUrlKey: string;
  envTokenKey: string;
  supportedCategories: readonly AssetCategoryKey[];
  timeoutMs?: number;
  maxRequestsPerMinute?: number;
}): MarketProviderAdapter {
  return {
    name: config.name,
    supportedCategories: config.supportedCategories,
    timeoutMs: config.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
    maxRequestsPerMinute: config.maxRequestsPerMinute ?? 30,
    isConfigured(): boolean {
      return Boolean(process.env[config.envUrlKey]?.trim());
    },
    async fetchComps(query, signal): Promise<MarketComp[]> {
      const baseUrl = process.env[config.envUrlKey]?.trim();
      if (!baseUrl) return [];

      const token = process.env[config.envTokenKey]?.trim();
      const url = new URL(baseUrl);
      url.searchParams.set("q", query.model);
      url.searchParams.set("category", query.category);

      const headers: Record<string, string> = { Accept: "application/json" };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(url.toString(), { method: "GET", headers, signal });
      if (!response.ok) {
        throw new Error(`${config.name} adapter returned HTTP ${response.status}`);
      }

      const payload = (await response.json()) as {
        comps?: Array<{ soldPriceCents?: number; priceDollars?: number; condition?: string; soldAt?: string }>;
      };

      const rawComps = Array.isArray(payload?.comps) ? payload.comps : [];
      const nowIso = new Date().toISOString();

      return rawComps
        .map((c): MarketComp | null => {
          const cents =
            typeof c.soldPriceCents === "number" && Number.isFinite(c.soldPriceCents) && c.soldPriceCents > 0
              ? Math.round(c.soldPriceCents)
              : typeof c.priceDollars === "number" && Number.isFinite(c.priceDollars) && c.priceDollars > 0
                ? Math.round(c.priceDollars * 100)
                : null;
          if (!cents) return null;
          return {
            source: config.name,
            soldPriceCents: cents,
            condition: typeof c.condition === "string" && c.condition.trim() ? c.condition.trim() : "Pre-owned",
            soldAt: typeof c.soldAt === "string" && c.soldAt.trim() ? c.soldAt : nowIso,
          };
        })
        .filter((c): c is MarketComp => c !== null);
    },
  };
}

const DEFAULT_ADAPTERS: MarketProviderAdapter[] = [
  createHttpProviderAdapter({
    name: "eBay",
    envUrlKey: "EBAY_MARKET_API_URL",
    envTokenKey: "EBAY_MARKET_API_KEY",
    supportedCategories: ["TECH", "AUDIO", "CAMERA", "GAMING", "WATCH", "FASHION", "SNEAKER", "OTHER"],
  }),
  createHttpProviderAdapter({
    name: "Swappa",
    envUrlKey: "SWAPPA_MARKET_API_URL",
    envTokenKey: "SWAPPA_MARKET_API_KEY",
    supportedCategories: ["TECH", "AUDIO", "CAMERA", "GAMING"],
  }),
  createHttpProviderAdapter({
    name: "StockX",
    envUrlKey: "STOCKX_MARKET_API_URL",
    envTokenKey: "STOCKX_MARKET_API_KEY",
    supportedCategories: ["SNEAKER", "FASHION", "GAMING"],
  }),
  createHttpProviderAdapter({
    name: "Chrono24",
    envUrlKey: "CHRONO24_MARKET_API_URL",
    envTokenKey: "CHRONO24_MARKET_API_KEY",
    supportedCategories: ["WATCH"],
  }),
];

let registeredAdapters: MarketProviderAdapter[] = [...DEFAULT_ADAPTERS];

export function setMarketProviderAdapters(adapters: MarketProviderAdapter[]): void {
  registeredAdapters = [...adapters];
}

export function resetMarketProviderAdapters(): void {
  registeredAdapters = [...DEFAULT_ADAPTERS];
}

// ─── Heuristic Fallback Comps ─────────────────────────────────────────────────

export function buildEstimatedComps(
  category: AssetCategoryKey,
  baselineCents: number,
): MarketComp[] {
  const safeBaseline = Math.max(100, Math.round(baselineCents));
  const now = Date.now();

  if (category === "WATCH") {
    return [
      {
        source: "Chrono24",
        soldPriceCents: Math.round(safeBaseline * 1.01),
        condition: "Mint / Full Set (Estimated)",
        soldAt: new Date(now - 86_400_000 * 2).toISOString(),
      },
      {
        source: "eBay",
        soldPriceCents: Math.round(safeBaseline * 0.98),
        condition: "Pre-owned Authenticated (Estimated)",
        soldAt: new Date(now - 86_400_000 * 5).toISOString(),
      },
    ];
  }

  if (category === "SNEAKER") {
    return [
      {
        source: "StockX",
        soldPriceCents: Math.round(safeBaseline * 1.02),
        condition: "Deadstock (Estimated)",
        soldAt: new Date(now - 86_400_000 * 1).toISOString(),
      },
      {
        source: "eBay",
        soldPriceCents: Math.round(safeBaseline * 0.97),
        condition: "VNDS with Box (Estimated)",
        soldAt: new Date(now - 86_400_000 * 4).toISOString(),
      },
    ];
  }

  return [
    {
      source: "Swappa",
      soldPriceCents: Math.round(safeBaseline * 0.99),
      condition: "Good Condition (Estimated)",
      soldAt: new Date(now - 86_400_000 * 1).toISOString(),
    },
    {
      source: "eBay",
      soldPriceCents: Math.round(safeBaseline * 0.98),
      condition: "Used - Tested (Estimated)",
      soldAt: new Date(now - 86_400_000 * 3).toISOString(),
    },
  ];
}

// ─── Secondary Market Comps with Adapters + Cache + Provenance ────────────────

export async function fetchMarketIntelligenceComps(
  model: string,
  rawCategory: string,
  baselineCents: number,
  options?: { cacheTtlMs?: number; bypassCache?: boolean },
): Promise<MarketCompsResult> {
  const category = normalizeCategoryKey(rawCategory);
  const cacheKey = `${category}:${model.trim().toLowerCase()}`;
  const now = Date.now();
  const ttlMs = options?.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;

  const existingCache = compsCache.get(cacheKey);
  if (!options?.bypassCache && existingCache && existingCache.expiresAt > now) {
    return {
      comps: existingCache.value.comps,
      dataSource: existingCache.value.dataSource,
      freshness: "cached",
      isEstimated: false,
      updatedAt: existingCache.cachedAt,
    };
  }

  const eligibleAdapters = registeredAdapters.filter(
    (adapter) => adapter.isConfigured() && adapter.supportedCategories.includes(category),
  );

  const liveComps: MarketComp[] = [];
  const usedSources: string[] = [];

  for (const adapter of eligibleAdapters) {
    if (!consumeRateLimitBudget(adapter.name, adapter.maxRequestsPerMinute)) {
      logger.warn({ provider: adapter.name }, "Rate-limit budget exceeded for market provider");
      continue;
    }

    try {
      const adapterComps = await fetchWithTimeout(adapter.timeoutMs, (signal) =>
        adapter.fetchComps({ model, category, baselineCents }, signal),
      );
      if (adapterComps.length > 0) {
        liveComps.push(...adapterComps);
        usedSources.push(adapter.name);
      }
    } catch (err) {
      logger.warn({ err, provider: adapter.name, model }, "Market provider adapter call failed");
    }
  }

  const updatedAt = new Date().toISOString();

  if (liveComps.length > 0) {
    const dataSource = usedSources.join("+");
    compsCache.set(cacheKey, {
      value: { comps: liveComps, dataSource },
      expiresAt: now + ttlMs,
      cachedAt: updatedAt,
    });
    return {
      comps: liveComps,
      dataSource,
      freshness: "live",
      isEstimated: false,
      updatedAt,
    };
  }

  // Graceful degradation to stale cache if upstream failed
  if (existingCache) {
    return {
      comps: existingCache.value.comps,
      dataSource: existingCache.value.dataSource,
      freshness: "cached",
      isEstimated: false,
      updatedAt: existingCache.cachedAt,
    };
  }

  // Final fallback: explicitly tagged estimated heuristic
  return {
    comps: buildEstimatedComps(category, baselineCents),
    dataSource: "heuristic-estimate",
    freshness: "estimated",
    isEstimated: true,
    updatedAt,
  };
}

// ─── Verified Product Catalog ─────────────────────────────────────────────────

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
  aliases?: string[];
}

export const VERIFIED_CATALOG: readonly CatalogItem[] = [
  {
    id: "apple-iphone-16-pro",
    make: "Apple",
    model: "iPhone 16 Pro",
    category: "TECH",
    msrpCents: 99900,
    baselineResaleCents: 82000,
    defaultDropRate: 0.16,
    typicalCliffDays: 45,
    catalystNote: "Annual September iPhone keynote cycle",
  },
  {
    id: "apple-iphone-15-pro-max",
    make: "Apple",
    model: "iPhone 15 Pro Max",
    category: "TECH",
    msrpCents: 119900,
    baselineResaleCents: 89000,
    defaultDropRate: 0.16,
    typicalCliffDays: 14,
    catalystNote: "Next-gen iPhone launch accelerates prior-gen trade-ins",
  },
  {
    id: "apple-iphone-14-pro",
    make: "Apple",
    model: "iPhone 14 Pro",
    category: "TECH",
    msrpCents: 109900,
    baselineResaleCents: 54000,
    defaultDropRate: 0.18,
    typicalCliffDays: 12,
    catalystNote: "Secondary supply surge around iPhone keynote",
  },
  {
    id: "apple-macbook-pro-m3",
    make: "Apple",
    model: "MacBook Pro M3",
    category: "TECH",
    msrpCents: 199900,
    baselineResaleCents: 145000,
    defaultDropRate: 0.15,
    typicalCliffDays: 35,
    catalystNote: "Apple Silicon M-series refresh cycle",
    aliases: ["MacBook Pro 14 M3", "MacBook Pro 16 M3"],
  },
  {
    id: "apple-macbook-pro-14-m1-pro",
    make: "Apple",
    model: "MacBook Pro 14 M1 Pro",
    category: "TECH",
    msrpCents: 199900,
    baselineResaleCents: 92000,
    defaultDropRate: 0.16,
    typicalCliffDays: 21,
    catalystNote: "Next-gen MacBook Pro silicon refresh",
  },
  {
    id: "apple-ipad-pro-m4",
    make: "Apple",
    model: "iPad Pro M4",
    category: "TECH",
    msrpCents: 99900,
    baselineResaleCents: 78000,
    defaultDropRate: 0.14,
    typicalCliffDays: 90,
    catalystNote: "Next-gen iPad Pro refresh cycle",
  },
  {
    id: "apple-airpods-max",
    make: "Apple",
    model: "AirPods Max",
    category: "AUDIO",
    msrpCents: 54900,
    baselineResaleCents: 38000,
    defaultDropRate: 0.12,
    typicalCliffDays: 60,
    catalystNote: "Audio hardware refresh cycle",
  },
  {
    id: "sony-wh-1000xm5",
    make: "Sony",
    model: "WH-1000XM5",
    category: "AUDIO",
    msrpCents: 39900,
    baselineResaleCents: 24500,
    defaultDropRate: 0.14,
    typicalCliffDays: 45,
    catalystNote: "Sony WH-1000X generation refresh",
  },
  {
    id: "sony-wh-1000xm4",
    make: "Sony",
    model: "WH-1000XM4",
    category: "AUDIO",
    msrpCents: 34900,
    baselineResaleCents: 16500,
    defaultDropRate: 0.12,
    typicalCliffDays: 45,
    catalystNote: "Newer WH-1000X discounts compress prior-gen pricing",
  },
  {
    id: "sony-a7iv-body",
    make: "Sony",
    model: "A7IV Body",
    category: "CAMERA",
    msrpCents: 249900,
    baselineResaleCents: 185000,
    defaultDropRate: 0.11,
    typicalCliffDays: 38,
    catalystNote: "Sony Alpha full-frame successor announcement",
    aliases: ["A7 IV", "A7IV"],
  },
  {
    id: "sony-ps5-pro",
    make: "Sony",
    model: "PlayStation 5 Pro",
    category: "GAMING",
    msrpCents: 69900,
    baselineResaleCents: 61000,
    defaultDropRate: 0.15,
    typicalCliffDays: 75,
    catalystNote: "Holiday bundle discounting cycle",
  },
  {
    id: "sony-fx3",
    make: "Sony",
    model: "FX3 Cinema Line",
    category: "CAMERA",
    msrpCents: 389900,
    baselineResaleCents: 315000,
    defaultDropRate: 0.1,
    typicalCliffDays: 90,
    catalystNote: "Cinema Line refresh cycle",
  },
  {
    id: "canon-eos-r5-mark-ii",
    make: "Canon",
    model: "EOS R5 Mark II",
    category: "CAMERA",
    msrpCents: 429900,
    baselineResaleCents: 365000,
    defaultDropRate: 0.1,
    typicalCliffDays: 120,
    catalystNote: "Canon RF flagship refresh window",
  },
  {
    id: "leica-m11",
    make: "Leica",
    model: "M11 Rangefinder",
    category: "CAMERA",
    msrpCents: 899500,
    baselineResaleCents: 740000,
    defaultDropRate: 0.08,
    typicalCliffDays: 150,
    catalystNote: "Leica M-series limited edition releases",
  },
  {
    id: "nvidia-rtx-4090",
    make: "NVIDIA",
    model: "GeForce RTX 4090",
    category: "GAMING",
    msrpCents: 159900,
    baselineResaleCents: 148000,
    defaultDropRate: 0.2,
    typicalCliffDays: 30,
    catalystNote: "RTX 5000 series flagship release",
    aliases: ["RTX 4090"],
  },
  {
    id: "nvidia-rtx-4080-super",
    make: "NVIDIA",
    model: "GeForce RTX 4080 Super",
    category: "GAMING",
    msrpCents: 99900,
    baselineResaleCents: 72000,
    defaultDropRate: 0.18,
    typicalCliffDays: 55,
    catalystNote: "RTX 5000 series announcement",
    aliases: ["RTX 4080 Super"],
  },
  {
    id: "nintendo-switch-oled",
    make: "Nintendo",
    model: "Switch OLED",
    category: "GAMING",
    msrpCents: 34900,
    baselineResaleCents: 22500,
    defaultDropRate: 0.22,
    typicalCliffDays: 28,
    catalystNote: "Next-generation Nintendo console release",
  },
  {
    id: "rolex-submariner-date",
    make: "Rolex",
    model: "Submariner Date",
    category: "WATCH",
    msrpCents: 1025000,
    baselineResaleCents: 1280000,
    defaultDropRate: 0.06,
    typicalCliffDays: 120,
    catalystNote: "Watches & Wonders catalog adjustments",
  },
  {
    id: "rolex-daytona",
    make: "Rolex",
    model: "Daytona Chronograph",
    category: "WATCH",
    msrpCents: 1510000,
    baselineResaleCents: 2650000,
    defaultDropRate: 0.06,
    typicalCliffDays: 120,
    catalystNote: "Watches & Wonders reference updates",
  },
  {
    id: "nike-air-jordan-1-high-og",
    make: "Nike",
    model: "Air Jordan 1 High OG",
    category: "SNEAKER",
    msrpCents: 18000,
    baselineResaleCents: 24500,
    defaultDropRate: 0.15,
    typicalCliffDays: 40,
    catalystNote: "Seasonal colorway retro restock cycle",
  },
  {
    id: "samsung-galaxy-s24-ultra",
    make: "Samsung",
    model: "Galaxy S24 Ultra",
    category: "TECH",
    msrpCents: 129900,
    baselineResaleCents: 79000,
    defaultDropRate: 0.18,
    typicalCliffDays: 25,
    catalystNote: "Galaxy Unpacked flagship launch",
  },
  {
    id: "keychron-q1-pro",
    make: "Keychron",
    model: "Q1 Pro",
    category: "TECH",
    msrpCents: 19900,
    baselineResaleCents: 12000,
    defaultDropRate: 0.12,
    typicalCliffDays: 110,
    catalystNote: "Mechanical keyboard revision cycle",
  },
  {
    id: "lg-27uk850",
    make: "LG",
    model: "27UK850 4K Monitor",
    category: "TECH",
    msrpCents: 44900,
    baselineResaleCents: 21000,
    defaultDropRate: 0.16,
    typicalCliffDays: 18,
    catalystNote: "OLED & 4K display seasonal discounting",
    aliases: ["27UK850"],
  },
];

export interface CatalogMatchResult extends ProvenanceMeta {
  matched: boolean;
  matchType: "exact" | "fuzzy" | "none";
  item: CatalogItem | null;
}

function normalizeToken(str: string): string {
  return str.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

export function matchCatalogAsset(query: {
  make?: string;
  model?: string;
  category?: string;
}): CatalogMatchResult {
  const updatedAt = new Date().toISOString();
  const makeNorm = normalizeToken(query.make ?? "");
  const modelNorm = normalizeToken(query.model ?? "");

  if (!modelNorm) {
    return {
      matched: false,
      matchType: "none",
      item: null,
      dataSource: "liquid-verified-catalog",
      freshness: "cached",
      isEstimated: false,
      updatedAt,
    };
  }

  // 1. Exact match on make + model (or exact model / alias)
  for (const item of VERIFIED_CATALOG) {
    const itemMake = normalizeToken(item.make);
    const itemModel = normalizeToken(item.model);
    const itemFull = normalizeToken(`${item.make} ${item.model}`);
    const aliases = (item.aliases ?? []).map(normalizeToken);

    const makeMatches = !makeNorm || itemMake === makeNorm || itemFull.startsWith(makeNorm);
    const modelMatchesExact =
      itemModel === modelNorm ||
      itemFull === modelNorm ||
      aliases.includes(modelNorm);

    if (makeMatches && modelMatchesExact) {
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

  // 2. Fuzzy match: require make to match (if provided) and model tokens to overlap strongly
  const queryTokens = modelNorm.split(" ").filter((t) => t.length >= 2);
  if (queryTokens.length >= 2) {
    let bestMatch: { item: CatalogItem; score: number } | null = null;
    for (const item of VERIFIED_CATALOG) {
      const itemMake = normalizeToken(item.make);
      if (makeNorm && itemMake !== makeNorm) continue;

      const itemTokens = normalizeToken(item.model).split(" ").filter(Boolean);
      const overlap = queryTokens.filter((t) => itemTokens.includes(t)).length;
      const ratio = overlap / Math.max(queryTokens.length, itemTokens.length);
      if (ratio >= 0.75 && (!bestMatch || ratio > bestMatch.score)) {
        bestMatch = { item, score: ratio };
      }
    }

    if (bestMatch) {
      return {
        matched: true,
        matchType: "fuzzy",
        item: bestMatch.item,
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

// ─── Hardware Release Catalyst Schedule ───────────────────────────────────────

export interface CatalystScheduleEntry {
  id: string;
  title: string;
  category: AssetCategoryKey;
  daysAway: number;
  impactPercent: number;
  severity: "critical" | "high" | "medium" | "low";
  matchKeywords: string[];
  makeFilter?: string;
}

export const CATALYST_SCHEDULE: readonly CatalystScheduleEntry[] = [
  {
    id: "cat-iphone-keynote",
    title: "Next-Gen Apple iPhone Keynote",
    category: "TECH",
    daysAway: 14,
    impactPercent: -18,
    severity: "critical",
    makeFilter: "apple",
    matchKeywords: ["iphone"],
  },
  {
    id: "cat-macbook-silicon",
    title: "Apple Silicon MacBook Pro Refresh",
    category: "TECH",
    daysAway: 21,
    impactPercent: -15,
    severity: "high",
    makeFilter: "apple",
    matchKeywords: ["macbook"],
  },
  {
    id: "cat-ipad-refresh",
    title: "Apple iPad Pro Hardware Refresh",
    category: "TECH",
    daysAway: 95,
    impactPercent: -12,
    severity: "medium",
    makeFilter: "apple",
    matchKeywords: ["ipad"],
  },
  {
    id: "cat-sony-alpha",
    title: "Sony Alpha Full-Frame Announcement",
    category: "CAMERA",
    daysAway: 38,
    impactPercent: -15,
    severity: "high",
    makeFilter: "sony",
    matchKeywords: ["a7", "fx3", "alpha"],
  },
  {
    id: "cat-sony-wh1000x",
    title: "Sony WH-1000X Generation Launch",
    category: "AUDIO",
    daysAway: 45,
    impactPercent: -14,
    severity: "medium",
    makeFilter: "sony",
    matchKeywords: ["wh-1000", "xm4", "xm5"],
  },
  {
    id: "cat-nvidia-rtx",
    title: "NVIDIA GeForce RTX Next-Gen Launch",
    category: "GAMING",
    daysAway: 55,
    impactPercent: -18,
    severity: "high",
    matchKeywords: ["rtx", "geforce", "4080", "4090", "4070"],
  },
  {
    id: "cat-lg-oled-displays",
    title: "4K & OLED Monitor Seasonal Repricing",
    category: "TECH",
    daysAway: 18,
    impactPercent: -14,
    severity: "high",
    matchKeywords: ["monitor", "27uk850", "oled", "display"],
  },
  {
    id: "cat-samsung-unpacked",
    title: "Samsung Galaxy Unpacked Keynote",
    category: "TECH",
    daysAway: 25,
    impactPercent: -17,
    severity: "high",
    makeFilter: "samsung",
    matchKeywords: ["galaxy", "s24", "s23", "fold"],
  },
  {
    id: "cat-watches-wonders",
    title: "Watches & Wonders Catalog Update",
    category: "WATCH",
    daysAway: 110,
    impactPercent: -6,
    severity: "low",
    matchKeywords: ["rolex", "submariner", "daytona", "omega", "tudor"],
  },
  {
    id: "cat-nintendo-console",
    title: "Nintendo Next-Gen Console Launch",
    category: "GAMING",
    daysAway: 28,
    impactPercent: -20,
    severity: "critical",
    makeFilter: "nintendo",
    matchKeywords: ["switch"],
  },
  {
    id: "cat-jordan-retro",
    title: "Jordan Brand Seasonal Retro Restock",
    category: "SNEAKER",
    daysAway: 40,
    impactPercent: -12,
    severity: "medium",
    matchKeywords: ["jordan", "dunk", "nike"],
  },
];

export interface UserOwnedAssetSummary {
  id: string;
  make?: string | null;
  model: string;
  category: string;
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

export function matchUserCatalysts(userAssets: UserOwnedAssetSummary[]): CatalystsResponse {
  const updatedAt = new Date().toISOString();
  const dataSource = "liquid-release-calendar";
  const freshness: DataFreshness = "cached";
  const isEstimated = false;

  if (userAssets.length === 0) {
    return {
      catalysts: [],
      dataSource,
      freshness,
      isEstimated,
      updatedAt,
    };
  }

  const matched: MatchedCatalystEvent[] = [];

  for (const entry of CATALYST_SCHEDULE) {
    const matchingAssets = userAssets.filter((asset) => {
      const combined = `${asset.make ?? ""} ${asset.model}`.toLowerCase();
      if (entry.makeFilter && !combined.includes(entry.makeFilter)) {
        return false;
      }
      return entry.matchKeywords.some((kw) => combined.includes(kw));
    });

    if (matchingAssets.length > 0) {
      const affectedModels = matchingAssets.map((a) => a.model);
      matched.push({
        id: entry.id,
        title: entry.title,
        category: entry.category,
        daysAway: entry.daysAway,
        impactPercent: entry.impactPercent,
        severity: entry.severity,
        affects: affectedModels.join(", "),
        affectedAssetIds: matchingAssets.map((a) => a.id),
        affectedModels,
        dataSource,
        freshness,
        isEstimated,
        updatedAt,
      });
    }
  }

  matched.sort((a, b) => a.daysAway - b.daysAway);

  return {
    catalysts: matched,
    dataSource,
    freshness,
    isEstimated,
    updatedAt,
  };
}

// ─── Category Liquidity / Demand Metrics ──────────────────────────────────────

export interface CategoryDemandMetric extends ProvenanceMeta {
  category: AssetCategoryKey;
  score: number;
  level: "High" | "Moderate" | "Low";
  trend: string;
  liquidityNote: string;
  compSampleCount: number | null;
}

const CATEGORY_DEMAND_BASELINES: Record<
  AssetCategoryKey,
  { baseScore: number; liquidityNote: string }
> = {
  TECH: {
    baseScore: 8,
    liquidityNote: "High turnover across smartphones, laptops, and tablets",
  },
  AUDIO: {
    baseScore: 6,
    liquidityNote: "Steady demand for flagship ANC headphones and studio gear",
  },
  CAMERA: {
    baseScore: 7,
    liquidityNote: "Consistent enthusiast demand for mirrorless bodies and lenses",
  },
  GAMING: {
    baseScore: 8,
    liquidityNote: "Active secondary liquidity for current-gen GPUs and consoles",
  },
  WATCH: {
    baseScore: 7,
    liquidityNote: "Reference-driven collector liquidity with narrower spreads",
  },
  FASHION: {
    baseScore: 5,
    liquidityNote: "Selective buyer pool; condition and provenance drive velocity",
  },
  SNEAKER: {
    baseScore: 7,
    liquidityNote: "Size-sensitive turnover led by deadstock and retro releases",
  },
  OTHER: {
    baseScore: 5,
    liquidityNote: "Category-estimated liquidity; verify comps before listing",
  },
};

export function getCategoryDemand(
  rawCategory: string,
  daysAway?: number,
): CategoryDemandMetric {
  const category = normalizeCategoryKey(rawCategory);
  const baseline = CATEGORY_DEMAND_BASELINES[category];
  const now = Date.now();

  // Check if we have fresh cached/live comps in this category
  let cachedCompCount = 0;
  let latestCachedAt: string | null = null;
  const sources = new Set<string>();

  for (const [key, entry] of compsCache.entries()) {
    if (key.startsWith(`${category}:`) && entry.expiresAt > now) {
      cachedCompCount += entry.value.comps.length;
      sources.add(entry.value.dataSource);
      if (!latestCachedAt || entry.cachedAt > latestCachedAt) {
        latestCachedAt = entry.cachedAt;
      }
    }
  }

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

  if (cachedCompCount > 0 && latestCachedAt) {
    return {
      category,
      score,
      level,
      trend,
      liquidityNote: `${cachedCompCount} recent secondary comps indexed in ${category}`,
      compSampleCount: cachedCompCount,
      dataSource: Array.from(sources).join("+"),
      freshness: "cached",
      isEstimated: false,
      updatedAt: latestCachedAt,
    };
  }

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

export function getAllCategoryDemand(): {
  categories: Record<AssetCategoryKey, CategoryDemandMetric>;
} & ProvenanceMeta {
  const categories = {} as Record<AssetCategoryKey, CategoryDemandMetric>;
  let anyLiveOrCached = false;

  for (const key of ASSET_CATEGORY_KEYS) {
    const metric = getCategoryDemand(key);
    categories[key] = metric;
    if (!metric.isEstimated) anyLiveOrCached = true;
  }

  return {
    categories,
    dataSource: anyLiveOrCached ? "market-comps-cache" : "category-liquidity-baseline",
    freshness: anyLiveOrCached ? "cached" : "estimated",
    isEstimated: !anyLiveOrCached,
    updatedAt: new Date().toISOString(),
  };
}

// ─── Connected Feeds Status ───────────────────────────────────────────────────

export interface ConnectedFeedStatus extends ProvenanceMeta {
  activeFeedCount: number;
  totalAdapterCount: number;
  adapters: Array<{
    name: MarketProviderName;
    configured: boolean;
    categories: readonly AssetCategoryKey[];
  }>;
}

export function getConnectedFeedSummary(): ConnectedFeedStatus {
  const adapters = registeredAdapters.map((a) => ({
    name: a.name,
    configured: a.isConfigured(),
    categories: a.supportedCategories,
  }));
  const activeFeedCount = adapters.filter((a) => a.configured).length;

  return {
    activeFeedCount,
    totalAdapterCount: adapters.length,
    adapters,
    dataSource: activeFeedCount > 0 ? "configured-market-adapters" : "market-adapter-registry",
    freshness: activeFeedCount > 0 ? "live" : "estimated",
    isEstimated: activeFeedCount === 0,
    updatedAt: new Date().toISOString(),
  };
}
