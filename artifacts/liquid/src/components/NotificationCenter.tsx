import { useState, useRef, useEffect, useMemo } from "react";
import { Link, useLocation } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  Bell,
  AlertTriangle,
  Zap,
  ArrowRight,
  CheckCircle2,
  X,
  DollarSign,
  Clock,
  Check,
} from "lucide-react";
import { usePortfolio } from "@/hooks/usePortfolio";
import { useAlerts } from "@/hooks/useAlerts";
import { computeSellWindow } from "@/lib/sellWindow";
import { formatCurrencyWhole } from "@/lib/currency";
import { URGENCY_PILL } from "@/lib/urgency";

interface UnifiedNotification {
  key: string;
  kind: "PRICE_FLOOR" | "CLIFF_LEAD_DAYS" | "COMPUTED_CLIFF";
  assetId: string;
  alertId?: string;
  model: string;
  badgeLabel: string;
  badgeStyle: { bg: string; text: string; border: string };
  subtitle: string;
  metaLeft: string;
  metaRight: string;
  isUrgent: boolean;
  sortPriority: number;
}

export default function NotificationCenter() {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [, setLocation] = useLocation();

  // Uses usePortfolio for demo-mode safety (never bypasses fallback)
  const { data } = usePortfolio();
  const portfolio = data?.portfolio ?? [];

  const {
    triggeredRules,
    updateRule,
    dismissedCliffIds,
    dismissComputedCliff,
  } = useAlerts();

  // Close on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handler);
    }
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  // Combine persisted triggered rules (PRICE_FLOOR & CLIFF_LEAD_DAYS) + computed urgent cliffs
  const notifications = useMemo<UnifiedNotification[]>(() => {
    const items: UnifiedNotification[] = [];
    const ruleAssetIds = new Set<string>();

    for (const rule of triggeredRules) {
      const asset = rule.asset ?? portfolio.find((p) => p.id === rule.assetId);
      if (!asset) continue;

      ruleAssetIds.add(rule.assetId);
      const currentVal = "currentValue" in asset ? asset.currentValue : 0;
      const daysAway =
        "daysAway" in asset
          ? asset.daysAway
          : asset.depreciationCliff?.daysAway ?? 0;

      if (rule.ruleType === "PRICE_FLOOR") {
        const floorDollars = (rule.targetPrice ?? 0) / 100;
        items.push({
          key: `rule-${rule.id}`,
          kind: "PRICE_FLOOR",
          assetId: rule.assetId,
          alertId: rule.id,
          model: asset.model,
          badgeLabel: "Price Floor",
          badgeStyle: { bg: "#FEF2F2", text: "#DC2626", border: "#FECACA" },
          subtitle: rule.label || `Current value hit floor (${formatCurrencyWhole(floorDollars)})`,
          metaLeft: `Floor ${formatCurrencyWhole(floorDollars)}`,
          metaRight: formatCurrencyWhole(currentVal / 100),
          isUrgent: true,
          sortPriority: 0,
        });
      } else {
        items.push({
          key: `rule-${rule.id}`,
          kind: "CLIFF_LEAD_DAYS",
          assetId: rule.assetId,
          alertId: rule.id,
          model: asset.model,
          badgeLabel: `${rule.leadDays ?? 14}d Lead Rule`,
          badgeStyle: { bg: "#FFFBEB", text: "#B45309", border: "#FDE68A" },
          subtitle:
            rule.label ||
            ("cliffReason" in asset
              ? asset.cliffReason
              : asset.depreciationCliff?.reason ?? "Approaching depreciation cliff"),
          metaLeft: `Cliff in ${daysAway}d`,
          metaRight: `Rule ≤ ${rule.leadDays ?? 14}d`,
          isUrgent: daysAway <= 14,
          sortPriority: 1,
        });
      }
    }

    for (const a of portfolio) {
      if (a.status === "LIQUIDATE" || a.status === "IN_TRANSIT") continue;
      if (dismissedCliffIds.has(a.id) || ruleAssetIds.has(a.id)) continue;

      const sw = computeSellWindow(
        a.depreciationCliff.daysAway,
        a.depreciationCliff.projectedDrop / 100,
      );
      if (sw.urgency !== "WINDOW" && sw.urgency !== "URGENT" && sw.urgency !== "CLIFF") {
        continue;
      }

      const pill = URGENCY_PILL[sw.urgency];
      const drop = a.depreciationCliff.projectedDrop / 100;
      items.push({
        key: `cliff-${a.id}`,
        kind: "COMPUTED_CLIFF",
        assetId: a.id,
        model: a.model,
        badgeLabel: pill.label,
        badgeStyle: { bg: pill.bg, text: pill.text, border: pill.border },
        subtitle: a.depreciationCliff.reason,
        metaLeft: `Cliff in ${a.depreciationCliff.daysAway}d`,
        metaRight: `−${formatCurrencyWhole(drop)}`,
        isUrgent: sw.urgency === "CLIFF" || sw.urgency === "URGENT",
        sortPriority: 2,
      });
    }

    return items.sort((a, b) => a.sortPriority - b.sortPriority);
  }, [triggeredRules, portfolio, dismissedCliffIds]);

  const handleOpenAsset = (assetId: string) => {
    setOpen(false);
    setLocation(`/alerts?asset=${encodeURIComponent(assetId)}`);
  };

  const handleDismiss = (item: UnifiedNotification, e: React.MouseEvent) => {
    e.stopPropagation();
    if (item.alertId) {
      updateRule.mutate({
        assetId: item.assetId,
        alertId: item.alertId,
        dismiss: true,
      });
    } else {
      dismissComputedCliff(item.assetId);
    }
  };

  const hasUnread = notifications.length > 0;

  return (
    <div className="relative" ref={containerRef}>
      {/* Bell Button */}
      <button
        type="button"
        aria-label="Signals and alerts center"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
        className="p-2 rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-[#1A1F2E] transition-colors relative"
      >
        <Bell className="w-4 h-4" />
        {hasUnread && (
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white dark:ring-[#0B0D13] animate-pulse" />
        )}
      </button>

      {/* Popover Dropdown */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.15 }}
            role="dialog"
            aria-label="Active signals and alerts"
            className="absolute right-0 mt-2 w-80 sm:w-96 bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-50 overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/70 dark:bg-[#0B0D13]/70">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#7C3AED]" />
                <h3 className="font-poppins font-bold text-xs uppercase tracking-wider text-slate-900 dark:text-slate-100">
                  Signals &amp; Alerts
                </h3>
                {notifications.length > 0 && (
                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.2 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300">
                    {notifications.length}
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label="Close notification popover"
                onClick={() => setOpen(false)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A1F2E]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* List */}
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.length === 0 ? (
                <div className="p-8 text-center flex flex-col items-center gap-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500" />
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    All Systems Nominal
                  </p>
                  <p className="text-[11px] text-slate-400">
                    No urgent cliffs or price floor breaches active across your tracked assets.
                  </p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleOpenAsset(n.assetId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        handleOpenAsset(n.assetId);
                      }
                    }}
                    className="p-3.5 hover:bg-slate-50 dark:hover:bg-[#1A1F2E] transition-colors flex items-start gap-3 cursor-pointer group"
                  >
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                        n.kind === "PRICE_FLOOR"
                          ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-900/50"
                          : n.kind === "CLIFF_LEAD_DAYS"
                            ? "bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-100 dark:border-amber-900/50"
                            : n.isUrgent
                              ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-900/50"
                              : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50"
                      }`}
                    >
                      {n.kind === "PRICE_FLOOR" ? (
                        <DollarSign className="w-3.5 h-3.5" />
                      ) : n.kind === "CLIFF_LEAD_DAYS" ? (
                        <Clock className="w-3.5 h-3.5" />
                      ) : n.isUrgent ? (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      ) : (
                        <Zap className="w-3.5 h-3.5" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 mb-0.5">
                        <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#7C3AED] dark:group-hover:text-purple-400 truncate">
                          {n.model}
                        </p>
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.2 rounded-full"
                            style={{
                              backgroundColor: n.badgeStyle.bg,
                              color: n.badgeStyle.text,
                              border: `1px solid ${n.badgeStyle.border}`,
                            }}
                          >
                            {n.badgeLabel}
                          </span>
                          <button
                            type="button"
                            aria-label={`Dismiss alert for ${n.model}`}
                            title="Dismiss alert"
                            onClick={(e) => handleDismiss(n, e)}
                            className="p-1 rounded-md text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {n.subtitle}
                      </p>
                      <div className="flex items-center justify-between mt-1 text-[10px] text-slate-400">
                        <span>{n.metaLeft}</span>
                        <span className="font-mono font-semibold text-red-600 dark:text-red-400">
                          {n.metaRight}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer */}
            <div className="p-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0D13]/50 flex items-center justify-between">
              <Link
                href="/alerts"
                onClick={() => setOpen(false)}
                className="w-full text-center text-xs font-semibold text-[#7C3AED] dark:text-purple-400 hover:text-[#6D28D9] dark:hover:text-purple-300 flex items-center justify-center gap-1.5 py-1"
              >
                <span>Open Full Alerts &amp; Channels</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
