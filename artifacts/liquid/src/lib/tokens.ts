// ─── Liquid Design System — Unified Design Tokens ─────────────────────────────
//
// Single source of truth for Liquid's high-craft fintech aesthetic.
// Eliminates raw hex strings across cards, drawers, layout, and modals.
// Includes full support for Light mode and Dark Obsidian Slate mode (#0B0D13).

export const BRAND = {
  primary: "#7C3AED",        // Electric Purple
  primaryHover: "#6D28D9",   // Deep Purple
  primaryLight: "#F5F3FF",   // Purple 50
  primaryBorder: "#DDD6FE",  // Purple 200
  primaryText: "#5B21B6",    // Purple 800
  primaryGlow: "rgba(124, 58, 237, 0.25)",
} as const;

export const CANVAS = {
  bg: "#F8F9FA",             // Alabaster Workspace
  surface: "#FFFFFF",        // Pure White Card
  subtle: "#F1F5F9",         // Slate 100
  border: "#E2E8F0",         // Slate 200
  borderSubtle: "rgba(226, 232, 240, 0.8)",
  textPrimary: "#0F172A",    // Slate 900 (>= 17.8:1 on white)
  textSecondary: "#475569",  // Slate 600 (>= 7.5:1 on white)
  textMuted: "#526071",      // WCAG AA Slate (>= 6.4:1 on white, >= 5.8:1 on subtle)
} as const;

export const DARK_CANVAS = {
  bg: "#0B0D13",             // Dark Obsidian Slate
  surface: "#131722",        // Obsidian Card Surface
  surfaceElevated: "#1A1F2E",// Elevated Surface (inputs, sub-panels)
  subtle: "#181C2A",         // Subtle Dark Container
  border: "#23283A",         // Dark Slate Divider
  borderSubtle: "rgba(35, 40, 58, 0.8)",
  textPrimary: "#F8FAFC",    // Crisp White/Silver Text (>= 17.1:1 on #131722)
  textSecondary: "#CBD5E1",  // Slate 300 Text (>= 12.0:1 on #131722, >= 11.0:1 on #1A1F2E)
  textMuted: "#94A3B8",      // Slate 400 Text (>= 6.9:1 on #131722, >= 6.4:1 on #1A1F2E)
} as const;

export const SEMANTIC = {
  // Peak liquidation window (Emerald — >= 5.0:1 on white & subtle)
  window: {
    base: "#047857",
    bg: "#ECFDF5",
    text: "#065F46",
    border: "#A7F3D0",
  },
  // Imminent cliff (Amber — >= 4.5:1 on white & subtle)
  urgent: {
    base: "#B45309",
    bg: "#FFFBEB",
    text: "#92400E",
    border: "#FDE68A",
  },
  // Cliff passed / high burn (Crimson — >= 5.9:1 on white & subtle)
  cliff: {
    base: "#B91C1C",
    bg: "#FEF2F2",
    text: "#991B1B",
    border: "#FECACA",
  },
  // Normal planned hold (Slate — >= 6.9:1 on white & subtle)
  planned: {
    base: "#475569",
    bg: "#F1F5F9",
    text: "#334155",
    border: "#E2E8F0",
  },
} as const;

export const DARK_SEMANTIC = {
  window: {
    base: "#34D399",
    bg: "rgba(16, 185, 129, 0.15)",
    text: "#34D399",
    border: "rgba(16, 185, 129, 0.35)",
  },
  urgent: {
    base: "#FBBF24",
    bg: "rgba(245, 158, 11, 0.15)",
    text: "#FBBF24",
    border: "rgba(245, 158, 11, 0.35)",
  },
  cliff: {
    base: "#F87171",
    bg: "rgba(239, 68, 68, 0.15)",
    text: "#FCA5A5",
    border: "rgba(239, 68, 68, 0.35)",
  },
  planned: {
    base: "#94A3B8",
    bg: "rgba(100, 116, 139, 0.18)",
    text: "#CBD5E1",
    border: "rgba(100, 116, 139, 0.38)",
  },
} as const;

export const DARK_BRAND = {
  primary: "#A78BFA",        // Electric Purple 400 (>= 6.0:1 on dark surfaces)
  primaryHover: "#C4B5FD",   // Purple 300
  primaryLight: "rgba(124, 58, 237, 0.18)",
  primaryBorder: "rgba(167, 139, 250, 0.35)",
  primaryText: "#C4B5FD",
  primaryGlow: "rgba(167, 139, 250, 0.25)",
} as const;

export function getThemeTokens(isDark: boolean) {
  return {
    brand: isDark ? DARK_BRAND : BRAND,
    canvas: isDark ? DARK_CANVAS : CANVAS,
    semantic: isDark ? DARK_SEMANTIC : SEMANTIC,
  } as const;
}
