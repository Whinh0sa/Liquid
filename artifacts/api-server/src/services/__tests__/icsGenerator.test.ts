import { describe, it, expect } from "vitest";
import {
  generateIcsCalendar,
  createCalendarFeedToken,
  verifyCalendarFeedToken,
} from "../icsGenerator.js";

describe("icsGenerator", () => {
  it("creates and verifies HMAC-signed calendar feed tokens", () => {
    const userId = "3a1bdb34-0b6d-47f3-837a-d77f08556246";
    const token = createCalendarFeedToken(userId);
    expect(verifyCalendarFeedToken(token)).toBe(userId);
    expect(verifyCalendarFeedToken(`${token}tampered`)).toBeNull();
    expect(verifyCalendarFeedToken("invalid-token")).toBeNull();
  });

  it("generates valid RFC 5545 .ics calendar with VEVENT and custom VALARM lead times", () => {
    const now = new Date("2026-08-01T12:00:00Z");
    const cliffDate = new Date("2026-09-15T00:00:00Z");

    const ics = generateIcsCalendar(
      [
        {
          id: "asset-1",
          model: "iPhone 14 Pro",
          category: "TECH",
          currentEstimatedValue: 54000,
          projectedDrop: 8640,
          cliffDate,
          cliffReason: "Apple Fall Keynote, iPhone 16 Launch",
          status: "ACTION_REQUIRED",
        },
        {
          id: "asset-sold",
          model: "Sold MacBook",
          category: "TECH",
          currentEstimatedValue: 90000,
          projectedDrop: 12000,
          cliffDate,
          cliffReason: "M4 Launch",
          status: "LIQUIDATE",
        },
      ],
      [
        {
          id: "rule-1",
          assetId: "asset-1",
          ruleType: "CLIFF_LEAD_DAYS",
          leadDays: 21,
          targetPrice: null,
          isActive: true,
        },
        {
          id: "rule-2",
          assetId: "asset-1",
          ruleType: "CLIFF_LEAD_DAYS",
          leadDays: 7,
          targetPrice: null,
          isActive: true,
        },
      ],
      { now },
    );

    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("VERSION:2.0\r\n");
    expect(ics).toContain("UID:liquid-cliff-asset-1@liquid.app\r\n");
    expect(ics).toContain("DTSTART;VALUE=DATE:20260915\r\n");
    expect(ics).toContain("SUMMARY:Sell Window Cliff: iPhone 14 Pro\r\n");
    // Escaped comma in description
    expect(ics).toContain("Apple Fall Keynote\\, iPhone 16 Launch");
    // Custom VALARMs for 21d and 7d
    expect(ics).toContain("TRIGGER:-P21D\r\n");
    expect(ics).toContain("TRIGGER:-P7D\r\n");
    // Liquidated assets excluded
    expect(ics).not.toContain("Sold MacBook");
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});
