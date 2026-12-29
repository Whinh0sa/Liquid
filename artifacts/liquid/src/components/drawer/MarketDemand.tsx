import { Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  buildEstimatedCategoryDemand,
  fetchCategoryDemand,
  formatSourceName,
  formatUpdatedTime,
  normalizeCategoryKey,
} from "@/lib/marketApi";

interface MarketDemandProps {
  category: string;
  daysAway: number;
}

export function MarketDemand({ category, daysAway }: MarketDemandProps) {
  const canonicalCategory = normalizeCategoryKey(category);

  const { data } = useQuery({
    queryKey: ["market-demand", canonicalCategory, daysAway],
    queryFn: () => fetchCategoryDemand(canonicalCategory, daysAway),
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const demand = data ?? buildEstimatedCategoryDemand(canonicalCategory, daysAway);
  const color = demand.score >= 8 ? "#10B981" : demand.score >= 5 ? "#F59E0B" : "#EF4444";
  const bgPill = demand.score >= 8 ? "#D1FAE5" : demand.score >= 5 ? "#FEF3C7" : "#FEE2E2";

  return (
    <div className="bg-gray-50 dark:bg-[#1A1F2E] rounded-xl border border-gray-100 dark:border-slate-800 p-4">
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-slate-200 flex items-center gap-2">
          <Users className="w-4 h-4 text-amber-500" />
          Market Demand
          <span className="text-[10px] font-mono text-gray-400 dark:text-slate-500">
            {demand.category}
          </span>
        </h3>
        <div className="flex items-center gap-1.5">
          {demand.isEstimated && (
            <span
              data-testid="market-demand-estimated-badge"
              className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800"
            >
              Estimated
            </span>
          )}
          <span
            className="text-xs font-bold px-2.5 py-1 rounded-full"
            style={{ color, backgroundColor: bgPill }}
          >
            {demand.level} ({demand.score}/10)
          </span>
        </div>
      </div>

      <div className="relative h-2 bg-gray-200 dark:bg-slate-700 rounded-full overflow-hidden mb-2">
        <div
          className="absolute left-0 top-0 h-full rounded-full"
          style={{ width: `${demand.score * 10}%`, backgroundColor: color, transition: "width 0.8s ease" }}
        />
      </div>

      <p className="text-[11px] text-gray-600 dark:text-slate-300 font-medium">{demand.trend}</p>
      <p className="text-[11px] text-gray-500 dark:text-slate-400 mt-0.5">{demand.liquidityNote}</p>

      <div className="mt-2 pt-2 border-t border-gray-200/70 dark:border-slate-700/70 flex items-center justify-between text-[10px] font-mono text-gray-400 dark:text-slate-500">
        <span>
          Source: {formatSourceName(demand.dataSource)}
          {demand.compSampleCount !== null ? ` (${demand.compSampleCount} comps)` : ""}
        </span>
        <span>Updated {formatUpdatedTime(demand.updatedAt)}</span>
      </div>
    </div>
  );
}
