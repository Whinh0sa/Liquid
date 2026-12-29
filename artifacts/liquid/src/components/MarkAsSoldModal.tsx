import { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { CheckCircle2, DollarSign, Calendar, Tag, Truck, Receipt } from "lucide-react";
import { formatCurrency } from "@/lib/currency";

export interface SoldAssetInput {
  id: string;
  model: string;
  category: string;
  purchasePrice: number; // cents
  currentValue: number; // cents
  status: string;
  soldPrice?: number; // cents
  soldPlatform?: string;
  soldFees?: number; // cents
  shippingCost?: number; // cents
  soldAt?: string; // ISO-8601
}

export interface MarkAsSoldPayload {
  status: "SOLD";
  soldPrice: number; // integer cents
  soldPlatform?: string;
  soldFees: number; // integer cents
  shippingCost: number; // integer cents
  soldAt: string; // ISO-8601
}

interface MarkAsSoldModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  asset: SoldAssetInput | null;
  isSubmitting?: boolean;
  onSubmit: (assetId: string, payload: MarkAsSoldPayload) => void | Promise<void>;
}

const PRESET_PLATFORMS = [
  "eBay",
  "StockX",
  "Swappa",
  "Facebook Marketplace",
  "Poshmark",
  "Mercari",
  "Local Cash",
  "Other",
] as const;

function todayDateInput(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function parseDollarsToCents(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "") return 0;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export default function MarkAsSoldModal({
  open,
  onOpenChange,
  asset,
  isSubmitting = false,
  onSubmit,
}: MarkAsSoldModalProps) {
  const [salePrice, setSalePrice] = useState("");
  const [platform, setPlatform] = useState<string>("eBay");
  const [customPlatform, setCustomPlatform] = useState("");
  const [fees, setFees] = useState("0");
  const [shipping, setShipping] = useState("0");
  const [saleDate, setSaleDate] = useState(todayDateInput);
  const [error, setError] = useState<string | null>(null);

  const isEditing = asset?.status === "SOLD";

  useEffect(() => {
    if (!open || !asset) return;
    const initialPriceCents =
      asset.status === "SOLD" && asset.soldPrice !== undefined
        ? asset.soldPrice
        : asset.currentValue;
    setSalePrice((initialPriceCents / 100).toFixed(2));

    if (asset.soldPlatform) {
      if ((PRESET_PLATFORMS as readonly string[]).includes(asset.soldPlatform)) {
        setPlatform(asset.soldPlatform);
        setCustomPlatform("");
      } else {
        setPlatform("Other");
        setCustomPlatform(asset.soldPlatform);
      }
    } else {
      setPlatform("eBay");
      setCustomPlatform("");
    }

    setFees(
      asset.soldFees !== undefined ? (asset.soldFees / 100).toFixed(2) : "0",
    );
    setShipping(
      asset.shippingCost !== undefined
        ? (asset.shippingCost / 100).toFixed(2)
        : "0",
    );
    setSaleDate(asset.soldAt ? asset.soldAt.slice(0, 10) : todayDateInput());
    setError(null);
  }, [open, asset]);

  const preview = useMemo(() => {
    if (!asset) return null;
    const saleCents = parseDollarsToCents(salePrice);
    const feesCents = parseDollarsToCents(fees);
    const shippingCents = parseDollarsToCents(shipping);
    if (saleCents === null || feesCents === null || shippingCents === null) {
      return null;
    }
    const netProfitCents =
      saleCents - asset.purchasePrice - feesCents - shippingCents;
    const roiPct =
      asset.purchasePrice > 0
        ? (netProfitCents / asset.purchasePrice) * 100
        : 0;
    return {
      saleDollars: saleCents / 100,
      purchaseDollars: asset.purchasePrice / 100,
      deductionsDollars: (feesCents + shippingCents) / 100,
      netProfitDollars: netProfitCents / 100,
      roiPct,
    };
  }, [asset, salePrice, fees, shipping]);

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!asset || isSubmitting) return;

    if (salePrice.trim() === "") {
      setError("Enter the actual sale price.");
      return;
    }

    const soldPriceCents = parseDollarsToCents(salePrice);
    if (soldPriceCents === null) {
      setError("Sale price must be a non-negative amount.");
      return;
    }

    const soldFeesCents = parseDollarsToCents(fees);
    if (soldFeesCents === null) {
      setError("Marketplace fees must be a non-negative amount.");
      return;
    }

    const shippingCostCents = parseDollarsToCents(shipping);
    if (shippingCostCents === null) {
      setError("Shipping cost must be a non-negative amount.");
      return;
    }

    const resolvedPlatform =
      platform === "Other" ? customPlatform.trim() || "Other" : platform;

    const resolvedSoldAt =
      saleDate && saleDate !== todayDateInput()
        ? new Date(`${saleDate}T12:00:00.000Z`).toISOString()
        : new Date().toISOString();

    setError(null);
    await onSubmit(asset.id, {
      status: "SOLD",
      soldPrice: soldPriceCents,
      soldPlatform: resolvedPlatform,
      soldFees: soldFeesCents,
      shippingCost: shippingCostCents,
      soldAt: resolvedSoldAt,
    });
  };

  if (!asset) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[460px] w-[94vw] p-0 overflow-hidden bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 sm:rounded-2xl"
        data-testid="mark-as-sold-modal"
      >
        <DialogTitle className="sr-only">
          {isEditing ? "Edit Sale Record" : "Mark as Sold"} — {asset.model}
        </DialogTitle>

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white grid place-items-center shrink-0">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
              {isEditing ? "Update Realized Sale" : "Record Realized Sale"}
            </p>
            <h2 className="font-poppins font-bold text-base text-slate-900 dark:text-slate-100 truncate">
              {asset.model}
            </h2>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleFormSubmit} className="p-5 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {error}
            </div>
          )}

          {/* Sale Price + Platform */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="sold-price-input"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                <DollarSign className="w-3 h-3 text-emerald-600" />
                Actual Sale Price ($)
              </label>
              <input
                id="sold-price-input"
                data-testid="input-sold-price"
                type="number"
                step="0.01"
                min="0"
                required
                value={salePrice}
                onChange={(e) => setSalePrice(e.target.value)}
                placeholder={(asset.currentValue / 100).toFixed(2)}
                className="w-full h-10 px-3 rounded-xl text-sm font-semibold bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="sold-platform-select"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                <Tag className="w-3 h-3 text-purple-600" />
                Platform
              </label>
              <select
                id="sold-platform-select"
                data-testid="select-sold-platform"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="w-full h-10 px-3 rounded-xl text-sm font-medium bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              >
                {PRESET_PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {platform === "Other" && (
            <div>
              <label
                htmlFor="sold-custom-platform"
                className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                Custom Platform Name
              </label>
              <input
                id="sold-custom-platform"
                type="text"
                maxLength={120}
                value={customPlatform}
                onChange={(e) => setCustomPlatform(e.target.value)}
                placeholder="e.g. Grailed, Chrono24, Direct Buyer"
                className="w-full h-10 px-3 rounded-xl text-sm bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}

          {/* Fees + Shipping + Date */}
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="sold-fees-input"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                <Receipt className="w-3 h-3 text-slate-400" />
                Fees ($)
              </label>
              <input
                id="sold-fees-input"
                data-testid="input-sold-fees"
                type="number"
                step="0.01"
                min="0"
                value={fees}
                onChange={(e) => setFees(e.target.value)}
                className="w-full h-10 px-3 rounded-xl text-sm bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="sold-shipping-input"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                <Truck className="w-3 h-3 text-slate-400" />
                Shipping ($)
              </label>
              <input
                id="sold-shipping-input"
                data-testid="input-shipping-cost"
                type="number"
                step="0.01"
                min="0"
                value={shipping}
                onChange={(e) => setShipping(e.target.value)}
                className="w-full h-10 px-3 rounded-xl text-sm bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>

            <div>
              <label
                htmlFor="sold-date-input"
                className="flex items-center gap-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5"
              >
                <Calendar className="w-3 h-3 text-slate-400" />
                Sale Date
              </label>
              <input
                id="sold-date-input"
                data-testid="input-sold-date"
                type="date"
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="w-full h-10 px-2.5 rounded-xl text-xs bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          {/* Live Net Realized Profit Summary */}
          {preview && (
            <div className="rounded-xl p-3.5 bg-slate-50 dark:bg-[#1A1F2E] border border-slate-200/80 dark:border-slate-700/80 space-y-1.5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Purchase Cost Basis</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  {formatCurrency(preview.purchaseDollars)}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>Fees &amp; Shipping</span>
                <span className="font-medium text-slate-700 dark:text-slate-300">
                  −{formatCurrency(preview.deductionsDollars)}
                </span>
              </div>
              <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700 flex items-baseline justify-between">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Net Realized Profit
                </span>
                <div className="text-right">
                  <span
                    data-testid="preview-net-profit"
                    className={`font-poppins font-bold text-base ${
                      preview.netProfitDollars >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    {preview.netProfitDollars >= 0 ? "+" : "−"}
                    {formatCurrency(Math.abs(preview.netProfitDollars))}
                  </span>
                  <span className="ml-1.5 text-[11px] font-semibold text-slate-400">
                    ({preview.roiPct >= 0 ? "+" : ""}
                    {preview.roiPct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={isSubmitting}
              className="h-11 px-4 rounded-xl text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-[#1A1F2E] hover:bg-slate-200 dark:hover:bg-[#23283A] transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              data-testid="btn-confirm-mark-sold"
              disabled={isSubmitting}
              className="flex-1 h-11 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSubmitting
                ? "Saving…"
                : isEditing
                  ? "Save Changes"
                  : "Save Sale Record"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
