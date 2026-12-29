-- Add LISTED and SOLD lifecycle statuses to asset_status enum
ALTER TYPE "public"."asset_status" ADD VALUE IF NOT EXISTS 'LISTED';
--> statement-breakpoint
ALTER TYPE "public"."asset_status" ADD VALUE IF NOT EXISTS 'SOLD';
--> statement-breakpoint
-- Add nullable realized sale accounting columns to assets (money stored in integer cents)
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "sold_price" integer;
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "sold_platform" text;
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "sold_fees" integer;
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "shipping_cost" integer;
--> statement-breakpoint
ALTER TABLE "assets" ADD COLUMN IF NOT EXISTS "sold_at" timestamp with time zone;
