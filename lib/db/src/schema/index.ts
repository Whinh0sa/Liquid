// ─── Liquid — Production Database Schema ─────────────────────────────────────
//
// Dialect:  PostgreSQL (via drizzle-orm/pg-core)
// ORM:      Drizzle ORM
// Zod:      drizzle-zod (strict insert / select schemas auto-derived from tables)
//
// Tables:
//   users         — platform accounts
//   assets        — physical items tracked in a user's portfolio
//   price_alerts  — per-asset price-floor notifications
//
// Relations:
//   users    1 ──< assets       (one user → many assets)
//   assets   1 ──< price_alerts (one asset → many alerts)
//
// ─────────────────────────────────────────────────────────────────────────────

import {
  pgTable,
  pgEnum,
  uuid,
  text,
  integer,
  boolean,
  timestamp,
  index,
  uniqueIndex,
  foreignKey,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod/v4";

// ─── Enums ───────────────────────────────────────────────────────────────────

/**
 * High-level asset categories.
 * TECH   — electronics, hardware, peripherals
 * FASHION — clothing, watches, accessories
 */
export const assetCategoryEnum = pgEnum("asset_category", [
  "TECH",
  "FASHION",
  "AUDIO",
  "CAMERA",
  "GAMING",
  "WATCH",
  "SNEAKER",
  "OTHER",
]);

/**
 * Lifecycle / urgency status of an asset.
 * Mirrors the client-side AssetStatus values in @workspace/api-zod.
 *
 * HOLD            — monitoring, no action required yet
 * ACTION_REQUIRED — approaching cliff; user should plan to sell
 * LIQUIDATE       — sale order placed
 * IN_TRANSIT      — item shipped / sale confirmed
 */
export const assetStatusEnum = pgEnum("asset_status", [
  "HOLD",
  "ACTION_REQUIRED",
  "LIQUIDATE",
  "IN_TRANSIT",
]);

/**
 * Type of alert rule trigger.
 * PRICE_FLOOR     — triggers when currentEstimatedValue <= targetPrice
 * CLIFF_LEAD_DAYS — triggers when daysAway <= leadDays before cliffDate
 */
export const alertRuleTypeEnum = pgEnum("alert_rule_type", [
  "PRICE_FLOOR",
  "CLIFF_LEAD_DAYS",
]);

/**
 * Alert severity level used for per-channel filtering and UI badges.
 */
export const alertSeverityEnum = pgEnum("alert_severity", [
  "INFO",
  "WARNING",
  "CRITICAL",
]);

/**
 * Supported external notification channels.
 * MOBILE_PUSH is reserved for future native iOS/Android token registration.
 */
export const notificationChannelTypeEnum = pgEnum("notification_channel_type", [
  "EMAIL",
  "WEB_PUSH",
  "WEBHOOK",
  "MOBILE_PUSH",
]);

/**
 * Audit status for an individual alert delivery attempt.
 */
export const alertDeliveryStatusEnum = pgEnum("alert_delivery_status", [
  "PENDING",
  "DELIVERED",
  "FAILED",
  "SKIPPED",
]);

// ─── Table: users ─────────────────────────────────────────────────────────────

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    /**
     * Clerk's user ID (e.g. "user_2abc...").
     * This is the primary link between Clerk JWTs and the database.
     * Set on first authenticated request (auto-provisioned).
     */
    clerkUserId: text("clerk_user_id").notNull(),

    /** Unique login email — sourced from Clerk on provisioning. */
    email: text("email").notNull(),

    /** Display name shown in the UI — sourced from Clerk. */
    displayName: text("display_name"),

    /** UTC timestamp when the account was created. */
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),

    /** UTC timestamp of the most recent request from this user. */
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  },
  (table) => [
    // The primary lookup index — used on every authenticated request.
    uniqueIndex("users_clerk_user_id_idx").on(table.clerkUserId),
    // Secondary index for email-based lookups.
    uniqueIndex("users_email_idx").on(table.email),
  ],
);

// ─── Table: assets ────────────────────────────────────────────────────────────

export const assets = pgTable(
  "assets",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    /** Owner of this asset — references users.id. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    // ── Classification ────────────────────────────────────────────────────
    category: assetCategoryEnum("category").notNull().default("TECH"),

    /** Brand / manufacturer e.g. "Apple", "Sony". */
    make: text("make").notNull(),

    /** Specific product model e.g. "iPhone 14 Pro". */
    model: text("model").notNull(),

    /**
     * Storage / size variant for electronics (e.g. "256GB").
     * Optional — not all categories need this field.
     */
    storageCapacity: text("storage_capacity"),

    // ── Pricing (all values stored in cents to avoid floating-point drift) ──
    /** Original purchase price in cents. */
    purchasePrice: integer("purchase_price").notNull(),

    /** Current estimated resale value in cents. */
    currentEstimatedValue: integer("current_estimated_value").notNull(),

    /**
     * Projected value drop at the depreciation cliff, in cents.
     * Used by computeSellWindow() to calculate urgency.
     */
    projectedDrop: integer("projected_drop").notNull().default(0),

    // ── Depreciation Cliff ────────────────────────────────────────────────
    /**
     * UTC date/time of the expected depreciation cliff.
     * The sell-window algorithm derives daysAway from this field at runtime.
     */
    cliffDate: timestamp("cliff_date", { withTimezone: true }).notNull(),

    /**
     * Human-readable reason for the cliff e.g. "Apple Fall Keynote Expected".
     * Displayed verbatim in the UI.
     */
    cliffReason: text("cliff_reason"),

    // ── Lifecycle Status ──────────────────────────────────────────────────
    status: assetStatusEnum("status").notNull().default("HOLD"),

    // ── Audit ─────────────────────────────────────────────────────────────
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),

    /** Soft-deletion timestamp. When set, the asset is treated as removed. */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (table) => [
    // Fast portfolio queries for a single user.
    index("assets_user_id_idx").on(table.userId),

    // Fast range queries across all users approaching their cliff.
    // Used by scheduled jobs to surface urgent assets.
    index("assets_cliff_date_idx").on(table.cliffDate),

    // Composite index for the most common dashboard query:
    // "give me all HOLD assets for user X ordered by cliff".
    index("assets_user_status_cliff_idx").on(
      table.userId,
      table.status,
      table.cliffDate,
    ),
  ],
);

// ─── Table: price_alerts ─────────────────────────────────────────────────────

export const priceAlerts = pgTable(
  "price_alerts",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    /** The asset this alert belongs to — references assets.id. */
    assetId: uuid("asset_id")
      .notNull()
      .references(() => assets.id, { onDelete: "cascade" }),

    /**
     * Trigger type: PRICE_FLOOR (valuation floor) or CLIFF_LEAD_DAYS (days before cliffDate).
     */
    ruleType: alertRuleTypeEnum("rule_type").notNull().default("PRICE_FLOOR"),

    /**
     * Floor price in cents (used when ruleType === "PRICE_FLOOR").
     * The alert fires when currentEstimatedValue drops to or below this threshold.
     */
    targetPrice: integer("target_price"),

    /**
     * Custom lead-time in days before cliffDate (used when ruleType === "CLIFF_LEAD_DAYS").
     * E.g. 30, 21, 14, or 7 days before the asset's depreciation cliff.
     */
    leadDays: integer("lead_days"),

    /** Alert severity used for channel routing and UI display. */
    severity: alertSeverityEnum("severity").notNull().default("WARNING"),

    /** Optional user-defined label/note for the rule. */
    label: text("label"),

    /** True while the alert is monitoring. False once dismissed or paused. */
    isActive: boolean("is_active").notNull().default(true),

    /**
     * UTC timestamp when the alert condition was first met.
     * Null until the alert triggers.
     */
    triggeredAt: timestamp("triggered_at", { withTimezone: true }),

    /**
     * UTC timestamp when the user dismissed this alert in-app.
     */
    dismissedAt: timestamp("dismissed_at", { withTimezone: true }),

    // ── Audit ─────────────────────────────────────────────────────────────
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    // Fast lookup of all alerts for a given asset.
    index("price_alerts_asset_id_idx").on(table.assetId),

    // Efficient polling: find all active alerts that haven't triggered yet.
    index("price_alerts_active_idx").on(table.isActive),

    // Filter by rule type (PRICE_FLOOR vs CLIFF_LEAD_DAYS).
    index("price_alerts_rule_type_idx").on(table.ruleType),
  ],
);

// ─── Table: notification_channels ────────────────────────────────────────────

export const notificationChannels = pgTable(
  "notification_channels",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    /** Owner of this notification channel — references users.id. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** Channel transport type: EMAIL, WEB_PUSH, WEBHOOK, or MOBILE_PUSH. */
    type: notificationChannelTypeEnum("type").notNull(),

    /** Human-readable name (e.g. "Work Email", "Slack #alerts", "Chrome Desktop"). */
    name: text("name").notNull(),

    /** Whether this channel is enabled for alert dispatch. */
    isEnabled: boolean("is_enabled").notNull().default(true),

    /** Minimum alert severity routed to this channel. */
    minSeverity: alertSeverityEnum("min_severity").notNull().default("INFO"),

    /** Destination email address (when type === "EMAIL"). */
    emailAddress: text("email_address"),

    /** HTTPS webhook endpoint URL (when type === "WEBHOOK"). */
    webhookUrl: text("webhook_url"),

    /** Shared HMAC-SHA256 secret used to sign webhook payloads. */
    webhookSecret: text("webhook_secret"),

    /** Webhook payload format: "GENERIC" | "SLACK" | "TEAMS". */
    webhookProvider: text("webhook_provider"),

    /**
     * Serialized Web Push PushSubscription JSON ({ endpoint, keys: { p256dh, auth } })
     * or future native mobile push device token JSON.
     */
    pushSubscriptionJson: text("push_subscription_json"),

    /** Consecutive delivery failure count used for automatic circuit breaking. */
    consecutiveFailures: integer("consecutive_failures").notNull().default(0),

    /** When set to a future timestamp, deliveries are skipped until cooldown expires. */
    circuitOpenUntil: timestamp("circuit_open_until", { withTimezone: true }),

    /** Last successful delivery timestamp. */
    lastSuccessAt: timestamp("last_success_at", { withTimezone: true }),

    /** Most recent error message from a failed delivery attempt. */
    lastError: text("last_error"),

    // ── Audit ─────────────────────────────────────────────────────────────
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("notification_channels_user_id_idx").on(table.userId),
    index("notification_channels_user_type_idx").on(table.userId, table.type),
  ],
);

// ─── Table: alert_deliveries ─────────────────────────────────────────────────

export const alertDeliveries = pgTable(
  "alert_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),

    /** Owner of the delivery audit record — references users.id. */
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),

    /** Alert rule that triggered this delivery (null for manual channel test pings). */
    alertRuleId: uuid("alert_rule_id").references(() => priceAlerts.id, {
      onDelete: "set null",
    }),

    /** Channel targeted by this delivery attempt. */
    channelId: uuid("channel_id")
      .notNull()
      .references(() => notificationChannels.id, { onDelete: "cascade" }),

    /**
     * Deterministic idempotency key (rule ID, channel ID, trigger window)
     * preventing duplicate alert sends during retries or concurrent evaluations.
     */
    idempotencyKey: text("idempotency_key").notNull(),

    /** Final or current delivery status. */
    status: alertDeliveryStatusEnum("status").notNull().default("PENDING"),

    /** Number of delivery attempts executed (including retries). */
    attemptCount: integer("attempt_count").notNull().default(0),

    /** HTTP status code returned by the downstream provider, if applicable. */
    httpStatus: integer("http_status"),

    /** Error message recorded on failure or skip. */
    errorMessage: text("error_message"),

    /** Short human-readable summary of the dispatched notification. */
    payloadSummary: text("payload_summary"),

    /** UTC timestamp when the notification was successfully delivered. */
    deliveredAt: timestamp("delivered_at", { withTimezone: true }),

    // ── Audit ─────────────────────────────────────────────────────────────
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),

    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    uniqueIndex("alert_deliveries_idempotency_key_idx").on(table.idempotencyKey),
    index("alert_deliveries_user_id_idx").on(table.userId),
    index("alert_deliveries_channel_id_idx").on(table.channelId),
  ],
);

// ─── Relations ────────────────────────────────────────────────────────────────

export const usersRelations = relations(users, ({ many }) => ({
  /** All assets in this user's portfolio. */
  assets: many(assets),
  /** All notification channels configured by this user. */
  notificationChannels: many(notificationChannels),
  /** All alert delivery audit entries for this user. */
  alertDeliveries: many(alertDeliveries),
}));

export const assetsRelations = relations(assets, ({ one, many }) => ({
  /** The account that owns this asset. */
  user: one(users, {
    fields: [assets.userId],
    references: [users.id],
  }),

  /** All price-floor and cliff lead-time alerts configured for this asset. */
  priceAlerts: many(priceAlerts),
}));

export const priceAlertsRelations = relations(priceAlerts, ({ one, many }) => ({
  /** The asset this alert monitors. */
  asset: one(assets, {
    fields: [priceAlerts.assetId],
    references: [assets.id],
  }),
  /** Delivery audit entries triggered by this rule. */
  deliveries: many(alertDeliveries),
}));

export const notificationChannelsRelations = relations(
  notificationChannels,
  ({ one, many }) => ({
    user: one(users, {
      fields: [notificationChannels.userId],
      references: [users.id],
    }),
    deliveries: many(alertDeliveries),
  }),
);

export const alertDeliveriesRelations = relations(alertDeliveries, ({ one }) => ({
  user: one(users, {
    fields: [alertDeliveries.userId],
    references: [users.id],
  }),
  alertRule: one(priceAlerts, {
    fields: [alertDeliveries.alertRuleId],
    references: [priceAlerts.id],
  }),
  channel: one(notificationChannels, {
    fields: [alertDeliveries.channelId],
    references: [notificationChannels.id],
  }),
}));

// ─── Zod Schemas (drizzle-zod) ────────────────────────────────────────────────
//
// Insert schemas:  strip DB-generated fields (id, createdAt, updatedAt).
//                  Used for API request body validation.
//
// Select schemas:  full row shape returned from a SELECT.
//                  Used for API response typing and frontend contracts.
//

// — users —
export const insertUserSchema = createInsertSchema(users, {
  clerkUserId: (s) => s.min(1).max(255),
  email: (s) => s.email(),
  displayName: (s) => s.max(120).optional(),
}).omit({ id: true, createdAt: true, lastSeenAt: true });

export const selectUserSchema = createSelectSchema(users);

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = z.infer<typeof selectUserSchema>;

// — assets —
export const insertAssetSchema = createInsertSchema(assets, {
  make: (s) => s.min(1).max(80),
  model: (s) => s.min(1).max(120),
  storageCapacity: (s) => s.max(40).optional(),
  cliffReason: (s) => s.max(255).optional(),
  purchasePrice: (s) => s.int().positive(),
  currentEstimatedValue: (s) => s.int().positive(),
  projectedDrop: (s) => s.int().nonnegative(),
}).omit({ id: true, createdAt: true, updatedAt: true });

export const selectAssetSchema = createSelectSchema(assets);

export type InsertAsset = z.infer<typeof insertAssetSchema>;
export type Asset = z.infer<typeof selectAssetSchema>;

// — price_alerts —
export const insertPriceAlertSchema = createInsertSchema(priceAlerts, {
  targetPrice: (s) => s.int().positive().nullable().optional(),
  leadDays: (s) => s.int().min(1).max(365).nullable().optional(),
  label: (s) => s.max(160).nullable().optional(),
}).omit({ id: true, createdAt: true, updatedAt: true, triggeredAt: true, dismissedAt: true });

export const selectPriceAlertSchema = createSelectSchema(priceAlerts);

export type InsertPriceAlert = z.infer<typeof insertPriceAlertSchema>;
export type PriceAlert = z.infer<typeof selectPriceAlertSchema>;

// — notification_channels —
export const insertNotificationChannelSchema = createInsertSchema(notificationChannels, {
  name: (s) => s.min(1).max(120),
  emailAddress: (s) => s.email().nullable().optional(),
  webhookUrl: (s) => s.url().nullable().optional(),
  webhookProvider: (s) => s.max(40).nullable().optional(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  consecutiveFailures: true,
  circuitOpenUntil: true,
  lastSuccessAt: true,
  lastError: true,
});

export const selectNotificationChannelSchema = createSelectSchema(notificationChannels);

export type InsertNotificationChannel = z.infer<typeof insertNotificationChannelSchema>;
export type NotificationChannel = z.infer<typeof selectNotificationChannelSchema>;

// — alert_deliveries —
export const insertAlertDeliverySchema = createInsertSchema(alertDeliveries, {
  idempotencyKey: (s) => s.min(1).max(255),
}).omit({ id: true, createdAt: true, updatedAt: true });

export const selectAlertDeliverySchema = createSelectSchema(alertDeliveries);

export type InsertAlertDelivery = z.infer<typeof insertAlertDeliverySchema>;
export type AlertDelivery = z.infer<typeof selectAlertDeliverySchema>;

// ─── Convenience re-exports ───────────────────────────────────────────────────
// Allow consumers to import enum value sets for validation / mapping.

export type AssetCategory = (typeof assetCategoryEnum.enumValues)[number];
export type AssetStatus = (typeof assetStatusEnum.enumValues)[number];
export type AlertRuleType = (typeof alertRuleTypeEnum.enumValues)[number];
export type AlertSeverity = (typeof alertSeverityEnum.enumValues)[number];
export type NotificationChannelType = (typeof notificationChannelTypeEnum.enumValues)[number];
export type AlertDeliveryStatus = (typeof alertDeliveryStatusEnum.enumValues)[number];