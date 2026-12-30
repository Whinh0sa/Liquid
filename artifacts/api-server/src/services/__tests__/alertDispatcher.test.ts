import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  buildIdempotencyKey,
  isAlertRuleTriggered,
  severityMeetsThreshold,
  dispatchToChannel,
  CIRCUIT_BREAKER_THRESHOLD,
} from "../alertDispatcher.js";
import {
  sendWebhookAlert,
  sendWebPushAlert,
  formatWebhookBody,
  type AlertNotificationPayload,
} from "../alertChannels.js";
import { db } from "../../lib/db.js";

vi.mock("../../lib/db.js", () => ({
  db: {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
  },
}));

const SAMPLE_PAYLOAD: AlertNotificationPayload = {
  eventType: "PRICE_FLOOR",
  severity: "CRITICAL",
  title: "Price Floor Reached: iPhone 14 Pro",
  message: "iPhone 14 Pro dropped to $540, at or below $550 floor.",
  timestamp: "2026-08-01T12:00:00.000Z",
  asset: {
    id: "asset-1",
    model: "iPhone 14 Pro",
    category: "TECH",
    currentValueCents: 54000,
    targetPriceCents: 55000,
    daysAway: 12,
    cliffReason: "iPhone 16 Launch",
  },
};

describe("alertDispatcher & alertChannels", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("evaluates PRICE_FLOOR and CLIFF_LEAD_DAYS rules accurately", () => {
    const now = new Date("2026-08-01T00:00:00Z");
    const asset = {
      currentEstimatedValue: 54000,
      cliffDate: new Date("2026-08-15T00:00:00Z"), // 14 days away
      status: "HOLD",
    };

    // PRICE_FLOOR triggered when current <= target
    expect(
      isAlertRuleTriggered(
        { ruleType: "PRICE_FLOOR", targetPrice: 55000, leadDays: null, isActive: true },
        asset,
        now,
      ),
    ).toBe(true);
    expect(
      isAlertRuleTriggered(
        { ruleType: "PRICE_FLOOR", targetPrice: 50000, leadDays: null, isActive: true },
        asset,
        now,
      ),
    ).toBe(false);

    // CLIFF_LEAD_DAYS triggered when daysAway <= leadDays
    expect(
      isAlertRuleTriggered(
        { ruleType: "CLIFF_LEAD_DAYS", targetPrice: null, leadDays: 21, isActive: true },
        asset,
        now,
      ),
    ).toBe(true);
    expect(
      isAlertRuleTriggered(
        { ruleType: "CLIFF_LEAD_DAYS", targetPrice: null, leadDays: 7, isActive: true },
        asset,
        now,
      ),
    ).toBe(false);

    // Dismissed or liquidated assets do not trigger
    expect(
      isAlertRuleTriggered(
        { ruleType: "CLIFF_LEAD_DAYS", targetPrice: null, leadDays: 21, isActive: true, dismissedAt: now },
        asset,
        now,
      ),
    ).toBe(false);
    expect(
      isAlertRuleTriggered(
        { ruleType: "PRICE_FLOOR", targetPrice: 55000, leadDays: null, isActive: true },
        { ...asset, status: "LIQUIDATE" },
        now,
      ),
    ).toBe(false);
  });

  it("enforces deterministic idempotency keys and severity thresholds", () => {
    expect(buildIdempotencyKey("rule-1", "chan-2", "2026-08-01")).toBe("rule-1:chan-2:2026-08-01");
    expect(severityMeetsThreshold("CRITICAL", "WARNING")).toBe(true);
    expect(severityMeetsThreshold("INFO", "WARNING")).toBe(false);
  });

  it("formats Slack and Microsoft Teams webhook payloads cleanly", () => {
    const slackBody = JSON.parse(formatWebhookBody("SLACK", SAMPLE_PAYLOAD));
    expect(slackBody.blocks).toBeDefined();
    expect(slackBody.text).toContain("Price Floor Reached");

    const teamsBody = JSON.parse(formatWebhookBody("TEAMS", SAMPLE_PAYLOAD));
    expect(teamsBody["@type"]).toBe("MessageCard");
    expect(teamsBody.sections[0].facts.some((f: any) => f.value === "iPhone 14 Pro")).toBe(true);
  });

  it("retries transient 5xx webhook failures with bounded exponential backoff", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, statusText: "Unavailable" })
      .mockResolvedValueOnce({ ok: true, status: 200, statusText: "OK" });
    const sleepMock = vi.fn().mockResolvedValue(undefined);

    const res = await sendWebhookAlert(
      {
        webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
        webhookSecret: "secret-123",
        webhookProvider: "SLACK",
      },
      SAMPLE_PAYLOAD,
      {
        fetchFn: fetchMock as any,
        sleepFn: sleepMock,
        maxRetries: 3,
        baseBackoffMs: 10,
        skipDnsCheck: true,
      },
    );

    expect(res.ok).toBe(true);
    expect(res.attempts).toBe(2);
    expect(sleepMock).toHaveBeenCalledTimes(1);
    expect(sleepMock).toHaveBeenCalledWith(10);
    // Verify HMAC header was attached
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-Liquid-Signature"]).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
  });

  it("signals expiredSubscription when Web Push returns HTTP 410", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 410,
      statusText: "Gone",
    });

    const res = await sendWebPushAlert(
      JSON.stringify({ endpoint: "https://fcm.googleapis.com/fcm/send/expired-sub" }),
      SAMPLE_PAYLOAD,
      { fetchFn: fetchMock as any, skipDnsCheck: true },
    );

    expect(res.ok).toBe(false);
    expect(res.expiredSubscription).toBe(true);
    expect(res.httpStatus).toBe(410);
  });

  it("skips duplicate sends when idempotencyKey already DELIVERED", async () => {
    const limitSpy = vi.fn().mockResolvedValue([
      { id: "deliv-1", status: "DELIVERED", attemptCount: 1 },
    ]);
    vi.mocked(db.select).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: limitSpy }),
      }),
    } as any);

    const outcome = await dispatchToChannel({
      userId: "user-1",
      channel: {
        id: "chan-1",
        userId: "user-1",
        type: "EMAIL",
        name: "Primary Email",
        isEnabled: true,
        minSeverity: "INFO",
        emailAddress: "user@example.com",
        webhookUrl: null,
        webhookSecret: null,
        webhookProvider: null,
        pushSubscriptionJson: null,
        consecutiveFailures: 0,
        circuitOpenUntil: null,
      },
      alertRuleId: "rule-1",
      idempotencyKey: "rule-1:chan-1:2026-08-01",
      payload: SAMPLE_PAYLOAD,
    });

    expect(outcome.status).toBe("SKIPPED");
    expect(outcome.deduplicated).toBe(true);
    expect(db.insert).not.toHaveBeenCalled();
  });

  it("auto-deactivates stale Web Push channel on HTTP 410 response", async () => {
    // No prior delivery
    vi.mocked(db.select).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }),
      }),
    } as any);

    vi.mocked(db.insert).mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: "deliv-410" }]),
      }),
    } as any);

    const setSpy = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) });
    vi.mocked(db.update).mockReturnValue({ set: setSpy } as any);

    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 410, statusText: "Gone" });

    const outcome = await dispatchToChannel({
      userId: "user-1",
      channel: {
        id: "chan-push",
        userId: "user-1",
        type: "WEB_PUSH",
        name: "Browser Push",
        isEnabled: true,
        minSeverity: "INFO",
        emailAddress: null,
        webhookUrl: null,
        webhookSecret: null,
        webhookProvider: null,
        pushSubscriptionJson: JSON.stringify({
          endpoint: "https://fcm.googleapis.com/fcm/send/stale-123",
        }),
        consecutiveFailures: 0,
        circuitOpenUntil: null,
      },
      alertRuleId: "rule-1",
      idempotencyKey: "rule-1:chan-push:2026-08-01",
      payload: SAMPLE_PAYLOAD,
      runtimeOptions: { fetchFn: fetchMock as any, skipDnsCheck: true },
    });

    expect(outcome.status).toBe("FAILED");
    expect(outcome.expiredSubscription).toBe(true);
    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        isEnabled: false,
      }),
    );
  });

  it("opens circuit breaker after repeated consecutive failures", async () => {
    vi.mocked(db.select).mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }),
      }),
    } as any);

    vi.mocked(db.insert).mockReturnValue({
      values: vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: "deliv-fail" }]),
      }),
    } as any);

    const setSpy = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([]) });
    vi.mocked(db.update).mockReturnValue({ set: setSpy } as any);

    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 500, statusText: "Error" });

    await dispatchToChannel({
      userId: "user-1",
      channel: {
        id: "chan-wh",
        userId: "user-1",
        type: "WEBHOOK",
        name: "Flaky Webhook",
        isEnabled: true,
        minSeverity: "INFO",
        emailAddress: null,
        webhookUrl: "https://hooks.slack.com/services/T00/B00/XXX",
        webhookSecret: "sec",
        webhookProvider: "SLACK",
        pushSubscriptionJson: null,
        consecutiveFailures: CIRCUIT_BREAKER_THRESHOLD - 1,
        circuitOpenUntil: null,
      },
      alertRuleId: "rule-1",
      idempotencyKey: "rule-1:chan-wh:2026-08-01",
      payload: SAMPLE_PAYLOAD,
      runtimeOptions: {
        fetchFn: fetchMock as any,
        sleepFn: async () => {},
        maxRetries: 1,
        skipDnsCheck: true,
      },
    });

    expect(setSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        consecutiveFailures: CIRCUIT_BREAKER_THRESHOLD,
        circuitOpenUntil: expect.any(Date),
      }),
    );
  });
});
