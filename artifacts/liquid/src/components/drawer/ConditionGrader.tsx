import { Activity } from "lucide-react";

export const CONDITIONS = {
  mint: {
    label: "Mint",
    sub: "Like new — original box, no marks",
    multiplier: 1.0,
    color: "#047857",
    bg: "#ECFDF5",
    border: "#6EE7B7",
    badgeClass: "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/70",
    selectedClass: "border-emerald-700 dark:border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300",
    boxClass: "bg-emerald-50 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-300",
  },
  good: {
    label: "Good",
    sub: "Minor wear — fully functional",
    multiplier: 0.92,
    color: "#7C3AED",
    bg: "#F5F3FF",
    border: "#DDD6FE",
    badgeClass: "bg-purple-50 dark:bg-purple-950/50 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-800/70",
    selectedClass: "border-purple-700 dark:border-purple-400 bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300",
    boxClass: "bg-purple-50 dark:bg-purple-950/35 border-purple-200 dark:border-purple-800/70 text-purple-800 dark:text-purple-300",
  },
  fair: {
    label: "Fair",
    sub: "Visible scratches — works perfectly",
    multiplier: 0.78,
    color: "#B45309",
    bg: "#FFFBEB",
    border: "#FDE68A",
    badgeClass: "bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-300 border-amber-200 dark:border-amber-800/70",
    selectedClass: "border-amber-700 dark:border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300",
    boxClass: "bg-amber-50 dark:bg-amber-950/35 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-300",
  },
  poor: {
    label: "Poor",
    sub: "Heavy wear or cosmetic damage",
    multiplier: 0.6,
    color: "#B91C1C",
    bg: "#FEF2F2",
    border: "#FECACA",
    badgeClass: "bg-red-50 dark:bg-red-950/50 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800/70",
    selectedClass: "border-red-700 dark:border-red-400 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300",
    boxClass: "bg-red-50 dark:bg-red-950/35 border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300",
  },
} as const;

export type ConditionKey = keyof typeof CONDITIONS;

interface ConditionGraderProps {
  currentValue: number;
  condition: ConditionKey;
  setCondition: (c: ConditionKey) => void;
}

export function ConditionGrader({
  currentValue,
  condition,
  setCondition,
}: ConditionGraderProps) {
  const f = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const conf = CONDITIONS[condition];
  const adjusted = currentValue * conf.multiplier;
  const discount = currentValue - adjusted;

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-5 shadow-sm bg-slate-50/60 dark:bg-[#1A1F2E]">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
          <Activity className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          Condition Grader
        </h3>
        <span
          className={`text-[10px] font-bold px-2.5 py-1 rounded-full border ${conf.badgeClass}`}
        >
          {conf.label} · {(conf.multiplier * 100).toFixed(0)}%
        </span>
      </div>

      {/* 4-button selector */}
      <div className="grid grid-cols-4 gap-2 mb-4">
        {(["mint", "good", "fair", "poor"] as ConditionKey[]).map((key) => {
          const c = CONDITIONS[key];
          const selected = condition === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setCondition(key)}
              className={`flex flex-col items-center gap-0.5 py-2.5 px-1 rounded-xl border-2 transition-all ${
                selected
                  ? c.selectedClass
                  : "border-slate-300 dark:border-slate-700 bg-transparent text-slate-700 dark:text-slate-300 hover:border-slate-400 dark:hover:border-slate-500"
              }`}
            >
              <span className="text-xs font-bold">{c.label}</span>
              <span className={`text-[9px] font-medium ${selected ? "" : "text-muted-foreground"}`}>
                {(c.multiplier * 100).toFixed(0)}%
              </span>
            </button>
          );
        })}
      </div>

      <p className="text-xs text-muted-foreground italic mb-3">{conf.sub}</p>

      {/* Adjusted value box */}
      <div
        className={`flex items-center justify-between px-4 py-3 rounded-xl border ${conf.boxClass}`}
      >
        <div>
          <p className="text-xs font-semibold">Condition-adjusted value</p>
          {condition !== "mint" && discount > 0 && (
            <p className="text-[10px] text-muted-foreground mt-0.5">−{f(discount)} from wear &amp; condition</p>
          )}
        </div>
        <p className="font-poppins font-bold text-lg">{f(adjusted)}</p>
      </div>
    </div>
  );
}
