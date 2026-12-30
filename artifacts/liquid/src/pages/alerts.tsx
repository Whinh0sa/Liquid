import { useState, useMemo, useEffect } from "react";
import { Link } from "wouter";
import { motion, AnimatePresence } from "framer-motion";
import {
  getGetPortfolioQueryKey,
  useUpdateAssetStatus,
} from "@workspace/api-client-react";
import { usePortfolio } from "@/hooks/usePortfolio";
import {
  useAlerts,
  validateClientWebhookUrl,
  type AlertRuleType,
  type AlertSeverity,
  type NotificationChannelType,
  type WebhookProvider,
  type AlertRuleItem,
} from "@/hooks/useAlerts";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  Clock,
  Zap,
  CheckCircle,
  ArrowLeft,
  ChevronRight,
  Search,
  Plus,
  Mail,
  Bell,
  Webhook,
  Send,
  Trash2,
  Download,
  Copy,
  Check,
  History,
  SlidersHorizontal,
  DollarSign,
  XCircle,
  Pause,
  Play,
  Edit3,
  ShieldAlert,
} from "lucide-react";
import AppLayout from "@/components/AppLayout";
import AssetDrawer from "@/components/AssetDrawer";
import { computeSellWindow } from "@/lib/sellWindow";
import { formatCurrencyWhole } from "@/lib/currency";
import { URGENCY_PILL } from "@/lib/urgency";
import AssetImage from "@/components/ui/AssetImage";
import { useToast } from "@/hooks/use-toast";

type AlertFilter = "ALL" | "ACTIONABLE" | "MONITORING";
type PageTab = "RULES" | "CHANNELS" | "HISTORY";

const SEVERITY_BADGE: Record<AlertSeverity, string> = {
  CRITICAL:
    "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800",
  WARNING:
    "bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800",
  INFO:
    "bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800",
};

const DELIVERY_STATUS_BADGE: Record<string, string> = {
  DELIVERED:
    "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  FAILED:
    "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800",
  SKIPPED:
    "bg-slate-100 dark:bg-[#23283A] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
  PENDING:
    "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800",
};

export default function Alerts() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading } = usePortfolio();
  const portfolio = data?.portfolio ?? [];

  const {
    rules,
    triggeredRules,
    channels,
    deliveries,
    createRule,
    updateRule,
    deleteRule,
    createChannel,
    updateChannel,
    deleteChannel,
    testChannel,
    subscribeBrowserWebPush,
    downloadIcsCalendar,
    getCalendarFeedUrl,
  } = useAlerts();

  const [activeTab, setActiveTab] = useState<PageTab>("RULES");
  const [filter, setFilter] = useState<AlertFilter>("ALL");
  const [search, setSearch] = useState("");
  const [selectedAsset, setSelectedAsset] = useState<any | null>(null);

  // Rule Builder Form State
  const [showRuleForm, setShowRuleForm] = useState(false);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleAssetId, setRuleAssetId] = useState<string>("");
  const [ruleType, setRuleType] = useState<AlertRuleType>("CLIFF_LEAD_DAYS");
  const [ruleTargetDollars, setRuleTargetDollars] = useState<string>("500");
  const [ruleLeadDays, setRuleLeadDays] = useState<string>("21");
  const [ruleSeverity, setRuleSeverity] = useState<AlertSeverity>("WARNING");
  const [ruleLabel, setRuleLabel] = useState<string>("");

  // Channel Builder Form State
  const [channelType, setChannelType] = useState<NotificationChannelType>("EMAIL");
  const [channelName, setChannelName] = useState("");
  const [channelSeverity, setChannelSeverity] = useState<AlertSeverity>("INFO");
  const [channelEmail, setChannelEmail] = useState("");
  const [channelWebhookUrl, setChannelWebhookUrl] = useState("");
  const [channelWebhookProvider, setChannelWebhookProvider] = useState<WebhookProvider>("SLACK");
  const [channelWebhookSecret, setChannelWebhookSecret] = useState("");
  const [channelFormError, setChannelFormError] = useState<string | null>(null);
  const [testingChannelId, setTestingChannelId] = useState<string | null>(null);
  const [copiedFeed, setCopiedFeed] = useState(false);

  // Open target asset drawer if ?asset=<id> is present (e.g. clicked from NotificationCenter)
  useEffect(() => {
    if (typeof window === "undefined" || portfolio.length === 0) return;
    const params = new URLSearchParams(window.location.search);
    const targetId = params.get("asset");
    if (targetId) {
      const match = portfolio.find((a) => a.id === targetId);
      if (match) {
        setSelectedAsset(match);
      }
    }
  }, [portfolio]);

  useEffect(() => {
    if (!ruleAssetId && portfolio.length > 0) {
      setRuleAssetId(portfolio[0].id);
    }
  }, [portfolio, ruleAssetId]);

  const updateStatusMutation = useUpdateAssetStatus({
    mutation: {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: getGetPortfolioQueryKey() });
        toast({
          title: "Asset status updated",
          description: "Alert triggers re-evaluated against latest portfolio status.",
        });
        setSelectedAsset(null);
      },
    },
  });

  // Enrich portfolio with computed urgency and drop values
  const enriched = useMemo(
    () =>
      portfolio.map((a) => {
        const sw = computeSellWindow(
          a.depreciationCliff.daysAway,
          a.depreciationCliff.projectedDrop / 100,
        );
        const current = a.currentValue / 100;
        const drop = a.depreciationCliff.projectedDrop / 100;
        const dropPct = current > 0 ? (drop / current) * 100 : 0;

        return {
          ...a,
          sw,
          current,
          drop,
          dropPct,
        };
      }),
    [portfolio],
  );

  const actionable = useMemo(
    () => enriched.filter((a) => a.sw.urgency !== "PLANNED"),
    [enriched],
  );

  const monitoring = useMemo(
    () => enriched.filter((a) => a.sw.urgency === "PLANNED"),
    [enriched],
  );

  const criticalCount = useMemo(
    () => enriched.filter((a) => a.sw.urgency === "CLIFF" || a.sw.urgency === "URGENT").length,
    [enriched],
  );
  const enabledChannelCount = useMemo(
    () => channels.filter((c) => c.isEnabled).length,
    [channels],
  );
  const failedDeliveryCount = useMemo(
    () => deliveries.filter((d) => d.status === "FAILED").length,
    [deliveries],
  );

  const filteredAlerts = useMemo(() => {
    let list =
      filter === "ACTIONABLE"
        ? actionable
        : filter === "MONITORING"
          ? monitoring
          : enriched;

    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(
        (a) =>
          a.model.toLowerCase().includes(q) ||
          a.category.toLowerCase().includes(q) ||
          a.depreciationCliff.reason.toLowerCase().includes(q),
      );
    }

    return list;
  }, [filter, actionable, monitoring, enriched, search]);

  const startEditRule = (rule: AlertRuleItem) => {
    setEditingRuleId(rule.id);
    setRuleAssetId(rule.assetId);
    setRuleType(rule.ruleType);
    setRuleTargetDollars(rule.targetPrice ? String(Math.round(rule.targetPrice / 100)) : "500");
    setRuleLeadDays(rule.leadDays ? String(rule.leadDays) : "21");
    setRuleSeverity(rule.severity);
    setRuleLabel(rule.label ?? "");
    setShowRuleForm(true);
  };

  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleLabel("");
    setShowRuleForm(false);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleAssetId) return;

    const targetPriceCents = Math.round(parseFloat(ruleTargetDollars) * 100);
    const leadDaysNum = Math.round(parseFloat(ruleLeadDays));

    if (ruleType === "PRICE_FLOOR" && (isNaN(targetPriceCents) || targetPriceCents <= 0)) {
      toast({ title: "Enter a valid floor price in dollars", variant: "destructive" });
      return;
    }
    if (ruleType === "CLIFF_LEAD_DAYS" && (isNaN(leadDaysNum) || leadDaysNum < 1 || leadDaysNum > 365)) {
      toast({ title: "Enter a valid lead time between 1 and 365 days", variant: "destructive" });
      return;
    }

    try {
      if (editingRuleId) {
        await updateRule.mutateAsync({
          assetId: ruleAssetId,
          alertId: editingRuleId,
          targetPrice: ruleType === "PRICE_FLOOR" ? targetPriceCents : undefined,
          leadDays: ruleType === "CLIFF_LEAD_DAYS" ? leadDaysNum : undefined,
          severity: ruleSeverity,
          label: ruleLabel.trim() || null,
          isActive: true,
        });
        toast({ title: "Alert rule updated", description: "Changes persisted to your portfolio." });
      } else {
        await createRule.mutateAsync({
          assetId: ruleAssetId,
          ruleType,
          targetPrice: ruleType === "PRICE_FLOOR" ? targetPriceCents : undefined,
          leadDays: ruleType === "CLIFF_LEAD_DAYS" ? leadDaysNum : undefined,
          severity: ruleSeverity,
          label: ruleLabel.trim() || undefined,
        });
        toast({
          title: "Alert rule created",
          description:
            ruleType === "PRICE_FLOOR"
              ? `Floor alert set at $${Math.round(targetPriceCents / 100)}.`
              : `Cliff reminder set for ${leadDaysNum} days before cliff.`,
        });
      }
      resetRuleForm();
    } catch (err: any) {
      toast({
        title: "Could not save rule",
        description: err?.message || "Please check your inputs.",
        variant: "destructive",
      });
    }
  };

  const handleCreateChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    setChannelFormError(null);

    const name =
      channelName.trim() ||
      (channelType === "EMAIL"
        ? "Email Alerts"
        : channelType === "WEB_PUSH"
          ? "Browser Web Push"
          : `${channelWebhookProvider} Webhook`);

    try {
      if (channelType === "WEB_PUSH") {
        await subscribeBrowserWebPush(name, channelSeverity);
        toast({
          title: "Browser Web Push enabled",
          description: "Service worker registered for real-time cliff and price-floor push alerts.",
        });
      } else if (channelType === "EMAIL") {
        if (!channelEmail.trim() || !channelEmail.includes("@")) {
          setChannelFormError("Enter a valid email address.");
          return;
        }
        await createChannel.mutateAsync({
          type: "EMAIL",
          name,
          minSeverity: channelSeverity,
          emailAddress: channelEmail.trim(),
        });
        toast({ title: "Email channel added", description: `Alerts will route to ${channelEmail.trim()}.` });
      } else {
        const check = validateClientWebhookUrl(channelWebhookUrl);
        if (!check.valid) {
          setChannelFormError(check.reason || "Invalid webhook URL");
          return;
        }
        await createChannel.mutateAsync({
          type: "WEBHOOK",
          name,
          minSeverity: channelSeverity,
          webhookUrl: channelWebhookUrl.trim(),
          webhookProvider: channelWebhookProvider,
          webhookSecret: channelWebhookSecret.trim() || undefined,
        });
        toast({
          title: "Webhook channel registered",
          description: `HMAC-signed ${channelWebhookProvider} webhook ready for test ping.`,
        });
      }

      setChannelName("");
      setChannelEmail("");
      setChannelWebhookUrl("");
      setChannelWebhookSecret("");
    } catch (err: any) {
      const msg = err?.message || "Failed to register notification channel";
      setChannelFormError(msg);
      toast({ title: "Channel error", description: msg, variant: "destructive" });
    }
  };

  const handleTestChannel = async (channelId: string, name: string) => {
    setTestingChannelId(channelId);
    try {
      const res = await testChannel.mutateAsync(channelId);
      if (res.outcome.status === "DELIVERED") {
        toast({
          title: "Test Delivery Verified",
          description: `Delivered test payload to ${name} and logged in Delivery History.`,
        });
      } else {
        toast({
          title: "Test Delivery Failed",
          description: res.outcome.error || "Check Delivery History for details.",
          variant: "destructive",
        });
      }
    } catch (err: any) {
      toast({
        title: "Test Delivery Failed",
        description: err?.message || "Could not send test alert.",
        variant: "destructive",
      });
    } finally {
      setTestingChannelId(null);
    }
  };

  const handleDownloadIcs = async () => {
    try {
      await downloadIcsCalendar();
      toast({
        title: "Calendar Exported (.ics)",
        description: "Downloaded upcoming sell windows and lead-time reminders.",
      });
    } catch (err: any) {
      toast({
        title: "Export failed",
        description: err?.message || "Could not generate .ics calendar.",
        variant: "destructive",
      });
    }
  };

  const handleCopyFeedUrl = async () => {
    try {
      const url = await getCalendarFeedUrl();
      await navigator.clipboard.writeText(url);
      setCopiedFeed(true);
      toast({
        title: "Calendar Feed URL Copied",
        description: "Paste into Apple Calendar, Google Calendar, or Outlook to subscribe.",
      });
      setTimeout(() => setCopiedFeed(false), 2500);
    } catch {
      toast({
        title: "Could not copy feed URL",
        variant: "destructive",
      });
    }
  };

  const summaryCards = [
    {
      label: "Triggered Rules",
      value: `${triggeredRules.length}`,
      sub: `${rules.filter((r) => r.isActive).length} active rules configured`,
      tone: "crimson" as const,
      icon: BellRing,
    },
    {
      label: "Active Channels",
      value: `${enabledChannelCount}`,
      sub: `${channels.length} total connected`,
      tone: "emerald" as const,
      icon: SlidersHorizontal,
    },
    {
      label: "Critical Cliffs",
      value: `${criticalCount}`,
      sub: failedDeliveryCount > 0 ? `${failedDeliveryCount} failed deliveries` : "All deliveries healthy",
      tone: "slate" as const,
      icon: CalendarDays,
    },
  ];

  return (
    <AppLayout>
      <div className="space-y-6">
        {/* Breadcrumb & Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-2">
          <div>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 mb-2 transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Workstation Dashboard
            </Link>
            <h1 className="font-poppins font-bold text-2xl sm:text-3xl text-slate-950 dark:text-slate-100 tracking-tight">
              Multi-Channel Alert Engine
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Persistent price floors, custom cliff lead-time reminders, external delivery channels, and calendar sync.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={handleDownloadIcs}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-[#131722] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#1A1F2E] shadow-xs transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-[#7C3AED]" />
              Export .ics
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("RULES");
                setEditingRuleId(null);
                setShowRuleForm((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              New Alert Rule
            </button>
          </div>
        </div>

        {/* 3 Summary Metric Cards */}
        <div className="grid sm:grid-cols-3 gap-3 sm:gap-4">
          {summaryCards.map((card, i) => (
            <motion.div
              key={card.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex items-center gap-4"
            >
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                  card.tone === "crimson"
                    ? "bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 border border-red-100 dark:border-red-900/50"
                    : card.tone === "emerald"
                      ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-100 dark:border-emerald-900/50"
                      : "bg-slate-50 dark:bg-[#1A1F2E] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700"
                }`}
              >
                <card.icon className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
                  {card.label}
                </p>
                <p
                  className={`font-poppins font-bold text-xl sm:text-2xl tracking-tight ${
                    card.tone === "crimson"
                      ? "text-red-600 dark:text-red-400"
                      : card.tone === "emerald"
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-slate-900 dark:text-slate-100"
                  }`}
                >
                  {card.value}
                </p>
                <p className="text-[11px] text-slate-400">{card.sub}</p>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Primary Section Tabs */}
        <div
          role="tablist"
          aria-label="Alert engine sections"
          className="flex items-center gap-1.5 bg-white dark:bg-[#131722] p-1.5 rounded-xl border border-slate-200/90 dark:border-slate-800 w-fit"
        >
          {(
            [
              { key: "RULES", label: "Rules & Catalyst Feed", icon: BellRing, count: rules.length },
              { key: "CHANNELS", label: "Notification Channels", icon: SlidersHorizontal, count: channels.length },
              { key: "HISTORY", label: "Delivery History", icon: History, count: deliveries.length },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-all ${
                activeTab === tab.key
                  ? "bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-xs"
                  : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-50 dark:hover:bg-[#1A1F2E]"
              }`}
            >
              <tab.icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                  activeTab === tab.key
                    ? "bg-white/20 dark:bg-black/15"
                    : "bg-slate-100 dark:bg-[#1A1F2E] text-slate-600 dark:text-slate-300"
                }`}
              >
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* TAB 1: RULES & CATALYST FEED                                       */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        {activeTab === "RULES" && (
          <div className="space-y-6">
            {/* Inline Create / Edit Rule Panel */}
            <AnimatePresence>
              {showRuleForm && (
                <motion.form
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  onSubmit={handleSaveRule}
                  className="bg-white dark:bg-[#131722] rounded-xl border border-purple-200 dark:border-purple-800/60 p-5 shadow-sm space-y-4"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {editingRuleId ? "Edit Alert Rule" : "Create Price-Floor or Cliff Lead-Time Rule"}
                    </h2>
                    <button
                      type="button"
                      onClick={resetRuleForm}
                      className="text-xs font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                        Asset
                      </label>
                      <select
                        value={ruleAssetId}
                        onChange={(e) => setRuleAssetId(e.target.value)}
                        disabled={Boolean(editingRuleId)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                      >
                        {portfolio.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.model} (${Math.round(a.currentValue / 100)} • {a.depreciationCliff.daysAway}d)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                        Rule Type
                      </label>
                      <select
                        value={ruleType}
                        onChange={(e) => setRuleType(e.target.value as AlertRuleType)}
                        disabled={Boolean(editingRuleId)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="CLIFF_LEAD_DAYS">Cliff Lead-Time (Days Before Cliff)</option>
                        <option value="PRICE_FLOOR">Price Floor ($ Valuation Drop)</option>
                      </select>
                    </div>

                    {ruleType === "CLIFF_LEAD_DAYS" ? (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                          Lead Time (Days Before Cliff)
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={ruleLeadDays}
                            onChange={(e) => setRuleLeadDays(e.target.value)}
                            className="w-20 h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                          />
                          {[30, 21, 14, 7].map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setRuleLeadDays(String(preset))}
                              className={`px-2 py-1 rounded-md text-[10px] font-bold border transition-colors ${
                                ruleLeadDays === String(preset)
                                  ? "bg-purple-600 text-white border-purple-600"
                                  : "bg-slate-50 dark:bg-[#1A1F2E] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700"
                              }`}
                            >
                              {preset}d
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                          Price Floor (USD)
                        </label>
                        <input
                          type="number"
                          min={1}
                          step="1"
                          value={ruleTargetDollars}
                          onChange={(e) => setRuleTargetDollars(e.target.value)}
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    )}

                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                        Severity
                      </label>
                      <select
                        value={ruleSeverity}
                        onChange={(e) => setRuleSeverity(e.target.value as AlertSeverity)}
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="INFO">INFO</option>
                        <option value="WARNING">WARNING</option>
                        <option value="CRITICAL">CRITICAL</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                    <input
                      type="text"
                      value={ruleLabel}
                      onChange={(e) => setRuleLabel(e.target.value)}
                      placeholder="Optional note (e.g., List on Swappa before Fall Keynote)"
                      className="flex-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      className="h-9 px-5 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold transition-colors shrink-0"
                    >
                      {editingRuleId ? "Save Changes" : "Save Alert Rule"}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>

            {/* Configured Alert Rules Section */}
            <section className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <BellRing className="w-4 h-4 text-[#7C3AED]" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Configured Alert Rules (Price Floors &amp; Custom Lead Times)
                  </h2>
                  <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1A1F2E] text-slate-600 dark:text-slate-400">
                    {rules.length} Rules
                  </span>
                </div>
              </div>

              {rules.length === 0 ? (
                <div className="p-10 text-center flex flex-col items-center gap-2">
                  <Bell className="w-7 h-7 text-slate-300" />
                  <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    No custom alert rules yet
                  </p>
                  <p className="text-xs text-slate-400 max-w-sm">
                    Create a price-floor alert or a custom cliff lead-time reminder (e.g., 21 days before launch) to get notified across your channels.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rules.map((rule) => {
                    const assetModel = rule.asset?.model ?? "Portfolio Asset";
                    const isDismissed = Boolean(rule.dismissedAt) || !rule.isActive;

                    return (
                      <div
                        key={rule.id}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-[#1A1F2E]/60 transition-colors"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                              rule.ruleType === "PRICE_FLOOR"
                                ? "bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 border border-amber-200 dark:border-amber-800"
                                : "bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 border border-purple-200 dark:border-purple-800"
                            }`}
                          >
                            {rule.ruleType === "PRICE_FLOOR" ? (
                              <DollarSign className="w-4 h-4" />
                            ) : (
                              <Clock className="w-4 h-4" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <button
                                type="button"
                                onClick={() => {
                                  const match = portfolio.find((p) => p.id === rule.assetId);
                                  if (match) setSelectedAsset(match);
                                }}
                                className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-[#7C3AED] dark:hover:text-purple-400 truncate"
                              >
                                {assetModel}
                              </button>
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${SEVERITY_BADGE[rule.severity]}`}
                              >
                                {rule.severity}
                              </span>
                              {rule.isCurrentlyTriggered && !isDismissed ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-600 text-white">
                                  TRIGGERED
                                </span>
                              ) : isDismissed ? (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300">
                                  DISMISSED / PAUSED
                                </span>
                              ) : (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                                  MONITORING
                                </span>
                              )}
                            </div>

                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                              {rule.ruleType === "PRICE_FLOOR"
                                ? `Alert when resale value drops to or below ${formatCurrencyWhole((rule.targetPrice ?? 0) / 100)}`
                                : `Remind ${rule.leadDays ?? 14} days before depreciation cliff`}
                              {rule.label ? ` • ${rule.label}` : ""}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                          {rule.isCurrentlyTriggered && !isDismissed && (
                            <button
                              type="button"
                              onClick={() =>
                                updateRule.mutate({
                                  assetId: rule.assetId,
                                  alertId: rule.id,
                                  dismiss: true,
                                })
                              }
                              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 transition-colors"
                            >
                              Dismiss
                            </button>
                          )}
                          <button
                            type="button"
                            aria-label={`Edit rule for ${assetModel}`}
                            onClick={() => startEditRule(rule)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A1F2E]"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={rule.isActive ? `Pause rule for ${assetModel}` : `Resume rule for ${assetModel}`}
                            onClick={() =>
                              updateRule.mutate({
                                assetId: rule.assetId,
                                alertId: rule.id,
                                isActive: !rule.isActive,
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1A1F2E]"
                          >
                            {rule.isActive ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete rule for ${assetModel}`}
                            onClick={() =>
                              deleteRule.mutate({
                                assetId: rule.assetId,
                                alertId: rule.id,
                              })
                            }
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Computed Catalyst Feed */}
            <section className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#7C3AED]" />
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Active Catalyst Feed
                  </h2>
                  <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1A1F2E] text-slate-600 dark:text-slate-400">
                    {filteredAlerts.length} Active
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Search alert by asset or catalyst..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-[#7C3AED] focus:border-[#7C3AED] w-full sm:w-60"
                    />
                  </div>

                  <div className="flex items-center gap-1 bg-slate-50 dark:bg-[#1A1F2E] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
                    {(
                      [
                        { key: "ALL", label: "All Signals" },
                        { key: "ACTIONABLE", label: "Action Required" },
                        { key: "MONITORING", label: "Monitoring" },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setFilter(tab.key)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-all ${
                          filter === tab.key
                            ? "bg-white dark:bg-[#23283A] text-slate-900 dark:text-slate-100 font-semibold shadow-xs"
                            : "text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#23283A]"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {isLoading ? (
                <div className="p-5 space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-20 bg-slate-50 dark:bg-[#1A1F2E] rounded-lg animate-pulse" />
                  ))}
                </div>
              ) : filteredAlerts.length === 0 ? (
                <div className="p-12 text-center flex flex-col items-center gap-2">
                  <CheckCircle className="w-8 h-8 text-emerald-500" />
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                    No active alerts match criteria
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredAlerts.map((a, i) => {
                    const pill = URGENCY_PILL[a.sw.urgency];

                    return (
                      <motion.div
                        key={a.id}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.03 }}
                        onClick={() => setSelectedAsset(a)}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 sm:p-5 hover:bg-slate-50/70 dark:hover:bg-[#1A1F2E]/70 transition-all cursor-pointer group"
                      >
                        <div className="flex items-start gap-3.5 flex-1 min-w-0">
                          <AssetImage
                            model={a.model}
                            category={a.category}
                            alt={a.model}
                            aspectRatio="square"
                            className="w-11 h-11 rounded-lg border border-slate-200 dark:border-slate-800 mt-0.5"
                          />

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap mb-1">
                              <p className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#7C3AED] dark:group-hover:text-purple-400 transition-colors truncate">
                                {a.model}
                              </p>
                              <span
                                className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                                style={{
                                  backgroundColor: pill.bg,
                                  color: pill.text,
                                  border: `1px solid ${pill.border}`,
                                }}
                              >
                                {pill.label}
                              </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5 flex-wrap">
                              <span className="font-medium text-slate-800 dark:text-slate-200">
                                {a.depreciationCliff.reason}
                              </span>
                              <span className="text-slate-300 dark:text-slate-600">•</span>
                              <span className="font-mono text-slate-600 dark:text-slate-400">
                                Cliff hits in {a.depreciationCliff.daysAway} days
                              </span>
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5">{a.sw.sellByLabel}</p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100 dark:border-slate-800">
                          <div className="text-left sm:text-right">
                            <p className="text-xs font-mono font-bold text-slate-900 dark:text-slate-100">
                              {formatCurrencyWhole(a.current)}
                            </p>
                            <p className="text-[11px] font-mono font-semibold text-red-600 dark:text-red-400">
                              −{formatCurrencyWhole(a.drop)} (−{a.dropPct.toFixed(0)}%)
                            </p>
                            <p className="text-[10px] text-slate-400">At-risk cliff drop</p>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedAsset(a);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#1A1F2E] hover:bg-purple-50 dark:hover:bg-[#23283A] hover:text-[#7C3AED] dark:hover:text-purple-300 hover:border-purple-200 dark:hover:border-purple-800 border border-slate-200 dark:border-slate-700 transition-all"
                          >
                            Inspect
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* TAB 2: NOTIFICATION CHANNELS & CALENDAR SYNC                       */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        {activeTab === "CHANNELS" && (
          <div className="grid lg:grid-cols-3 gap-6">
            {/* Left 2 cols: Add Channel + Connected Channels */}
            <div className="lg:col-span-2 space-y-6">
              <form
                onSubmit={handleCreateChannel}
                className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-xs space-y-4"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Connect Notification Channel
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Route price-floor and cliff lead-time alerts to email, browser Web Push, Slack, Microsoft Teams, or custom HTTPS webhooks.
                    </p>
                  </div>
                </div>

                {/* Channel Type Selector */}
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      { key: "EMAIL", label: "Email (Resend)", icon: Mail },
                      { key: "WEB_PUSH", label: "Browser Push", icon: Bell },
                      { key: "WEBHOOK", label: "Slack / Teams / Hook", icon: Webhook },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => {
                        setChannelType(opt.key);
                        setChannelFormError(null);
                      }}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl border text-xs font-semibold transition-all ${
                        channelType === opt.key
                          ? "bg-purple-50 dark:bg-purple-950/40 border-purple-300 dark:border-purple-700 text-purple-800 dark:text-purple-200"
                          : "bg-slate-50 dark:bg-[#1A1F2E] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                      }`}
                    >
                      <opt.icon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{opt.label}</span>
                    </button>
                  ))}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                      Channel Name
                    </label>
                    <input
                      type="text"
                      value={channelName}
                      onChange={(e) => setChannelName(e.target.value)}
                      placeholder={
                        channelType === "EMAIL"
                          ? "e.g., Personal Email"
                          : channelType === "WEB_PUSH"
                            ? "e.g., Desktop Chrome"
                            : "e.g., Slack #sell-alerts"
                      }
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                      Minimum Severity
                    </label>
                    <select
                      value={channelSeverity}
                      onChange={(e) => setChannelSeverity(e.target.value as AlertSeverity)}
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="INFO">All Alerts (INFO+)</option>
                      <option value="WARNING">Warnings &amp; Critical (WARNING+)</option>
                      <option value="CRITICAL">Critical Only (CRITICAL)</option>
                    </select>
                  </div>
                </div>

                {channelType === "EMAIL" && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                      Destination Email Address
                    </label>
                    <input
                      type="email"
                      value={channelEmail}
                      onChange={(e) => setChannelEmail(e.target.value)}
                      placeholder="you@domain.com"
                      required
                      className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                {channelType === "WEBHOOK" && (
                  <div className="space-y-3">
                    <div className="grid sm:grid-cols-3 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                          Payload Format
                        </label>
                        <select
                          value={channelWebhookProvider}
                          onChange={(e) =>
                            setChannelWebhookProvider(e.target.value as WebhookProvider)
                          }
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                        >
                          <option value="SLACK">Slack Block Kit</option>
                          <option value="TEAMS">Microsoft Teams Card</option>
                          <option value="GENERIC">Generic JSON (HMAC)</option>
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                          HTTPS Webhook URL
                        </label>
                        <input
                          type="url"
                          value={channelWebhookUrl}
                          onChange={(e) => setChannelWebhookUrl(e.target.value)}
                          placeholder="https://hooks.slack.com/services/..."
                          required
                          className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1">
                        HMAC Signing Secret (optional — auto-generated if blank)
                      </label>
                      <input
                        type="password"
                        value={channelWebhookSecret}
                        onChange={(e) => setChannelWebhookSecret(e.target.value)}
                        placeholder="Optional shared secret for X-Liquid-Signature verification"
                        className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#1A1F2E] text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}

                {channelFormError && (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>{channelFormError}</span>
                  </div>
                )}

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {channelType === "WEB_PUSH" ? "Subscribe Browser Push" : "Add Channel"}
                  </button>
                </div>
              </form>

              {/* Connected Channels List */}
              <section className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Connected Channels ({channels.length})
                  </h2>
                </div>

                {channels.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-400">
                    No notification channels configured yet. Add an email, Web Push, or webhook above.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {channels.map((chan) => (
                      <div
                        key={chan.id}
                        className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-start gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-[#1A1F2E] border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                            {chan.type === "EMAIL" ? (
                              <Mail className="w-4 h-4 text-[#7C3AED]" />
                            ) : chan.type === "WEB_PUSH" ? (
                              <Bell className="w-4 h-4 text-emerald-600" />
                            ) : (
                              <Webhook className="w-4 h-4 text-amber-600" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {chan.name}
                              </p>
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#1A1F2E] text-slate-600 dark:text-slate-300">
                                {chan.type === "WEBHOOK"
                                  ? `${chan.webhookProvider || "GENERIC"} WEBHOOK`
                                  : chan.type}
                              </span>
                              {chan.circuitOpenUntil && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">
                                  CIRCUIT OPEN
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                              {chan.type === "EMAIL"
                                ? chan.emailAddress
                                : chan.type === "WEBHOOK"
                                  ? chan.webhookUrl
                                  : "Subscribed via /sw.js Web Push"}
                            </p>
                            {chan.lastError && (
                              <p className="text-[11px] text-red-500 mt-0.5 truncate">
                                Last error: {chan.lastError}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <select
                            aria-label={`Minimum severity for ${chan.name}`}
                            value={chan.minSeverity}
                            onChange={(e) =>
                              updateChannel.mutate({
                                channelId: chan.id,
                                minSeverity: e.target.value as AlertSeverity,
                              })
                            }
                            className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#1A1F2E] text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                          >
                            <option value="INFO">INFO+</option>
                            <option value="WARNING">WARN+</option>
                            <option value="CRITICAL">CRIT</option>
                          </select>

                          <button
                            type="button"
                            onClick={() =>
                              updateChannel.mutate({
                                channelId: chan.id,
                                isEnabled: !chan.isEnabled,
                              })
                            }
                            className={`h-8 px-2.5 rounded-lg text-xs font-semibold border transition-colors ${
                              chan.isEnabled
                                ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                                : "bg-slate-100 dark:bg-[#1A1F2E] text-slate-500 border-slate-200 dark:border-slate-700"
                            }`}
                          >
                            {chan.isEnabled ? "Enabled" : "Disabled"}
                          </button>

                          <button
                            type="button"
                            disabled={testingChannelId === chan.id}
                            onClick={() => handleTestChannel(chan.id, chan.name)}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 disabled:opacity-50 transition-opacity"
                          >
                            <Send className="w-3 h-3" />
                            {testingChannelId === chan.id ? "Sending..." : "Test Delivery"}
                          </button>

                          <button
                            type="button"
                            aria-label={`Delete ${chan.name}`}
                            onClick={() => deleteChannel.mutate(chan.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Right col: Calendar Sync (.ics) */}
            <div className="space-y-4">
              <div className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 p-5 shadow-xs space-y-4">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-lg bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800 flex items-center justify-center">
                    <CalendarDays className="w-4 h-4 text-[#7C3AED]" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      Calendar Sync (.ics)
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      Apple Calendar, Google Calendar &amp; Outlook
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  Export all upcoming depreciation cliffs with your custom lead-time reminder alarms (VALARM) as a standard RFC 5545 calendar file or subscribable feed.
                </p>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleDownloadIcs}
                    className="w-full h-9 px-3 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download .ics File
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyFeedUrl}
                    className="w-full h-9 px-3 rounded-lg bg-slate-100 dark:bg-[#1A1F2E] hover:bg-slate-200 dark:hover:bg-[#23283A] text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    {copiedFeed ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        Feed URL Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy Subscribable Feed URL
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="bg-slate-50 dark:bg-[#131722] rounded-xl border border-slate-200/80 dark:border-slate-800 p-4 space-y-2">
                <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
                  Security &amp; Reliability Guardrails
                </h4>
                <ul className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1.5 list-disc pl-4">
                  <li>HTTPS-only webhooks with private/loopback/metadata SSRF blocking.</li>
                  <li>HMAC-SHA256 signatures sent via <code className="font-mono">X-Liquid-Signature</code>.</li>
                  <li>Idempotent delivery keys prevent duplicate sends across retries.</li>
                  <li>Automatic circuit breaker and expired Web Push cleanup (404/410).</li>
                </ul>
              </div>
            </div>
          </div>
        )}

        {/* ═══════════════════════════════════════════════════════════════════ */}
        {/* TAB 3: DELIVERY HISTORY AUDIT LOG                                  */}
        {/* ═══════════════════════════════════════════════════════════════════ */}
        {activeTab === "HISTORY" && (
          <section className="bg-white dark:bg-[#131722] rounded-xl border border-slate-200/90 dark:border-slate-800 shadow-xs overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#7C3AED]" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Idempotent Delivery Audit Log
                </h2>
              </div>
              <span className="text-[11px] font-mono text-slate-500">
                {deliveries.length} Recorded
              </span>
            </div>

            {deliveries.length === 0 ? (
              <div className="p-12 text-center flex flex-col items-center gap-2">
                <History className="w-8 h-8 text-slate-300" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No deliveries recorded yet
                </p>
                <p className="text-xs text-slate-400">
                  Enable a channel and click Test Delivery to verify end-to-end alert delivery.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-bold uppercase tracking-wider text-slate-400 bg-slate-50/70 dark:bg-[#0B0D13]/60">
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4">Channel</th>
                      <th className="py-3 px-4">Notification Summary</th>
                      <th className="py-3 px-4">Attempts / HTTP</th>
                      <th className="py-3 px-4">Idempotency Key</th>
                      <th className="py-3 px-4 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {deliveries.map((d) => (
                      <tr
                        key={d.id}
                        className="hover:bg-slate-50/60 dark:hover:bg-[#1A1F2E]/50 transition-colors"
                      >
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              DELIVERY_STATUS_BADGE[d.status] ?? DELIVERY_STATUS_BADGE.SKIPPED
                            }`}
                          >
                            {d.status === "DELIVERED" ? (
                              <CheckCircle className="w-3 h-3" />
                            ) : d.status === "FAILED" ? (
                              <XCircle className="w-3 h-3" />
                            ) : null}
                            {d.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">
                            {d.channelName}
                          </p>
                          <p className="text-[10px] font-mono text-slate-400">{d.channelType}</p>
                        </td>
                        <td className="py-3 px-4 max-w-xs">
                          <p className="text-slate-700 dark:text-slate-200 truncate">
                            {d.payloadSummary || "Alert notification"}
                          </p>
                          {d.errorMessage && (
                            <p className="text-[11px] text-red-500 truncate mt-0.5">
                              {d.errorMessage}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {d.attemptCount}x {d.httpStatus ? `• HTTP ${d.httpStatus}` : ""}
                        </td>
                        <td className="py-3 px-4 font-mono text-[10px] text-slate-400 max-w-[180px] truncate">
                          {d.idempotencyKey}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap text-right text-[11px] text-slate-400">
                          {new Date(d.deliveredAt ?? d.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>

      {/* Asset Inspection & Liquidation Drawer */}
      <AssetDrawer
        asset={selectedAsset}
        onClose={() => setSelectedAsset(null)}
        onSell={(id) => {
          updateStatusMutation.mutate({
            id,
            data: { status: "LIQUIDATE" },
          });
        }}
        isSelling={updateStatusMutation.isPending}
      />
    </AppLayout>
  );
}
