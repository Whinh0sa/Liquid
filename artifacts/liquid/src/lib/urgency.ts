import type { UrgencyLevel } from "./sellWindow";
import { SEMANTIC, DARK_SEMANTIC } from "./tokens";

export interface UrgencyPillStyle {
  label: string;
  bg: string;
  text: string;
  border: string;
}

/**
 * Canonical 4-Tier Semantic Urgency System
 * Conforms to WCAG 2.2 AA (>= 4.5:1 text contrast, >= 3.0:1 graphical contrast)
 * across both light and dark themes.
 *
 * - WINDOW: Emerald (#047857 / #34D399) — Peak Liquidity / Optimal Window Open
 * - URGENT: Amber   (#B45309 / #FBBF24) — Imminent Cliff (<14 days)
 * - CLIFF:  Crimson (#B91C1C / #F87171) — Cliff passed / Holding Burn Active
 * - PLANNED: Slate  (#475569 / #94A3B8) — Normal depreciation / Safe holding
 */
export const URGENCY_PILL: Record<UrgencyLevel, UrgencyPillStyle> = {
  WINDOW:  { label: "Sell Now",      bg: SEMANTIC.window.bg,  text: SEMANTIC.window.text,  border: SEMANTIC.window.border },
  URGENT:  { label: "Urgent Cliff",  bg: SEMANTIC.urgent.bg,  text: SEMANTIC.urgent.text,  border: SEMANTIC.urgent.border },
  CLIFF:   { label: "Window Closed", bg: SEMANTIC.cliff.bg,   text: SEMANTIC.cliff.text,   border: SEMANTIC.cliff.border },
  PLANNED: { label: "Planned Hold",  bg: SEMANTIC.planned.bg, text: SEMANTIC.planned.text, border: SEMANTIC.planned.border },
};

export const DARK_URGENCY_PILL: Record<UrgencyLevel, UrgencyPillStyle> = {
  WINDOW:  { label: "Sell Now",      bg: DARK_SEMANTIC.window.bg,  text: DARK_SEMANTIC.window.text,  border: DARK_SEMANTIC.window.border },
  URGENT:  { label: "Urgent Cliff",  bg: DARK_SEMANTIC.urgent.bg,  text: DARK_SEMANTIC.urgent.text,  border: DARK_SEMANTIC.urgent.border },
  CLIFF:   { label: "Window Closed", bg: DARK_SEMANTIC.cliff.bg,   text: DARK_SEMANTIC.cliff.text,   border: DARK_SEMANTIC.cliff.border },
  PLANNED: { label: "Planned Hold",  bg: DARK_SEMANTIC.planned.bg, text: DARK_SEMANTIC.planned.text, border: DARK_SEMANTIC.planned.border },
};

export const URGENCY_HEAT: Record<UrgencyLevel, string> = {
  WINDOW:  SEMANTIC.window.base,  // #047857 Emerald (5.48:1 on white, 5.01:1 on subtle)
  URGENT:  SEMANTIC.urgent.base,  // #B45309 Amber (5.02:1 on white, 4.58:1 on subtle)
  CLIFF:   SEMANTIC.cliff.base,   // #B91C1C Crimson (6.47:1 on white, 5.91:1 on subtle)
  PLANNED: SEMANTIC.planned.base, // #475569 Slate (7.58:1 on white, 6.92:1 on subtle)
};

export const DARK_URGENCY_HEAT: Record<UrgencyLevel, string> = {
  WINDOW:  DARK_SEMANTIC.window.base,  // #34D399 Emerald (9.31:1 on #131722)
  URGENT:  DARK_SEMANTIC.urgent.base,  // #FBBF24 Amber (10.72:1 on #131722)
  CLIFF:   DARK_SEMANTIC.cliff.base,   // #F87171 Crimson (6.47:1 on #131722)
  PLANNED: DARK_SEMANTIC.planned.base, // #94A3B8 Slate (6.98:1 on #131722)
};

export function getUrgencyPill(urgency: UrgencyLevel, isDark: boolean): UrgencyPillStyle {
  return isDark ? DARK_URGENCY_PILL[urgency] : URGENCY_PILL[urgency];
}

export function getUrgencyHeat(urgency: UrgencyLevel, isDark: boolean): string {
  return isDark ? DARK_URGENCY_HEAT[urgency] : URGENCY_HEAT[urgency];
}
