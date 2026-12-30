import { describe, it, expect, beforeEach, vi } from "vitest";
import express from "express";
import alertsRouter from "../alerts.js";
import { db } from "../../lib/db.js";
import { createCalendarFeedToken } from "../../services/icsGenerator.js";

vi.mock("../../middlewares/clerkAuth.js", () => ({
  requireAuth: (req: any, _res: any, next: any) => {
    req.auth = { clerkUserId: "clerk_user_1", dbUserId: "11111111-1111-4111-8111-111111111111" };
    next();
  },
}));

vi.mock("../../lib/db.js", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
  },
}));

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req: any, _res: any, next: any) => {
    req.log = { info: vi.fn(), warn: vi.fn() };
    next();
  });
  app.use("/api/alerts", alertsRouter);
  return app;
}

async function request(
  app: express.Express,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ status: number; text: string; json: any; headers: Headers }> {
  const server = await new Promise<import("node:http").Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  try {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch {
      // non-JSON response (e.g., .ics)
    }
    return { status: res.status, text, json, headers: res.headers };
  } finally {
    server.close();
  }
}

describe("Alerts routes (/api/alerts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("POST /channels rejects non-HTTPS and private network webhook URLs with HTTP 400", async () => {
    const app = buildApp();

    const httpRes = await request(app, "POST", "/api/alerts/channels", {
      type: "WEBHOOK",
      name: "Insecure Hook",
      webhookUrl: "http://hooks.slack.com/services/T00/B00/XXX",
    });
    expect(httpRes.status).toBe(400);

    const metadataRes = await request(app, "POST", "/api/alerts/channels", {
      type: "WEBHOOK",
      name: "Metadata SSRF",
      webhookUrl: "https://169.254.169.254/latest/meta-data/",
    });
    expect(metadataRes.status).toBe(400);

    const loopbackRes = await request(app, "POST", "/api/alerts/channels", {
      type: "WEBHOOK",
      name: "Loopback SSRF",
      webhookUrl: "https://127.0.0.1:8080/internal",
    });
    expect(loopbackRes.status).toBe(400);

    expect(db.insert).not.toHaveBeenCalled();
  });

  it("POST /channels creates a valid HTTPS Slack webhook and redacts webhookSecret in response", async () => {
    const createdRow = {
      id: "22222222-2222-4222-8222-222222222222",
      userId: "11111111-1111-4111-8111-111111111111",
      type: "WEBHOOK",
      name: "Slack #liquidation",
      isEnabled: true,
      minSeverity: "WARNING",
      emailAddress: null,
      webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
      webhookSecret: "super-secret-value",
      webhookProvider: "SLACK",
      pushSubscriptionJson: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastSuccessAt: null,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    vi.mocked(db.insert).mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([createdRow]),
      }),
    } as any);

    const app = buildApp();
    const res = await request(app, "POST", "/api/alerts/channels", {
      type: "WEBHOOK",
      name: "Slack #liquidation",
      webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
      webhookProvider: "SLACK",
      minSeverity: "WARNING",
    });

    expect(res.status).toBe(201);
    expect(res.json.channel.name).toBe("Slack #liquidation");
    expect(res.json.channel.hasWebhookSecret).toBe(true);
    expect(res.json.channel.webhookSecret).toBeUndefined();
  });

  it("POST /channels/:id/test delivers verified email test payload and records DELIVERED row", async () => {
    const channelRow = {
      id: "33333333-3333-4333-8333-333333333333",
      userId: "11111111-1111-4111-8111-111111111111",
      type: "EMAIL",
      name: "Personal Email",
      isEnabled: true,
      minSeverity: "INFO",
      emailAddress: "owner@example.com",
      webhookUrl: null,
      webhookSecret: null,
      webhookProvider: null,
      pushSubscriptionJson: null,
      consecutiveFailures: 0,
      circuitOpenUntil: null,
      lastSuccessAt: null,
      lastError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    // 1st select: channel lookup; 2nd select: idempotency check in dispatchToChannel
    vi.mocked(db.select)
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([channelRow]) }),
        }),
      } as any)
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }),
        }),
      } as any);

    const insertValuesSpy = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: "44444444-4444-4444-8444-444444444444" }]),
    });
    vi.mocked(db.insert).mockReturnValue({ values: insertValuesSpy } as any);
    vi.mocked(db.update).mockReturnValue({
      set: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) }),
    } as any);

    const app = buildApp();
    const res = await request(
      app,
      "POST",
      "/api/alerts/channels/33333333-3333-4333-8333-333333333333/test",
    );

    expect(res.status).toBe(200);
    expect(res.json.outcome.status).toBe("DELIVERED");
    expect(insertValuesSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "DELIVERED",
        channelId: "33333333-3333-4333-8333-333333333333",
      }),
    );
  });

  it("GET /calendar.ics returns valid text/calendar with signed feed token", async () => {
    const token = createCalendarFeedToken("11111111-1111-4111-8111-111111111111");

    vi.mocked(db.select)
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([
            {
              id: "asset-1",
              model: "MacBook Pro 14 M1 Pro",
              category: "TECH",
              currentEstimatedValue: 92000,
              projectedDrop: 14720,
              cliffDate: new Date("2026-10-01T00:00:00Z"),
              cliffReason: "M4 MacBook Pro Release",
              status: "ACTION_REQUIRED",
            },
          ]),
        }),
      } as any)
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          innerJoin: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([
              {
                id: "rule-1",
                assetId: "asset-1",
                ruleType: "CLIFF_LEAD_DAYS",
                leadDays: 21,
                targetPrice: null,
                isActive: true,
              },
            ]),
          }),
        }),
      } as any);

    const app = buildApp();
    const res = await request(app, "GET", `/api/alerts/calendar.ics?token=${encodeURIComponent(token)}`);

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/calendar");
    expect(res.text).toContain("BEGIN:VCALENDAR");
    expect(res.text).toContain("MacBook Pro 14 M1 Pro");
    expect(res.text).toContain("TRIGGER:-P21D");
  });

  it("GET /calendar.ics returns 401 for an invalid token", async () => {
    const app = buildApp();
    const res = await request(app, "GET", "/api/alerts/calendar.ics?token=invalid.token");
    expect(res.status).toBe(401);
  });
});
