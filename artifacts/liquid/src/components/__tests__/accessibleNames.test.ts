import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { Router as WouterRouter } from "wouter";

vi.mock("@clerk/clerk-react", () => ({
  SignedIn: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  SignedOut: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  SignInButton: ({ children }: { children: React.ReactNode }) => React.createElement(React.Fragment, null, children),
  UserButton: () => React.createElement("div", { "data-testid": "user-button" }),
}));

vi.mock("@/components/NotificationCenter", () => ({
  default: () => React.createElement("button", { type: "button", "aria-label": "Notifications" }),
}));

vi.mock("@/components/AddItemModal", () => ({
  default: () => null,
}));

vi.mock("@/components/ThemeToggle", () => ({
  default: () => React.createElement("button", { type: "button", "aria-label": "Toggle theme" }),
}));

vi.mock("framer-motion", () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  motion: new Proxy(
    {},
    {
      get: (_target, prop: string) =>
        ({ children, layout: _l, initial: _i, animate: _a, exit: _e, transition: _t, ...rest }: Record<string, unknown>) =>
          React.createElement(prop, rest, children as React.ReactNode),
    },
  ),
}));

import AppLayout from "../AppLayout";
import PortfolioKPIs from "../PortfolioKPIs";
import AssetCard, { type AssetCardAsset } from "../AssetCard";

interface ParsedButton {
  ariaLabel: string | null;
  testId: string | null;
  visibleText: string;
  accessibleName: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'");
}

function normalizeWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}

function extractButtons(html: string): ParsedButton[] {
  const buttons: ParsedButton[] = [];
  const buttonRegex = /<button\b([^>]*)>([\s\S]*?)<\/button>/gi;
  let match: RegExpExecArray | null;

  while ((match = buttonRegex.exec(html)) !== null) {
    const attrs = match[1] ?? "";
    const innerHtml = match[2] ?? "";

    const ariaLabelMatch = attrs.match(/\baria-label="([^"]*)"/i);
    const testIdMatch = attrs.match(/\bdata-testid="([^"]*)"/i);

    const ariaLabel = ariaLabelMatch ? decodeHtmlEntities(ariaLabelMatch[1]) : null;
    const testId = testIdMatch ? decodeHtmlEntities(testIdMatch[1]) : null;

    // Strip SVG elements and HTML tags to compute visible text label
    const withoutSvg = innerHtml.replace(/<svg\b[\s\S]*?<\/svg>/gi, " ");
    const visibleText = normalizeWhitespace(decodeHtmlEntities(withoutSvg.replace(/<[^>]+>/g, " ")));
    const accessibleName = normalizeWhitespace(ariaLabel ?? visibleText);

    buttons.push({ ariaLabel, testId, visibleText, accessibleName });
  }

  return buttons;
}

function assertAllButtonsMatchLabelInName(buttons: ParsedButton[]) {
  for (const btn of buttons) {
    if (!btn.visibleText) continue;
    expect(
      btn.accessibleName.toLowerCase(),
      `Expected accessible name "${btn.accessibleName}" to include visible label "${btn.visibleText}"`,
    ).toContain(btn.visibleText.toLowerCase());
  }
}

const sampleAsset: AssetCardAsset = {
  id: "asset-1",
  model: "MacBook Pro 14 M1 Pro",
  category: "Laptops",
  currentValue: 145000,
  purchasePrice: 199900,
  depreciationCliff: {
    daysAway: 10,
    projectedDrop: 25000,
    reason: "Next-gen launch",
  },
  status: "ACTIVE",
};

describe("WCAG 2.5.3 Label in Name — action button accessible names", () => {
  it("aligns header Add Item and Sign In buttons in AppLayout", () => {
    const html = renderToStaticMarkup(
      React.createElement(
        WouterRouter,
        { ssrPath: "/" },
        React.createElement(AppLayout, null, React.createElement("div", null, "Content")),
      ),
    );
    const buttons = extractButtons(html);
    assertAllButtonsMatchLabelInName(buttons);

    const addItemBtn = buttons.find((b) => b.visibleText === "Add Item");
    expect(addItemBtn).toBeDefined();
    expect(addItemBtn?.ariaLabel).toBeNull();
    expect(addItemBtn?.accessibleName).toBe("Add Item");

    const signInBtn = buttons.find((b) => b.visibleText === "Sign In");
    expect(signInBtn).toBeDefined();
    expect(signInBtn?.accessibleName.startsWith("Sign In")).toBe(true);
  });

  it("aligns Add Item, Batch Exit (count), and Spatial Scan buttons in PortfolioKPIs", () => {
    for (const batchSellCount of [1, 3]) {
      const html = renderToStaticMarkup(
        React.createElement(
          WouterRouter,
          { ssrPath: "/" },
          React.createElement(PortfolioKPIs, {
            isLoading: false,
            displayedNetWorth: 12500,
            itemCount: 4,
            windowOpenCount: 2,
            urgentCount: batchSellCount,
            atRiskTotal: 3200,
            dailyDecay: 15,
            onAddClick: () => {},
            onScanClick: () => {},
            onBatchSellClick: () => {},
            batchSellCount,
          }),
        ),
      );
      const buttons = extractButtons(html);
      assertAllButtonsMatchLabelInName(buttons);

      const addItemBtn = buttons.find((b) => b.visibleText === "Add Item");
      expect(addItemBtn).toBeDefined();
      expect(addItemBtn?.ariaLabel).toBeNull();
      expect(addItemBtn?.accessibleName).toBe("Add Item");

      const expectedBatchLabel = `Batch Exit (${batchSellCount})`;
      const batchBtn = buttons.find((b) => b.visibleText === expectedBatchLabel);
      expect(batchBtn).toBeDefined();
      expect(batchBtn?.accessibleName.startsWith(expectedBatchLabel)).toBe(true);

      const scanBtn = buttons.find((b) => b.visibleText === "Spatial Scan");
      expect(scanBtn).toBeDefined();
      expect(scanBtn?.testId).toBe("btn-spatial-scan");
      expect(scanBtn?.accessibleName.startsWith("Spatial Scan")).toBe(true);
    }
  });

  it.each(["tiles", "list"] as const)(
    "prefixes Sell Now while preserving asset model uniqueness in AssetCard (%s view)",
    (viewType) => {
      const html = renderToStaticMarkup(
        React.createElement(AssetCard, {
          asset: sampleAsset,
          isSelling: false,
          onSell: () => {},
          onOpen: () => {},
          onSetAlert: () => {},
          viewType,
        }),
      );
      const buttons = extractButtons(html);
      assertAllButtonsMatchLabelInName(buttons);

      const sellBtn = buttons.find((b) => b.visibleText === "Sell Now");
      expect(sellBtn).toBeDefined();
      expect(sellBtn?.accessibleName).toBe(`Sell Now: ${sampleAsset.model}`);

      const inspectBtn = buttons.find((b) => b.visibleText === "Inspect");
      expect(inspectBtn).toBeDefined();
      expect(inspectBtn?.accessibleName).toBe(`Inspect ${sampleAsset.model} details`);
    },
  );
});
