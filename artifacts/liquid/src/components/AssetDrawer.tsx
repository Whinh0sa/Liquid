// ─── AssetDrawer — Physical Asset Command Center ──────────────────────────────
//
// Decomposed modular drawer orchestrating:
//   - AssetHeader & Product Hero
//   - Best Time to Sell Urgency Banner
//   - DrawerChart (Historical actuals vs Projected cliff drop)
//   - ScenarioComparison & WhatIfSimulator
//   - ConditionGrader & PlatformEstimates
//   - Direct Liquidation Trigger & Exit Listing Generator Modal

import { useState, useEffect, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  Clock,
  Calendar,
  DollarSign,
  TrendingDown,
  CheckCircle,
  Tag,
  RotateCcw,
  Pencil,
} from "lucide-react";
import type { UpdateAssetStatusBody } from "@workspace/api-client-react";
import { computeSellWindow, buildExtendedChart, type UrgencyLevel } from "@/lib/sellWindow";
import { formatCurrency } from "@/lib/currency";
import ExitListingModal from "@/components/ExitListingModal";
import MarkAsSoldModal, { type MarkAsSoldPayload } from "@/components/MarkAsSoldModal";
import AssetImage from "@/components/ui/AssetImage";
import { triggerActionFeedback } from "@/lib/feedback";
import { BRAND } from "@/lib/tokens";
import { computeAssetNetProfitCents } from "@/services/portfolioMetrics";

// Sub-components
import { StatTile } from "./drawer/StatTile";
import { MarketDemand } from "./drawer/MarketDemand";
import { PlatformEstimates } from "./drawer/PlatformEstimates";
import { ConditionGrader, CONDITIONS, type ConditionKey } from "./drawer/ConditionGrader";
import { ScenarioComparison, WhatIfSimulator } from "./drawer/ScenarioComparison";
import { DrawerChart } from "./drawer/DrawerChart";

export interface Asset {
  id: string;
  model: string;
  category: string;
  purchasePrice: number;
  currentValue: number;
  depreciationCliff: { daysAway: number; projectedDrop: number; reason: string };
  status: string;
  soldPrice?: number;
  soldPlatform?: string;
  soldFees?: number;
  shippingCost?: number;
  soldAt?: string;
}

export interface AssetDrawerProps {
  asset: Asset | null;
  onClose: () => void;
  onUpdateStatus: (id: string, payload: UpdateAssetStatusBody) => void | Promise<void>;
  isUpdating?: boolean;
}

const URGENCY_CONFIG: Record<
  UrgencyLevel,
  { bg: string; border: string; text: string; badge: string; badgeBg: string; label: string }
> = {
  PLANNED: {
    bg: "#F8FAFC",
    border: "#E2E8F0",
    text: "#334155",
    badge: "#64748B",
    badgeBg: "#F1F5F9",
    label: "Plan Ahead",
  },
  WINDOW: {
    bg: "#ECFDF5",
    border: "#A7F3D0",
    text: "#065F46",
    badge: "#059669",
    badgeBg: "#D1FAE5",
    label: "Optimal Window Open",
  },
  URGENT: {
    bg: "#FFFBEB",
    border: "#FDE68A",
    text: "#92400E",
    badge: "#D97706",
    badgeBg: "#FEF3C7",
    label: "Urgent Cliff",
  },
  CLIFF: {
    bg: "#FEF2F2",
    border: "#FECACA",
    text: "#DC2626",
    badge: "#DC2626",
    badgeBg: "#FEE2E2",
    label: "Window Closed",
  },
};

export default function AssetDrawer({
  asset,
  onClose,
  onUpdateStatus,
  isUpdating = false,
}: AssetDrawerProps) {
  const [sellOffsetDays, setSellOffsetDays] = useState(0);
  const [condition, setCondition] = useState<ConditionKey>("good");
  const [showExitModal, setShowExitModal] = useState(false);
  const [showMarkSoldModal, setShowMarkSoldModal] = useState(false);

  // Reset local simulator state when a different asset opens
  useEffect(() => {
    setSellOffsetDays(0);
    setCondition("good");
    setShowMarkSoldModal(false);
  }, [asset?.id]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !showMarkSoldModal && !showExitModal) onClose();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose, showMarkSoldModal, showExitModal]);

  const handleMarkSoldSubmit = async (id: string, payload: MarkAsSoldPayload) => {
    triggerActionFeedback("confirm");
    await onUpdateStatus(id, payload);
    triggerActionFeedback("success");
    setShowMarkSoldModal(false);
  };

  const handleStatusChange = async (status: "HOLD" | "LISTED") => {
    if (!asset || isUpdating) return;
    triggerActionFeedback("confirm");
    await onUpdateStatus(asset.id, { status });
  };

  const currentValue = asset ? asset.currentValue / 100 : 0;
  const purchaseValue = asset ? asset.purchasePrice / 100 : 0;
  const dropDollars = asset ? asset.depreciationCliff.projectedDrop / 100 : 0;
  const daysAway = asset?.depreciationCliff.daysAway ?? 0;
  const totalPnl = purchaseValue > 0 ? ((currentValue - purchaseValue) / purchaseValue) * 100 : 0;
  const isDown = totalPnl < 0;
  const isSold = asset?.status === "SOLD";
  const isListed = asset?.status === "LISTED";
  const soldPriceDollars = asset?.soldPrice !== undefined ? asset.soldPrice / 100 : 0;
  const soldFeesDollars = asset?.soldFees !== undefined ? asset.soldFees / 100 : 0;
  const shippingCostDollars = asset?.shippingCost !== undefined ? asset.shippingCost / 100 : 0;
  const netRealizedProfitDollars = asset && isSold ? computeAssetNetProfitCents(asset) / 100 : 0;
  const conditionMultiplier = CONDITIONS[condition].multiplier;
  const safeDays = Math.max(1, Math.abs(daysAway));
  const dailyDecayRate = dropDollars / safeDays;
  const simulatedDaysAway = Math.max(0, daysAway - sellOffsetDays);
  const simulatedDropAtSell = Math.min(dropDollars, dailyDecayRate * sellOffsetDays);
  const simulatedValue = Math.max(0, currentValue - simulatedDropAtSell);
  const simulatedLoss = Math.max(0, currentValue - simulatedValue);
  const simulatedDrop = Math.max(0, dropDollars - simulatedDropAtSell);

  const sellWindow = asset ? computeSellWindow(daysAway, dropDollars) : null;
  const simulatedWindow = asset ? computeSellWindow(simulatedDaysAway, simulatedDrop) : null;
  const urgencyConf = sellWindow ? URGENCY_CONFIG[sellWindow.urgency] : null;

  const { data: chartData, windowStartLabel, windowEndLabel, cliffLabel } = useMemo(
    () =>
      asset
        ? buildExtendedChart(asset.currentValue, asset.depreciationCliff.projectedDrop, daysAway)
        : { data: [], windowStartLabel: null, windowEndLabel: null, cliffLabel: "" },
    [asset?.currentValue, asset?.depreciationCliff.projectedDrop, daysAway],
  );

  const fmt = formatCurrency;

  return (
    <AnimatePresence>
      {asset && (
        <>
          {/* Backdrop */}
          <motion.div
            key="backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 bg-black/30"
            style={{ zIndex: 50 }}
            onClick={onClose}
          />

          {/* Drawer Panel */}
          <motion.div
            key="drawer"
            role="dialog"
            aria-modal="true"
            aria-label={`${asset.model} Asset Management Console`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 30 }}
            className="fixed top-0 right-0 h-full flex flex-col bg-white dark:bg-[#131722] border-l border-slate-200 dark:border-slate-800 overflow-hidden shadow-2xl"
            style={{
              zIndex: 51,
              width: "min(500px, 100vw)",
            }}
            data-testid="asset-drawer"
          >
            {/* Header */}
            <div className="flex items-start justify-between px-6 pt-6 pb-5 border-b border-gray-100 dark:border-slate-800">
              <div>
                <p className="text-xs text-gray-400 dark:text-slate-400 font-medium uppercase tracking-wider mb-1">
                  {asset.category}
                </p>
                <h2 className="font-poppins font-bold text-xl text-gray-900 dark:text-slate-100 leading-tight">
                  {asset.model}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close asset details"
                onClick={onClose}
                data-testid="btn-close-drawer"
                className="mt-1 p-2 rounded-full hover:bg-gray-100 dark:hover:bg-[#1A1F2E] transition-colors text-gray-400 hover:text-gray-600 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Product Hero Image */}
            <div className="relative w-full h-44 bg-slate-100 dark:bg-[#0B0D13] overflow-hidden border-b border-slate-100 dark:border-slate-800 shrink-0">
              <AssetImage
                model={asset.model}
                category={asset.category}
                alt={asset.model}
                aspectRatio="hero"
                className="h-full"
              />
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {/* Valuation Overview */}
              {isSold ? (
                <div
                  data-testid="drawer-realized-sale-summary"
                  className="rounded-xl p-4 bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/60 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300 uppercase tracking-wider">
                      <CheckCircle className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      Realized Sale Record
                    </span>
                    {asset.soldPlatform && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-white dark:bg-[#131722] border border-emerald-200 dark:border-emerald-800 text-slate-700 dark:text-slate-200">
                        {asset.soldPlatform}
                      </span>
                    )}
                  </div>

                  <div className="flex items-end justify-between">
                    <div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Actual Sale Price</p>
                      <p className="font-poppins font-bold text-3xl text-emerald-600 dark:text-emerald-400">
                        {fmt(soldPriceDollars)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Net Realized Profit</p>
                      <p
                        className={`font-poppins font-bold text-xl ${
                          netRealizedProfitDollars >= 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        {netRealizedProfitDollars >= 0 ? "+" : "−"}
                        {fmt(Math.abs(netRealizedProfitDollars))}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-emerald-200/70 dark:border-emerald-900/50 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Cost Basis</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{fmt(purchaseValue)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Fees</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{fmt(soldFeesDollars)}</span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">Shipping</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{fmt(shippingCostDollars)}</span>
                    </div>
                  </div>

                  {asset.soldAt && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Sold on {new Date(asset.soldAt).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-end justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-1">
                      <p className="text-xs text-gray-400 dark:text-slate-400 font-medium">Current Estimated Value</p>
                      {isListed && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800">
                          LISTED
                        </span>
                      )}
                    </div>
                    <p className="font-poppins font-bold text-3xl text-gray-900 dark:text-slate-100">{fmt(currentValue)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-gray-400 dark:text-slate-400 font-medium mb-1">Since Purchase</p>
                    <p className={`text-lg font-bold ${isDown ? "text-red-500" : "text-emerald-500 dark:text-emerald-400"}`}>
                      {totalPnl >= 0 ? "+" : ""}
                      {totalPnl.toFixed(1)}%
                    </p>
                    <p className="text-xs text-gray-400 dark:text-slate-500">{fmt(purchaseValue)} baseline</p>
                  </div>
                </div>
              )}

              {/* Best Time to Sell Urgency Banner */}
              {sellWindow && urgencyConf && (
                <div
                  className="rounded-xl p-4"
                  style={{ backgroundColor: urgencyConf.bg, border: `1px solid ${urgencyConf.border}` }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Clock className="w-4 h-4" style={{ color: urgencyConf.badge }} />
                      <span className="text-sm font-bold" style={{ color: urgencyConf.text }}>
                        Best Time to Sell
                      </span>
                    </div>
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-1 rounded-full"
                      style={{ color: urgencyConf.badge, backgroundColor: urgencyConf.badgeBg }}
                    >
                      {urgencyConf.label}
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed" style={{ color: urgencyConf.text }}>
                    {sellWindow.urgency === "CLIFF"
                      ? "Depreciation cliff has already passed. Liquidation value is now trading at secondary floor."
                      : sellWindow.urgency === "URGENT"
                        ? `Only ${sellWindow.daysUntilClose} days left to exit ahead of ${asset.depreciationCliff.reason}.`
                        : sellWindow.urgency === "WINDOW"
                          ? `Currently in prime sell window. Exit before ${sellWindow.sellByLabel} to protect ${fmt(dropDollars)}.`
                          : `Safe holding band. Next cliff is expected in ${daysAway} days.`}
                  </p>
                </div>
              )}

              {/* Chart */}
              <DrawerChart
                chartData={chartData}
                windowStartLabel={windowStartLabel}
                windowEndLabel={windowEndLabel}
                cliffLabel={cliffLabel}
              />

              {/* Stats Grid */}
              <div className="grid grid-cols-2 gap-3">
                <StatTile
                  icon={<Calendar className="w-4 h-4 text-amber-500" />}
                  label="Recommended Sell By"
                  value={sellWindow ? sellWindow.sellByLabel : "—"}
                  sub={sellWindow?.urgency === "WINDOW" ? "Window open now" : `Cliff: +${daysAway}d`}
                  valueColor={urgencyConf?.badge ?? "#1F2937"}
                />
                <StatTile
                  icon={<DollarSign className="w-4 h-4 text-red-500" />}
                  label="At-Risk Value"
                  value={fmt(dropDollars)}
                  sub="if held through cliff"
                  valueColor="#EF4444"
                />
                <StatTile
                  icon={<TrendingDown className="w-4 h-4 text-gray-400" />}
                  label="Post-Cliff Floor"
                  value={fmt(Math.max(0, currentValue - dropDollars))}
                  sub="estimated floor price"
                />
                <StatTile
                  icon={<CheckCircle className="w-4 h-4 text-emerald-500" />}
                  label="Window Duration"
                  value={sellWindow ? `${Math.max(0, sellWindow.windowEndDay - sellWindow.windowStartDay)}d` : "—"}
                  sub={
                    sellWindow?.urgency === "WINDOW"
                      ? `${sellWindow.daysUntilClose}d remaining`
                      : sellWindow?.urgency === "PLANNED"
                        ? `Opens in ${sellWindow.daysUntilWindow}d`
                        : "Closed"
                  }
                  valueColor={urgencyConf?.badge ?? "#1F2937"}
                />
              </div>

              {/* Scenario Comparison */}
              <ScenarioComparison
                currentValue={currentValue}
                dropDollars={dropDollars}
                daysAway={daysAway}
                sellWindow={sellWindow}
              />

              {/* What-if Simulator */}
              <WhatIfSimulator
                currentValue={currentValue}
                purchaseValue={purchaseValue}
                baseDrop={dropDollars}
                daysAway={daysAway}
                sellOffsetDays={sellOffsetDays}
                setSellOffsetDays={setSellOffsetDays}
                simulatedDaysAway={simulatedDaysAway}
                simulatedValue={simulatedValue}
                simulatedLoss={simulatedLoss}
                simulatedWindow={simulatedWindow}
              />

              {/* Condition Grader */}
              <ConditionGrader
                currentValue={currentValue}
                condition={condition}
                setCondition={setCondition}
              />

              {/* Platform Estimates */}
              <PlatformEstimates
                currentValue={currentValue}
                conditionMultiplier={conditionMultiplier}
                urgency={sellWindow?.urgency ?? "PLANNED"}
                category={asset.category}
              />

              {/* Market Demand */}
              <MarketDemand category={asset.category} daysAway={daysAway} />
            </div>

            {/* Sticky Action Footer */}
            <div className="px-6 pb-6 pt-4 border-t border-gray-100 dark:border-slate-800 space-y-2.5">
              {isSold ? (
                <>
                  <button
                    type="button"
                    data-testid="btn-edit-sale-details"
                    disabled={isUpdating}
                    onClick={() => setShowMarkSoldModal(true)}
                    className="w-full h-12 rounded-xl font-bold text-sm tracking-wide text-white transition-all shadow-sm hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-2"
                    style={{ backgroundColor: BRAND.primary }}
                  >
                    <Pencil className="w-4 h-4" />
                    Edit Sale Details
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="btn-revert-to-hold"
                      disabled={isUpdating}
                      onClick={() => void handleStatusChange("HOLD")}
                      className="h-10 rounded-xl font-semibold text-xs bg-slate-100 dark:bg-[#1A1F2E] hover:bg-slate-200 dark:hover:bg-[#23283A] text-slate-700 dark:text-slate-200 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Revert to Hold
                    </button>
                    <button
                      type="button"
                      data-testid="btn-revert-to-listed"
                      disabled={isUpdating}
                      onClick={() => void handleStatusChange("LISTED")}
                      className="h-10 rounded-xl font-semibold text-xs bg-purple-50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/60 hover:bg-purple-100 dark:hover:bg-purple-950/50 text-purple-700 dark:text-purple-300 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      Revert to Listed
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    data-testid="btn-drawer-mark-sold"
                    disabled={isUpdating}
                    onClick={() => setShowMarkSoldModal(true)}
                    className="w-full h-12 rounded-xl font-bold text-sm tracking-wide text-white transition-all shadow-sm hover:opacity-95 disabled:opacity-60 inline-flex items-center justify-center gap-2"
                    style={{ backgroundColor: "#059669" }}
                  >
                    <CheckCircle className="w-4 h-4" />
                    Mark as Sold
                  </button>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      data-testid="btn-toggle-listed"
                      disabled={isUpdating}
                      onClick={() => void handleStatusChange(isListed ? "HOLD" : "LISTED")}
                      className="h-10 rounded-xl font-semibold text-xs bg-slate-100 dark:bg-[#1A1F2E] hover:bg-slate-200 dark:hover:bg-[#23283A] text-slate-700 dark:text-slate-200 transition-colors inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      {isListed ? "Unlist (Hold)" : "Mark as Listed"}
                    </button>

                    <button
                      type="button"
                      data-testid="btn-generate-exit-listing"
                      onClick={() => setShowExitModal(true)}
                      className="h-10 rounded-xl font-bold text-xs tracking-wide bg-white dark:bg-[#1A1F2E] border border-purple-200 dark:border-purple-800/60 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-[#23283A] transition-colors inline-flex items-center justify-center gap-1.5"
                    >
                      Generate Listing
                    </button>
                  </div>

                  <p className="text-center text-xs text-gray-400 pt-0.5">
                    {sellWindow?.sellByLabel ?? `Avoid the projected ${fmt(dropDollars)} loss`}
                  </p>
                </>
              )}
            </div>

            {/* Mark as Sold Modal */}
            <MarkAsSoldModal
              open={showMarkSoldModal}
              onOpenChange={setShowMarkSoldModal}
              asset={asset}
              isSubmitting={isUpdating}
              onSubmit={handleMarkSoldSubmit}
            />

            {/* Exit Listing Modal */}
            <ExitListingModal
              open={showExitModal}
              onOpenChange={setShowExitModal}
              assetId={asset.id}
              assetModel={asset.model}
              assetCategory={asset.category}
              conditionLabel={CONDITIONS[condition]?.label}
            />
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
