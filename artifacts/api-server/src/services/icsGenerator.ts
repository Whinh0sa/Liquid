// ─── RFC 5545 .ics Calendar Export & Tokenized Feed Service ──────────────────
//
// Generates standards-compliant iCalendar (.ics) feeds for upcoming asset
// depreciation cliffs and user-configured lead-time reminders, plus HMAC-signed
// feed tokens so calendar clients (Apple Calendar, Google Calendar, Outlook)
// can subscribe without interactive Clerk authentication.

import crypto from "node:crypto";

export interface CalendarAssetInput {
  id: string;
  model: string;
  category: string;
  currentEstimatedValue: number; // cents
  projectedDrop: number; // cents
  cliffDate: Date;
  cliffReason: string | null;
  status: string;
}

export interface CalendarRuleInput {
  id: string;
  assetId: string;
  ruleType: "PRICE_FLOOR" | "CLIFF_LEAD_DAYS";
  leadDays: number | null;
  targetPrice: number | null;
  isActive: boolean;
}

function getCalendarSecret(): string {
  return (
    process.env.CALENDAR_FEED_SECRET ||
    process.env.CLERK_SECRET_KEY ||
    "liquid-dev-calendar-feed-secret"
  );
}

/**
 * Generates an HMAC-signed token encoding userId for subscribable .ics feeds.
 * Format: base64url(userId).hmacHex
 */
export function createCalendarFeedToken(userId: string): string {
  const payload = Buffer.from(userId, "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", getCalendarSecret())
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

/**
 * Verifies a calendar feed token and returns the embedded userId, or null if invalid.
 */
export function verifyCalendarFeedToken(token: string): string | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;

  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac("sha256", getCalendarSecret())
    .update(payload)
    .digest("base64url");

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const userId = Buffer.from(payload, "base64url").toString("utf8");
    return userId.length > 0 ? userId : null;
  } catch {
    return null;
  }
}

/** Escapes text values per RFC 5545 Section 3.3.11. */
function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

/** Formats a Date as UTC YYYYMMDDTHHMMSSZ. */
function formatUtcTimestamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}T` +
    `${pad(date.getUTCHours())}` +
    `${pad(date.getUTCMinutes())}` +
    `${pad(date.getUTCSeconds())}Z`
  );
}

/** Formats a Date as all-day DATE value YYYYMMDD. */
function formatAllDayDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}` +
    `${pad(date.getUTCMonth() + 1)}` +
    `${pad(date.getUTCDate())}`
  );
}

function formatDollars(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

/**
 * Generates an RFC 5545 iCalendar string containing upcoming asset depreciation
 * cliff events and custom lead-time reminder alarms.
 */
export function generateIcsCalendar(
  assetsList: CalendarAssetInput[],
  rulesList: CalendarRuleInput[] = [],
  options: { calendarName?: string; now?: Date } = {},
): string {
  const now = options.now ?? new Date();
  const dtStamp = formatUtcTimestamp(now);
  const calName = options.calendarName ?? "Liquid Sell Windows & Cliff Alerts";

  const rulesByAsset = new Map<string, CalendarRuleInput[]>();
  for (const rule of rulesList) {
    if (!rule.isActive) continue;
    const list = rulesByAsset.get(rule.assetId) ?? [];
    list.push(rule);
    rulesByAsset.set(rule.assetId, list);
  }

  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Liquid//Multi-Channel Alert Engine//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calName)}`,
    "X-WR-TIMEZONE:UTC",
  ];

  const activeAssets = assetsList.filter(
    (a) => a.status !== "LIQUIDATE" && a.status !== "IN_TRANSIT",
  );

  for (const asset of activeAssets) {
    const cliffStart = new Date(asset.cliffDate);
    const cliffEnd = new Date(cliffStart.getTime() + 86_400_000);
    const assetRules = rulesByAsset.get(asset.id) ?? [];
    const leadDayRules = assetRules.filter(
      (r) => r.ruleType === "CLIFF_LEAD_DAYS" && typeof r.leadDays === "number" && r.leadDays > 0,
    );

    const summary = `Sell Window Cliff: ${asset.model}`;
    const reason = asset.cliffReason ?? "Projected depreciation cliff";
    const descriptionParts = [
      `Asset: ${asset.model} (${asset.category})`,
      `Current Value: ${formatDollars(asset.currentEstimatedValue)}`,
      `Projected Drop: -${formatDollars(asset.projectedDrop)}`,
      `Catalyst: ${reason}`,
    ];
    if (leadDayRules.length > 0) {
      descriptionParts.push(
        `Configured Lead-Time Reminders: ${leadDayRules.map((r) => `${r.leadDays}d`).join(", ")} before cliff`,
      );
    }

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:liquid-cliff-${asset.id}@liquid.app`);
    lines.push(`DTSTAMP:${dtStamp}`);
    lines.push(`DTSTART;VALUE=DATE:${formatAllDayDate(cliffStart)}`);
    lines.push(`DTEND;VALUE=DATE:${formatAllDayDate(cliffEnd)}`);
    lines.push(`SUMMARY:${escapeIcsText(summary)}`);
    lines.push(`DESCRIPTION:${escapeIcsText(descriptionParts.join("\n"))}`);
    lines.push(`CATEGORIES:${escapeIcsText(asset.category)}`);

    // Add VALARM entries for each configured lead-time rule (default 14d if none configured)
    const alarmDays =
      leadDayRules.length > 0
        ? Array.from(new Set(leadDayRules.map((r) => r.leadDays as number))).sort((a, b) => b - a)
        : [14];

    for (const days of alarmDays) {
      lines.push("BEGIN:VALARM");
      lines.push("ACTION:DISPLAY");
      lines.push(`TRIGGER:-P${days}D`);
      lines.push(
        `DESCRIPTION:${escapeIcsText(`${asset.model} cliff in ${days} days (-${formatDollars(asset.projectedDrop)} projected drop)`)}`,
      );
      lines.push("END:VALARM");
    }

    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join("\r\n")}\r\n`;
}
