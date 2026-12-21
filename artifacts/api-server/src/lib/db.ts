// ─── Database Singleton ───────────────────────────────────────────────────────
//
// A single pg.Pool + Drizzle instance shared across all route handlers.
// Importing from this module guarantees only one connection pool is created
// per server process — critical for preventing connection exhaustion.
//
// Usage in route handlers:
//   import { db } from "../lib/db.js";
//   const rows = await db.select().from(assets).where(eq(assets.userId, id));

import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "@workspace/db/schema";
import { logger } from "./logger.js";

const { Pool } = pg;

export function createPoolConfig(
  databaseUrl: string,
  caCert?: string,
): pg.PoolConfig {
  const normalizedCaCert = caCert?.trim().replace(/\\n/g, "\n");
  let connectionString = databaseUrl;

  const ssl: pg.PoolConfig["ssl"] = normalizedCaCert
    ? { rejectUnauthorized: true, ca: normalizedCaCert }
    : { rejectUnauthorized: true };

  if (normalizedCaCert) {
    // pg-connection-string replaces config.ssl with {} when sslmode is present
    // in connectionString, which would drop ssl.ca. Strip non-disable sslmode
    // so custom CA verification is preserved while keeping sslmode=disable intact.
    try {
      const parsed = new URL(databaseUrl);
      const sslMode = parsed.searchParams.get("sslmode")?.toLowerCase();
      if (sslMode && sslMode !== "disable") {
        parsed.searchParams.delete("sslmode");
        connectionString = parsed.toString();
      }
    } catch {
      // Fall back to the original connection string if URL parsing fails.
    }
  }

  return {
    connectionString,
    ssl,
    max: 10, // max concurrent connections
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  };
}

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL is required. Provision a PostgreSQL database and set the env var.",
  );
}

export const pool = new Pool(
  createPoolConfig(process.env.DATABASE_URL, process.env.DATABASE_CA_CERT),
);

pool.on("error", (err: Error) => {
  logger.error({ err }, "Unexpected pg pool error");
});

export const db = drizzle(pool, { schema, logger: false });
