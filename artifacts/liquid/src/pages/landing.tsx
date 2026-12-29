// ─── Landing Page ─────────────────────────────────────────────────────────────
//
// Public-facing marketing surface at the / route.
// Distinct from AppLayout — has its own lightweight NavBar with Login/Sign Up.
// Uses Poppins for headlines, Inter for body copy.
// CTA colour: Electric Purple #9126EF (used sparingly — CTAs only).

import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { motion, AnimatePresence, type Easing } from "framer-motion";
import {
  TrendingDown,
  Bell,
  Zap,
  BarChart2,
  ShieldCheck,
  ArrowRight,
  ChevronRight,
  Menu,
  X,
} from "lucide-react";
import { SignedIn, SignedOut, SignInButton } from "@clerk/clerk-react";
import { formatCurrency, formatCurrencyWhole } from "@/lib/currency";
import { fetchConnectedFeeds } from "@/lib/marketApi";

// ─── Fade-up animation variant (reused across sections) ──────────────────────
const fadeUp = {
  hidden: { opacity: 0, y: 28 },
  show:   { opacity: 1, y: 0, transition: { duration: 0.55, ease: "easeOut" as const } },
};

const stagger = {
  hidden: {},
  show:   { transition: { staggerChildren: 0.12 } },
};

// ─── Data ─────────────────────────────────────────────────────────────────────
const VALUE_PROPS = [
  {
    kpi: "-34%",
    kpiLabel: "Year 1 curve",
    asset: "Consumer Tech",
    title: "Depreciation Velocity",
    body: "Secondary market decay models backed by eBay, Swappa, StockX, and Chrono24 adapters with explicit source and freshness tags.",
    badge: "Provenance tagged",
    badgeColor: "#7C3AED",
  },
  {
    kpi: "14d",
    kpiLabel: "Average window",
    asset: "Optimal Sell Windows",
    title: "Pre-Cliff Liquidation",
    body: "Release catalyst matching flags upcoming hardware refreshes tied directly to the assets in your portfolio before resale spreads widen.",
    badge: "Portfolio matched",
    badgeColor: "#059669",
  },
  {
    kpi: "3",
    kpiLabel: "Platform drafts",
    asset: "Exit Listing Prep",
    title: "Condition-Adjusted Exit",
    body: "Generate condition-calibrated exit listing drafts with net fee estimates for eBay, Swappa, and local marketplaces.",
    badge: "Ready to post",
    badgeColor: "#D97706",
  },
];

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Ingest",
    body: "Add high-value physical assets with catalog-assisted baseline matching or custom asset defaults.",
  },
  {
    step: "02",
    title: "Monitor",
    body: "Track portfolio valuations, category liquidity, and upcoming release catalysts matched to your holdings.",
  },
  {
    step: "03",
    title: "Alert",
    body: "Set target price floor thresholds and review triggered alerts and sell windows inside your dashboard.",
  },
  {
    step: "04",
    title: "Exit",
    body: "Mark items for liquidation and generate condition-adjusted listing drafts for external marketplaces.",
  },
];

const ASSET_CATEGORIES = [
  { label: "Electronics",    color: "#9126EF" },
  { label: "Luxury Watches", color: "#059669" },
  { label: "Sneakers",       color: "#F59E0B" },
  { label: "Designer Bags",  color: "#3B82F6" },
  { label: "Collectibles",   color: "#EF4444" },
];

const PROOF_STATS = [
  { value: formatCurrencyWhole(240), label: "est. saved per early upgrade" },
  { value: "14 days",                label: "target pre-cliff sell window" },
  { value: "4",                      label: "supported market adapters" },
];

// ─── Landing NavBar ───────────────────────────────────────────────────────────
function LandingNav() {
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <nav className="bg-white/80 backdrop-blur-md border-b border-gray-100 sticky top-0 z-40">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex items-center justify-between h-14">

          {/* Logo */}
          <Link href="/">
            <span className="font-poppins font-bold text-xl cursor-pointer select-none"
              style={{ color: "#9126EF" }}>
              Liquid
            </span>
          </Link>

          {/* Desktop CTA row */}
          <div className="hidden md:flex items-center gap-3">
            <SignedIn>
              <Link href="/dashboard">
                <button
                  className="px-4 py-2 text-sm font-bold text-white rounded-xl transition-all hover:opacity-90 active:scale-95"
                  style={{ backgroundColor: "#9126EF" }}
                >
                  Go to Dashboard
                </button>
              </Link>
            </SignedIn>
            <SignedOut>
              <Link href="/">
                <button
                  className="px-4 py-2 text-sm font-bold text-white rounded-xl transition-all hover:opacity-90 active:scale-95"
                  style={{ backgroundColor: "#9126EF" }}
                >
                  Open Terminal
                </button>
              </Link>
              <SignInButton mode="modal">
                <button className="px-4 py-2 text-sm font-semibold text-gray-600 hover:text-gray-900 transition-colors rounded-lg hover:bg-gray-50">
                  Log in
                </button>
              </SignInButton>
            </SignedOut>
          </div>

          {/* Mobile hamburger */}
          <button
            type="button"
            aria-label="Open menu"
            className="md:hidden p-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </nav>

      {/* Slide-in drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/20 backdrop-blur-sm md:hidden"
            onClick={() => setMobileOpen(false)}
          >
            <motion.div
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="absolute top-0 right-0 h-full w-full max-w-xs bg-white p-6 shadow-2xl flex flex-col gap-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <span className="font-poppins font-bold text-xl" style={{ color: "#9126EF" }}>Liquid</span>
                <button
                  type="button"
                  aria-label="Close menu"
                  className="p-2 rounded-lg text-gray-600 hover:bg-gray-100 transition-colors"
                  onClick={() => setMobileOpen(false)}
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="flex flex-col gap-3">
                <SignedIn>
                  <Link href="/dashboard" onClick={() => setMobileOpen(false)}>
                    <button
                      className="w-full px-3 py-3 text-sm font-bold text-white rounded-xl"
                      style={{ backgroundColor: "#9126EF" }}
                    >
                      Go to Dashboard
                    </button>
                  </Link>
                </SignedIn>
                <SignedOut>
                  <Link href="/" onClick={() => setMobileOpen(false)}>
                    <button
                      className="w-full px-3 py-3 text-sm font-bold text-white rounded-xl"
                      style={{ backgroundColor: "#9126EF" }}
                    >
                      Open Terminal (Instant Demo)
                    </button>
                  </Link>
                  <SignInButton mode="modal">
                    <button
                      onClick={() => setMobileOpen(false)}
                      className="w-full text-left px-3 py-3 text-sm font-semibold text-gray-700 rounded-xl hover:bg-gray-50 transition-colors"
                    >
                      Log in
                    </button>
                  </SignInButton>
                </SignedOut>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function Landing() {
  const { data: feedStatus } = useQuery({
    queryKey: ["market-feeds-summary"],
    queryFn: fetchConnectedFeeds,
    staleTime: 5 * 60 * 1000,
    retry: 0,
  });

  const activeFeeds = feedStatus?.activeFeedCount ?? 0;
  const totalAdapters = feedStatus?.totalAdapterCount ?? 4;
  const feedBadgeText =
    activeFeeds > 0
      ? `${activeFeeds} OF ${totalAdapters} MARKET FEEDS LIVE`
      : `${totalAdapters} MARKET ADAPTERS · ESTIMATED MODE`;

  return (
    <div className="min-h-[100dvh] bg-white text-gray-900 flex flex-col font-sans" style={{ fontFamily: "'Inter', sans-serif" }}>
      <LandingNav />

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden flex flex-col items-center text-center px-4 pt-20 pb-24 sm:pt-28 sm:pb-32">
        {/* Soft radial glow */}
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background:
              "radial-gradient(ellipse 80% 50% at 50% -10%, rgba(145,38,239,0.07) 0%, transparent 70%)",
          }}
        />

        {/* Animated Background Graph */}
        <motion.svg
          className="absolute inset-0 w-full h-full opacity-[0.03]"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          <motion.path
            d="M 0 50 Q 25 30, 50 50 T 100 50"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2"
            animate={{ d: ["M 0 50 Q 25 30, 50 50 T 100 50", "M 0 50 Q 25 70, 50 50 T 100 50", "M 0 50 Q 25 30, 50 50 T 100 50"] }}
            transition={{ repeat: Infinity, duration: 15, ease: "easeInOut" }}
          />
        </motion.svg>

        <motion.div
          variants={stagger}
          initial="hidden"
          animate="show"
          className="relative z-10 max-w-3xl mx-auto flex flex-col items-center gap-6"
        >
          {/* Pill badge */}
          <motion.div variants={fadeUp}>
            <span
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-full border"
              style={{ color: "#9126EF", borderColor: "rgba(145,38,239,0.25)", backgroundColor: "rgba(145,38,239,0.06)" }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
              Physical asset intelligence — now live
            </span>
          </motion.div>

          {/* Headline */}
          <motion.h1
            variants={fadeUp}
            className="font-poppins font-bold text-4xl sm:text-5xl lg:text-6xl leading-tight tracking-tight text-gray-900"
          >
            Stop letting your{" "}
            <span style={{ color: "#9126EF" }}>assets rot</span>{" "}
            in a drawer.
          </motion.h1>

          {/* Sub-headline */}
          <motion.p
            variants={fadeUp}
            className="text-lg sm:text-xl text-gray-500 max-w-xl leading-relaxed"
          >
            Liquid tracks the real-time resale value of everything worth tracking —
            and tells you <strong className="text-gray-700 font-semibold">exactly when to sell</strong> before
            the price falls off a cliff.
          </motion.p>

          {/* CTAs */}
          <motion.div variants={fadeUp} className="flex flex-col sm:flex-row items-center gap-3 w-full justify-center">
            <SignedIn>
              <Link href="/dashboard">
                <button
                  className="group flex items-center gap-2 px-7 py-3.5 rounded-2xl text-base font-bold text-white shadow-xs transition-all hover:bg-[#6D28D9] active:scale-98 bg-[#7C3AED]"
                >
                  Go to Dashboard
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </Link>
            </SignedIn>
            <SignedOut>
              <Link href="/">
                <button
                  className="group flex items-center gap-2 px-7 py-3.5 rounded-2xl text-base font-bold text-white shadow-xs transition-all hover:bg-[#6D28D9] active:scale-98 bg-[#7C3AED]"
                >
                  Launch Terminal (Instant Demo)
                  <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                </button>
              </Link>
              <SignInButton mode="modal">
                <button className="flex items-center gap-1.5 px-6 py-3.5 rounded-2xl text-base font-semibold text-gray-600 border border-gray-200 hover:border-gray-300 hover:bg-gray-50 transition-all">
                  Sign In
                  <ChevronRight className="w-4 h-4" />
                </button>
              </SignInButton>
            </SignedOut>
          </motion.div>

          {/* Social proof stats row */}
          <motion.div
            variants={fadeUp}
            className="flex flex-wrap items-center justify-center gap-6 pt-2"
          >
            {PROOF_STATS.map(({ value, label }) => (
              <div key={label} className="flex flex-col items-center">
                <span className="font-poppins font-bold text-2xl text-gray-900">{value}</span>
                <span className="text-xs text-gray-400 mt-0.5">{label}</span>
              </div>
            ))}
          </motion.div>
        </motion.div>

        {/* ── Real Product UI Preview (taste-skill authentic visual standard) ─── */}
        <motion.div
          variants={fadeUp}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true }}
          className="relative z-10 w-full max-w-5xl mx-auto mt-14 rounded-2xl border border-gray-200/80 bg-[#0B0D13] p-2.5 shadow-2xl shadow-purple-950/20 overflow-hidden"
        >
          {/* Terminal Window Header Bar */}
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/10 mb-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-amber-500/80" />
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80" />
              <span className="ml-2 font-mono text-[11px] text-gray-400">liquid.terminal // live-depreciation-engine</span>
            </div>
            <div className="flex items-center gap-3">
              <span
                data-testid="landing-feed-status-badge"
                className={`text-[10px] font-mono px-2 py-0.5 rounded border flex items-center gap-1.5 ${
                  activeFeeds > 0
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-amber-300 bg-amber-500/10 border-amber-500/20"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    activeFeeds > 0 ? "bg-emerald-400 animate-pulse" : "bg-amber-400"
                  }`}
                />
                {feedBadgeText}
              </span>
            </div>
          </div>

          {/* Real Workspace Image */}
          <div className="relative rounded-xl overflow-hidden border border-white/5 bg-black">
            <img
              src="/sample-workspace.jpg"
              alt="Liquid Terminal Workspace Interface"
              className="w-full h-auto object-cover max-h-[520px] opacity-95 hover:opacity-100 transition-opacity"
            />
            {/* Overlay Telemetry HUD */}
            <div className="absolute bottom-4 left-4 right-4 p-4 rounded-xl bg-[#0B0D13]/90 backdrop-blur-md border border-white/10 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-4">
                <div>
                  <p className="text-[10px] font-mono uppercase tracking-wider text-gray-400">Sample Monitored Portfolio (USD)</p>
                  <p className="text-xl font-mono font-bold text-white">{formatCurrency(24840)}</p>
                </div>
                <div className="h-8 w-px bg-white/10 hidden sm:block" />
                <div className="hidden sm:block">
                  <p className="text-[10px] font-mono uppercase tracking-wider text-gray-400">Active Sell Signals</p>
                  <p className="text-sm font-mono font-semibold text-amber-400">2 optimal exit windows closing</p>
                </div>
              </div>
              <Link href="/">
                <button className="px-4 py-2 rounded-lg text-xs font-mono font-bold text-white bg-[#7C3AED] hover:bg-[#6D28D9] transition-colors flex items-center gap-1.5">
                  Launch Interactive Studio →
                </button>
              </Link>
            </div>
          </div>
        </motion.div>
      </section>

      {/* ── Asset categories ticker ───────────────────────────────────────── */}
      <div className="bg-white border-b border-gray-100 py-6">
        <div className="flex flex-wrap justify-center gap-3">
          {ASSET_CATEGORIES.map(({ label }, i) => (
            <span
              key={`${label}-${i}`}
              className="inline-flex items-center gap-2 text-xs font-semibold px-4 py-2 rounded-full border bg-gray-50 text-gray-600 border-gray-200"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
              {label}
            </span>
          ))}
        </div>
      </div>

      {/* ── Value props / Architecture Matrix (taste-skill v2.5 standard) ─── */}
      <section className="max-w-7xl mx-auto w-full px-6 py-20 sm:py-28 border-t border-gray-100">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-12 gap-6">
          <div>
            <p className="text-xs font-mono uppercase tracking-widest text-[#7C3AED] font-semibold">Engine Mechanics</p>
            <h2 className="font-poppins font-bold text-3xl sm:text-4xl text-gray-900 mt-2 tracking-tight">
              Physical inventory priced like liquid financial markets.
            </h2>
          </div>
          <p className="text-sm text-gray-500 max-w-sm font-sans leading-relaxed">
            Pluggable adapters for eBay, Swappa, StockX, and Chrono24 with response caching and clearly badged estimated fallbacks.
          </p>
        </div>

        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, amount: 0.2 }}
          className="grid grid-cols-1 md:grid-cols-3 gap-6"
        >
          {VALUE_PROPS.map(({ kpi, kpiLabel, asset, title, body, badge, badgeColor }) => (
            <motion.div
              key={title}
              variants={fadeUp}
              className="bg-white rounded-2xl p-7 border border-gray-200/80 flex flex-col justify-between hover:border-gray-300 transition-all duration-200 hover:shadow-xs group"
            >
              <div>
                <div className="flex items-center justify-between pb-6 border-b border-gray-100">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-gray-500 font-medium">{asset}</span>
                  <span
                    className="text-[10px] font-mono uppercase tracking-wider font-semibold px-2 py-0.5 rounded-full"
                    style={{ color: badgeColor, backgroundColor: `${badgeColor}12` }}
                  >
                    {badge}
                  </span>
                </div>

                <div className="py-6 flex items-baseline gap-2">
                  <span className="font-mono text-4xl sm:text-5xl font-bold tracking-tight text-gray-900 group-hover:text-[#7C3AED] transition-colors">
                    {kpi}
                  </span>
                  <span className="text-xs text-gray-400 font-mono">{kpiLabel}</span>
                </div>

                <h3 className="font-poppins font-semibold text-lg text-gray-900 mb-2">{title}</h3>
                <p className="text-gray-600 leading-relaxed text-sm font-sans">{body}</p>
              </div>

              <div className="mt-8 pt-4 border-t border-gray-50 flex items-center justify-between text-xs text-gray-400 font-mono">
                <span>Catalog-assisted entry</span>
                <span className="text-[#7C3AED]">Source-tagged →</span>
              </div>
            </motion.div>
          ))}
        </motion.div>
      </section>

      {/* ── How it works ──────────────────────────────────────────────────── */}
      <section className="bg-gray-50 border-y border-gray-100 py-24 sm:py-32">
        <div className="max-w-7xl mx-auto w-full px-6">
          <motion.div
            variants={stagger}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.2 }}
            className="flex flex-col gap-16"
          >
            {/* Section header */}
            <motion.div variants={fadeUp} className="text-center max-w-xl mx-auto">
              <span className="text-sm font-semibold uppercase tracking-widest text-amber-600">The loop</span>
              <h2 className="font-poppins font-bold text-4xl sm:text-5xl text-gray-900 mt-4">
                How Liquid works
              </h2>
              <p className="text-gray-600 mt-4 text-lg">
                Four steps. Zero guesswork. Maximum recovery on every asset you own.
              </p>
            </motion.div>

            {/* Steps */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
              {HOW_IT_WORKS.map(({ step, title, body }, idx) => (
                <motion.div
                  key={step}
                  variants={fadeUp}
                  className="relative bg-white rounded-3xl p-8 border border-gray-100 flex flex-col gap-4 shadow-sm"
                >
                  <span
                    className="font-poppins font-bold text-4xl"
                    style={{ color: "rgba(245,158,11,0.2)" }}
                  >
                    {step}
                  </span>
                  <div>
                    <h3 className="font-poppins font-semibold text-lg text-gray-900 mb-2">{title}</h3>
                    <p className="text-sm text-gray-600 leading-relaxed">{body}</p>
                  </div>
                </motion.div>
              ))}
            </div>
          </motion.div>
        </div>
      </section>

      {/* ── What Liquid tracks ────────────────────────────────────────────── */}
      <section className="max-w-7xl mx-auto w-full px-6 py-24 sm:py-32">
        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, amount: 0.2 }}
          className="grid grid-cols-1 lg:grid-cols-2 gap-16 items-center"
        >
          {/* Left: copy */}
          <motion.div variants={fadeUp} className="flex flex-col gap-8">
            <div>
              <span className="text-sm font-semibold uppercase tracking-widest text-amber-600">Track everything worth tracking</span>
              <h2 className="font-poppins font-bold text-4xl sm:text-5xl text-gray-900 mt-4 leading-tight">
                Not everything you own.<br />
                <span className="text-amber-500">Everything with a market.</span>
              </h2>
            </div>
            <p className="text-gray-600 text-lg leading-relaxed">
              Liquid only makes sense for assets with real secondary market pricing.
              If there's an eBay sold listing, a StockX chart, or a Chrono24 reference price —
              Liquid can track it, value it, and tell you when to move.
            </p>
            <ul className="flex flex-col gap-5">
              {[
                { label: "Consumer electronics", sub: "iPhones, MacBooks, GPUs" },
                { label: "Luxury watches",        sub: "Rolex, AP, Patek — model-specific curves" },
                { label: "Sneakers",              sub: "Hype-cycle decay modelling" },
                { label: "Designer bags",         sub: "Hermès, LV, Chanel — appreciation aware" },
                { label: "Collectibles",          sub: "Cards, comics, limited editions" },
              ].map(({ label, sub }) => (
                <li key={label} className="flex items-start gap-4">
                  <div className="mt-1 w-6 h-6 rounded-full flex items-center justify-center shrink-0 bg-amber-50">
                    <ShieldCheck className="w-4 h-4 text-amber-500" />
                  </div>
                  <div>
                    <p className="text-base font-semibold text-gray-900">{label}</p>
                    <p className="text-sm text-gray-500">{sub}</p>
                  </div>
                </li>
              ))}
            </ul>
          </motion.div>

          {/* Right: mock portfolio card */}
          <motion.div variants={fadeUp} className="relative">
            <div
              className="rounded-3xl border border-gray-100 bg-white p-6 flex flex-col gap-5"
              style={{ boxShadow: "0 8px 40px rgba(0,0,0,0.07)" }}
            >
              {/* Header */}
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wider">Sample Portfolio Value</p>
                  <p className="font-poppins font-bold text-3xl text-gray-900 mt-0.5">{formatCurrencyWhole(24840)}</p>
                </div>
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold" style={{ backgroundColor: "rgba(5,150,105,0.1)", color: "#059669" }}>
                  <BarChart2 className="w-3.5 h-3.5" />
                  +{formatCurrencyWhole(1240)} protected
                </div>
              </div>
              {/* Asset rows with authentic imagery */}
              {[
                { 
                  name: "iPhone 15 Pro Max", 
                  category: "Electronics",
                  img: "https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=120&q=80",
                  tag: "Sell now", 
                  tagColor: "#059669", 
                  tagBg: "#ECFDF5", 
                  value: formatCurrencyWhole(840), 
                  pct: "-12%", 
                  pctColor: "#DC2626" 
                },
                { 
                  name: "Rolex Submariner Date", 
                  category: "Luxury Horology",
                  img: "https://images.unsplash.com/photo-1522335789203-aabd1fc54bc9?auto=format&fit=crop&w=120&q=80",
                  tag: "Planned hold", 
                  tagColor: "#475569", 
                  tagBg: "#F1F5F9", 
                  value: formatCurrencyWhole(9200), 
                  pct: "+4%", 
                  pctColor: "#059669" 
                },
                { 
                  name: "Air Jordan 1 Retro OG", 
                  category: "Sneakers",
                  img: "https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=120&q=80",
                  tag: "Urgent cliff", 
                  tagColor: "#D97706", 
                  tagBg: "#FFFBEB", 
                  value: formatCurrencyWhole(620), 
                  pct: "-8%", 
                  pctColor: "#DC2626" 
                },
              ].map(({ name, category, img, tag, tagColor, tagBg, value, pct, pctColor }) => (
                <div key={name} className="flex items-center justify-between p-3 rounded-xl border border-gray-100 hover:border-gray-200 transition-colors bg-white">
                  <div className="flex items-center gap-3">
                    <img
                      src={img}
                      alt={name}
                      className="w-11 h-11 rounded-lg object-cover border border-gray-100 shrink-0"
                    />
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{name}</p>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span className="text-[10px] text-gray-400 font-mono">{category}</span>
                        <span className="text-[10px] font-bold px-2 py-0.2 rounded-full inline-block" style={{ color: tagColor, backgroundColor: tagBg }}>
                          {tag}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-mono font-bold text-gray-900">{value}</p>
                    <p className="text-xs font-mono font-semibold" style={{ color: pctColor }}>{pct}</p>
                  </div>
                </div>
              ))}
              {/* CTA inside card */}
              <Link href="/dashboard">
                <button
                  className="w-full py-3 rounded-xl text-sm font-bold text-white transition-all hover:opacity-90"
                  style={{ backgroundColor: "#9126EF" }}
                >
                  Track your portfolio →
                </button>
              </Link>
            </div>

            {/* Floating alert badge */}
            <div
              className="absolute -top-4 -right-4 bg-white border border-amber-200 rounded-2xl px-4 py-3 shadow-md flex items-center gap-2.5"
            >
              <Bell className="w-4 h-4 text-amber-500 shrink-0" />
              <div>
                <p className="text-xs font-bold text-gray-900">Sell window open</p>
                <p className="text-[10px] text-gray-400">iPhone 15 Pro · 14 days left</p>
              </div>
            </div>
          </motion.div>
        </motion.div>
      </section>

      {/* ── FAQ ───────────────────────────────────────────────────────────── */}
      <section className="bg-white py-20 sm:py-28 px-4">
        <div className="max-w-3xl mx-auto w-full">
          <motion.h2
            variants={fadeUp}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true }}
            className="font-poppins font-bold text-3xl sm:text-4xl text-gray-900 text-center mb-12"
          >
            Frequently Asked Questions
          </motion.h2>
          <motion.div
            variants={stagger}
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, amount: 0.2 }}
            className="flex flex-col gap-6"
          >
            {[
              {
                q: "How does Liquid track asset depreciation?",
                a: "Liquid supports pluggable secondary-market adapters for eBay, Swappa, StockX, and Chrono24 with response caching. Whenever live feeds are unavailable, valuations and demand scores degrade gracefully to clearly badged estimated baselines."
              },
              {
                q: "Is Liquid free to use?",
                a: "Yes, Liquid is free forever for tracking all supported consumer electronics. Premium features for luxury goods and advanced analytics are available on our Pro plan."
              },
              {
                q: "How do price alerts and release catalysts work?",
                a: "You can set target price floor thresholds on any tracked asset and monitor triggered alerts alongside upcoming hardware release catalysts matched to your holdings directly inside the Liquid dashboard and Alerts view."
              }
            ].map(({ q, a }) => (
              <motion.div
                key={q}
                variants={fadeUp}
                className="bg-gray-50 rounded-2xl p-6 border border-gray-100"
              >
                <h3 className="font-poppins font-semibold text-gray-900 mb-2">{q}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{a}</p>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ── Final CTA ─────────────────────────────────────────────────────── */}
      <section className="py-20 sm:py-28 px-4">
        <motion.div
          variants={stagger}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true, amount: 0.3 }}
          className="max-w-2xl mx-auto text-center flex flex-col items-center gap-6"
        >
          <motion.h2
            variants={fadeUp}
            className="font-poppins font-bold text-3xl sm:text-4xl text-gray-900 leading-tight"
          >
            Your assets are depreciating<br />
            <span style={{ color: "#9126EF" }}>right now.</span>
          </motion.h2>
          <motion.p variants={fadeUp} className="text-gray-500 text-base">
            Every day you don't track them is money you can't recover.
            Liquid is free to start — no credit card required.
          </motion.p>
          <motion.div variants={fadeUp}>
            <Link href="/dashboard">
              <button
                className="group flex items-center gap-2 px-8 py-4 rounded-2xl text-base font-bold text-white transition-all bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-98 shadow-xs"
              >
                Start Tracking Your Net Worth
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </button>
            </Link>
          </motion.div>
          <motion.p variants={fadeUp} className="text-xs text-gray-400">
            Free forever on electronics. No signup friction.
          </motion.p>
        </motion.div>
      </section>

      {/* ── Footer ────────────────────────────────────────────────────────── */}
      <footer className="border-t border-gray-100 py-8 px-4">
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="font-poppins font-bold text-lg" style={{ color: "#9126EF" }}>Liquid</span>
          <p className="text-xs text-gray-400">
            Market estimates only. Liquid does not provide financial advice. Final valuations subject to platform verification.
          </p>
          <div className="flex gap-4">
            <Link href="/dashboard"><span className="text-xs text-gray-400 hover:text-gray-600 transition-colors cursor-pointer">Dashboard</span></Link>
            <Link href="/alerts"><span className="text-xs text-gray-400 hover:text-gray-600 transition-colors cursor-pointer">Alerts</span></Link>
          </div>
        </div>
      </footer>

    </div>
  );
}
