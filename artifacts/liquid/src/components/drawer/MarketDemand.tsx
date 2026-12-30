import { Users } from "lucide-react";

interface MarketDemandProps {
  category: string;
  daysAway: number;
}

export function MarketDemand({ category, daysAway }: MarketDemandProps) {
  const BASE: Record<string, number> = { Hardware: 7, Optics: 6, Audio: 5 };
  let score = BASE[category] ?? 6;
  if (daysAway <= 7) score += 2;
  else if (daysAway <= 14) score += 1;
  else if (daysAway >= 60) score -= 2;
  score = Math.min(10, Math.max(1, score));

  const level = score >= 8 ? "High" : score >= 5 ? "Moderate" : "Low";
  const pillClass =
    score >= 8
      ? "bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300"
      : score >= 5
        ? "bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300"
        : "bg-red-100 dark:bg-red-950/60 text-red-800 dark:text-red-300";
  const barClass =
    score >= 8
      ? "bg-emerald-700 dark:bg-emerald-400"
      : score >= 5
        ? "bg-amber-700 dark:bg-amber-400"
        : "bg-red-700 dark:bg-red-400";
  const buyers = score >= 8 ? "100–180" : score >= 5 ? "40–80" : "10–30";
  const trend =
    daysAway <= 14
      ? "↑ Rising — cliff creates buyer urgency"
      : daysAway >= 60
        ? "→ Stable"
        : "→ Steady interest";

  return (
    <div className="bg-slate-50 dark:bg-[#1A1F2E] rounded-xl border border-slate-200/80 dark:border-slate-800 p-4">
      <div className="flex items-center justify-between mb-2.5">
        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-2">
          <Users className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          Market Demand
        </h3>
        <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${pillClass}`}>
          {level}
        </span>
      </div>
      <div className="relative h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden mb-2">
        <div
          className={`absolute left-0 top-0 h-full rounded-full ${barClass}`}
          style={{ width: `${score * 10}%`, transition: "width 0.8s ease" }}
        />
      </div>
      <p className="text-[11px] text-slate-600 dark:text-slate-300 font-medium">{trend}</p>
      <p className="text-[10px] text-muted-foreground mt-0.5">
        ~{buyers} active buyers estimated for this category today
      </p>
    </div>
  );
}
