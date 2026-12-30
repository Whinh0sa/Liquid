import { Activity, Zap, SlidersHorizontal } from "lucide-react";
import { computeSellWindow } from "@/lib/sellWindow";

// ── Sell Window Timeline Bar ──────────────────────────────────────────────────
export function SellWindowTimeline({
  sellWindow,
}: {
  sellWindow: ReturnType<typeof computeSellWindow>;
}) {
  const cliff = sellWindow.cliffDay;
  if (cliff <= 0) return null;

  const total = cliff + 3;
  const windowStartPct = (sellWindow.windowStartDay / total) * 100;
  const windowWidthPct = ((sellWindow.windowEndDay - sellWindow.windowStartDay) / total) * 100;
  const cliffPct = (cliff / total) * 100;
  const todayPct = 0;

  return (
    <div className="mt-3">
      <div className="relative h-5 bg-slate-100 dark:bg-[#1A1F2E] rounded-full overflow-hidden">
        {/* Sell window zone — green */}
        <div
          className="absolute top-0 h-full rounded-full"
          style={{
            left: `${windowStartPct}%`,
            width: `${Math.max(windowWidthPct, 2)}%`,
            backgroundColor: "rgba(4,120,87,0.35)",
          }}
        />
        {/* Danger zone — red (cliff onwards) */}
        <div
          className="absolute top-0 h-full"
          style={{
            left: `${cliffPct}%`,
            width: `${100 - cliffPct}%`,
            backgroundColor: "rgba(185,28,28,0.25)",
          }}
        />
        {/* Today marker */}
        <div
          className="absolute top-0 h-full w-0.5 bg-amber-700 dark:bg-amber-400"
          style={{ left: `${todayPct}%` }}
        />
      </div>
      <div className="flex justify-between text-[9px] text-muted-foreground font-medium mt-1 px-0.5">
        <span className="text-amber-700 dark:text-amber-400">Today</span>
        {sellWindow.windowStartDay > 0 && (
          <span className="text-emerald-700 dark:text-emerald-400">Window +{sellWindow.windowStartDay}d</span>
        )}
        <span className="text-red-700 dark:text-red-400">Cliff +{cliff}d</span>
      </div>
    </div>
  );
}

// ── Scenario Comparison ───────────────────────────────────────────────────────
export function ScenarioComparison({
  currentValue,
  dropDollars,
  daysAway,
  sellWindow,
}: {
  currentValue: number;
  dropDollars: number;
  daysAway: number;
  sellWindow: ReturnType<typeof computeSellWindow> | null;
}) {
  const f = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const urgency = sellWindow?.urgency ?? "PLANNED";
  const postCliff = Math.max(0, currentValue - dropDollars);
  const lossPct = currentValue > 0 ? (dropDollars / currentValue) * 100 : 0;
  const safeDays = Math.max(1, Math.abs(daysAway));
  const dailyCost = dropDollars / safeDays;

  type Col = {
    title: string;
    sub: string;
    value: number;
    valueClass: string;
    highlight: boolean;
    dimmed: boolean;
    badge: { text: string; className: string } | null;
    pct: number | null;
  };

  const cols: Col[] = [
    {
      title: "Sell Today",
      sub:
        urgency === "WINDOW"
          ? "Window open ✓"
          : urgency === "URGENT"
            ? "Act fast"
            : urgency === "CLIFF"
              ? "Post-cliff"
              : "Pre-window",
      value: currentValue,
      valueClass:
        urgency === "WINDOW"
          ? "text-emerald-700 dark:text-emerald-400"
          : urgency === "URGENT"
            ? "text-amber-700 dark:text-amber-400"
            : "text-slate-900 dark:text-slate-100",
      highlight: urgency === "WINDOW" || urgency === "URGENT",
      dimmed: false,
      pct: null,
      badge:
        urgency === "WINDOW"
          ? {
              text: "Best time ✓",
              className: "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300",
            }
          : urgency === "URGENT"
            ? {
                text: "Act now",
                className: "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300",
              }
            : null,
    },
    {
      title: urgency === "PLANNED" ? `+${sellWindow?.daysUntilWindow ?? "?"}d Window` : "Optimal window",
      sub:
        urgency === "PLANNED"
          ? "Ideal listing zone"
          : urgency === "WINDOW"
            ? "You're here now"
            : "Window closed",
      value: currentValue,
      valueClass:
        urgency === "PLANNED"
          ? "text-purple-700 dark:text-purple-300"
          : urgency === "WINDOW"
            ? "text-emerald-700 dark:text-emerald-400"
            : "text-muted-foreground",
      highlight: urgency === "PLANNED",
      dimmed: urgency === "URGENT" || urgency === "CLIFF",
      pct: 0,
      badge:
        urgency === "PLANNED"
          ? {
              text: "Recommended",
              className: "bg-purple-100 dark:bg-purple-950/60 text-purple-800 dark:text-purple-300",
            }
          : null,
    },
    {
      title: "After cliff",
      sub: `~${daysAway}d from now`,
      value: postCliff,
      valueClass: "text-red-700 dark:text-red-400",
      highlight: false,
      dimmed: false,
      pct: -lossPct,
      badge: {
        text: `−${f(dropDollars)}`,
        className: "bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300",
      },
    },
  ];

  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200 mb-3 flex items-center gap-2">
        <Activity className="w-4 h-4 text-amber-600 dark:text-amber-400" />
        Sell Scenario Comparison
      </h3>
      <div className="grid grid-cols-3 gap-2">
        {cols.map((col) => (
          <div
            key={col.title}
            className={`rounded-xl p-3 border flex flex-col gap-1 ${
              col.highlight
                ? "bg-emerald-50/80 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800/60"
                : col.dimmed
                  ? "bg-slate-100/80 dark:bg-[#131722] border-slate-200 dark:border-slate-800"
                  : "bg-slate-50 dark:bg-[#1A1F2E] border-slate-200 dark:border-slate-800"
            }`}
          >
            <p className="text-[9px] font-semibold text-muted-foreground uppercase tracking-wide leading-tight">
              {col.title}
            </p>
            <p className={`font-poppins font-bold text-sm leading-tight ${col.valueClass}`}>
              {f(col.value)}
            </p>
            <p className="text-[10px] text-muted-foreground leading-tight">{col.sub}</p>
            {col.pct !== null && col.pct !== 0 && (
              <p className="text-[10px] font-semibold text-red-700 dark:text-red-400">{col.pct.toFixed(1)}%</p>
            )}
            {col.badge && (
              <span
                className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full self-start mt-0.5 ${col.badge.className}`}
              >
                {col.badge.text}
              </span>
            )}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted-foreground mt-2 flex items-center gap-1.5">
        <Zap className="w-3 h-3 text-amber-600 dark:text-amber-400 shrink-0" />
        Missing the cliff costs approx.{" "}
        <strong className="text-slate-700 dark:text-slate-200 font-semibold">{f(dailyCost)}/day</strong> amortised over the window.
      </p>
    </div>
  );
}

// ── What If Simulator ────────────────────────────────────────────────────────
export function WhatIfSimulator({
  currentValue,
  purchaseValue,
  baseDrop,
  daysAway,
  sellOffsetDays,
  setSellOffsetDays,
  simulatedDaysAway,
  simulatedValue,
  simulatedLoss,
  simulatedWindow,
}: {
  currentValue: number;
  purchaseValue: number;
  baseDrop: number;
  daysAway: number;
  sellOffsetDays: number;
  setSellOffsetDays: (n: number) => void;
  simulatedDaysAway: number;
  simulatedValue: number;
  simulatedLoss: number;
  simulatedWindow: ReturnType<typeof computeSellWindow> | null;
}) {
  const f = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const pctFromPurchase =
    purchaseValue > 0 ? ((simulatedValue - purchaseValue) / purchaseValue) * 100 : 0;

  return (
    <div className="bg-white dark:bg-[#131722] rounded-2xl border border-gray-200 dark:border-slate-800 p-5 shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-slate-100 flex items-center gap-2">
          <SlidersHorizontal className="w-4 h-4 text-amber-500" />
          What-if Simulator
        </h3>
        <span className="text-[10px] font-bold px-2 py-1 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300">
          Drag to explore
        </span>
      </div>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="rounded-xl p-3 bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200/80 dark:border-slate-800">
          <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider mb-1">Sell in</p>
          <p className="text-2xl font-poppins font-bold text-slate-900 dark:text-slate-100">{sellOffsetDays}d</p>
          <p className="text-xs text-muted-foreground mt-1">{simulatedDaysAway}d until cliff</p>
        </div>
        <div className="rounded-xl p-3 bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200/80 dark:border-slate-800">
          <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider mb-1">Projected value</p>
          <p className="text-2xl font-poppins font-bold text-emerald-700 dark:text-emerald-400">{f(simulatedValue)}</p>
          <p className="text-xs text-muted-foreground mt-1">vs. now {f(currentValue)}</p>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={Math.max(0, Math.min(daysAway, 21))}
        value={sellOffsetDays}
        onChange={(e) => setSellOffsetDays(parseInt(e.target.value, 10))}
        className="w-full accent-amber-600 dark:accent-amber-400"
      />
      <div className="flex justify-between text-[10px] text-muted-foreground font-medium mt-1">
        <span>Sell now</span>
        <span>+{Math.max(0, Math.min(daysAway, 21))}d</span>
      </div>
      <div className="grid grid-cols-3 gap-2 mt-4">
        <div className="rounded-xl p-3 bg-red-50 dark:bg-red-950/30 border border-red-100 dark:border-red-900/50">
          <p className="text-[10px] text-red-700 dark:text-red-300 font-semibold uppercase tracking-wider mb-1">Value lost</p>
          <p className="text-sm font-bold text-red-800 dark:text-red-300">{f(simulatedLoss)}</p>
        </div>
        <div className="rounded-xl p-3 bg-purple-50 dark:bg-purple-950/30 border border-purple-100 dark:border-purple-900/50">
          <p className="text-[10px] text-purple-700 dark:text-purple-300 font-semibold uppercase tracking-wider mb-1">PnL</p>
          <p className="text-sm font-bold text-purple-800 dark:text-purple-300">
            {pctFromPurchase >= 0 ? "+" : ""}
            {pctFromPurchase.toFixed(1)}%
          </p>
        </div>
        <div className="rounded-xl p-3 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-900/50">
          <p className="text-[10px] text-emerald-800 dark:text-emerald-300 font-semibold uppercase tracking-wider mb-1">Sell state</p>
          <p className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
            {simulatedWindow?.urgency === "WINDOW"
              ? "Ideal"
              : simulatedWindow?.urgency === "URGENT"
                ? "Urgent"
                : "Later"}
          </p>
        </div>
      </div>
      <p className="text-[11px] text-muted-foreground mt-3 leading-relaxed">
        This simulates waiting from today to a future sell date and estimates the remaining resale value.
      </p>
    </div>
  );
}
