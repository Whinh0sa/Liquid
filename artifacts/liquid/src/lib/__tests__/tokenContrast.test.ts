import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  BRAND,
  CANVAS,
  DARK_BRAND,
  DARK_CANVAS,
  DARK_SEMANTIC,
  SEMANTIC,
  getThemeTokens,
} from "../tokens";
import {
  DARK_URGENCY_HEAT,
  DARK_URGENCY_PILL,
  URGENCY_HEAT,
  URGENCY_PILL,
  getUrgencyHeat,
  getUrgencyPill,
} from "../urgency";
import type { UrgencyLevel } from "../sellWindow";

interface RGB {
  r: number;
  g: number;
  b: number;
}

interface RGBA extends RGB {
  a: number;
}

function parseHex(hex: string): RGBA {
  const clean = hex.trim().replace(/^#/, "");
  if (clean.length === 3) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
      a: 1,
    };
  }
  if (clean.length === 6) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
      a: 1,
    };
  }
  throw new Error(`Unsupported hex color: ${hex}`);
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const sNorm = s / 100;
  const lNorm = l / 100;
  const c = (1 - Math.abs(2 * lNorm - 1)) * sNorm;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = lNorm - c / 2;

  let rPrime = 0;
  let gPrime = 0;
  let bPrime = 0;

  if (h >= 0 && h < 60) {
    [rPrime, gPrime, bPrime] = [c, x, 0];
  } else if (h >= 60 && h < 120) {
    [rPrime, gPrime, bPrime] = [x, c, 0];
  } else if (h >= 120 && h < 180) {
    [rPrime, gPrime, bPrime] = [0, c, x];
  } else if (h >= 180 && h < 240) {
    [rPrime, gPrime, bPrime] = [0, x, c];
  } else if (h >= 240 && h < 300) {
    [rPrime, gPrime, bPrime] = [x, 0, c];
  } else {
    [rPrime, gPrime, bPrime] = [c, 0, x];
  }

  return {
    r: Math.round((rPrime + m) * 255),
    g: Math.round((gPrime + m) * 255),
    b: Math.round((bPrime + m) * 255),
  };
}

function parseColor(color: string): RGBA {
  const trimmed = color.trim();
  if (trimmed.startsWith("#")) {
    return parseHex(trimmed);
  }
  const rgbaMatch = trimmed.match(
    /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i,
  );
  if (rgbaMatch) {
    return {
      r: Number(rgbaMatch[1]),
      g: Number(rgbaMatch[2]),
      b: Number(rgbaMatch[3]),
      a: rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1,
    };
  }
  const hslMatch = trimmed.match(
    /^(?:hsl\()?\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)?$/i,
  );
  if (hslMatch) {
    const rgb = hslToRgb(
      Number(hslMatch[1]),
      Number(hslMatch[2]),
      Number(hslMatch[3]),
    );
    return { ...rgb, a: 1 };
  }
  throw new Error(`Unsupported color format: ${color}`);
}

function compositeOver(fg: RGBA, bg: RGB): RGB {
  const alpha = fg.a;
  return {
    r: fg.r * alpha + bg.r * (1 - alpha),
    g: fg.g * alpha + bg.g * (1 - alpha),
    b: fg.b * alpha + bg.b * (1 - alpha),
  };
}

function linearizeChannel(channel: number): number {
  const sRGB = channel / 255;
  return sRGB <= 0.04045
    ? sRGB / 12.92
    : Math.pow((sRGB + 0.055) / 1.055, 2.4);
}

function relativeLuminance(rgb: RGB): number {
  const r = linearizeChannel(rgb.r);
  const g = linearizeChannel(rgb.g);
  const b = linearizeChannel(rgb.b);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(
  foreground: string,
  background: string,
  underlay?: string,
): number {
  const parsedBg = parseColor(background);
  const resolvedBg: RGB =
    parsedBg.a < 1
      ? compositeOver(parsedBg, parseColor(underlay ?? "#FFFFFF"))
      : parsedBg;

  const parsedFg = parseColor(foreground);
  const resolvedFg: RGB =
    parsedFg.a < 1 ? compositeOver(parsedFg, resolvedBg) : parsedFg;

  const l1 = relativeLuminance(resolvedFg);
  const l2 = relativeLuminance(resolvedBg);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const AA_TEXT_MIN = 4.5;
const AA_GRAPHIC_MIN = 3.0;
const URGENCY_LEVELS: UrgencyLevel[] = ["WINDOW", "URGENT", "CLIFF", "PLANNED"];

describe("WCAG 2.2 AA Token Contrast — Light Theme", () => {
  const lightSurfaces = [CANVAS.surface, CANVAS.bg, CANVAS.subtle];

  it("ensures CANVAS text tokens meet >= 4.5:1 on all light surfaces", () => {
    const textTokens = [
      ["textPrimary", CANVAS.textPrimary],
      ["textSecondary", CANVAS.textSecondary],
      ["textMuted", CANVAS.textMuted],
    ] as const;

    for (const [name, fg] of textTokens) {
      for (const surface of lightSurfaces) {
        const ratio = contrastRatio(fg, surface);
        expect(
          ratio,
          `CANVAS.${name} (${fg}) on ${surface} = ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
      }
    }
  });

  it("ensures BRAND tokens meet >= 4.5:1 for text on light surfaces", () => {
    expect(contrastRatio("#FFFFFF", BRAND.primary)).toBeGreaterThanOrEqual(
      AA_TEXT_MIN,
    );
    expect(contrastRatio("#FFFFFF", BRAND.primaryHover)).toBeGreaterThanOrEqual(
      AA_TEXT_MIN,
    );
    expect(
      contrastRatio(BRAND.primaryText, BRAND.primaryLight),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(BRAND.primaryText, CANVAS.surface),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
  });

  it("ensures SEMANTIC light tokens meet >= 4.5:1 text and >= 3.0:1 graphical contrast", () => {
    for (const [key, token] of Object.entries(SEMANTIC)) {
      const pillRatio = contrastRatio(token.text, token.bg);
      expect(
        pillRatio,
        `SEMANTIC.${key}.text (${token.text}) on ${token.bg} = ${pillRatio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(AA_TEXT_MIN);

      for (const surface of lightSurfaces) {
        const baseRatio = contrastRatio(token.base, surface);
        expect(
          baseRatio,
          `SEMANTIC.${key}.base (${token.base}) on ${surface} = ${baseRatio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
        expect(baseRatio).toBeGreaterThanOrEqual(AA_GRAPHIC_MIN);
      }
    }
  });

  it("ensures URGENCY_PILL and URGENCY_HEAT meet WCAG AA contrast on light surfaces", () => {
    for (const level of URGENCY_LEVELS) {
      const pill = getUrgencyPill(level, false);
      expect(pill).toEqual(URGENCY_PILL[level]);
      expect(
        contrastRatio(pill.text, pill.bg),
        `URGENCY_PILL.${level}`,
      ).toBeGreaterThanOrEqual(AA_TEXT_MIN);

      const heat = getUrgencyHeat(level, false);
      expect(heat).toBe(URGENCY_HEAT[level]);
      for (const surface of lightSurfaces) {
        expect(
          contrastRatio(heat, surface),
          `URGENCY_HEAT.${level} (${heat}) on ${surface}`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
        expect(contrastRatio(heat, surface)).toBeGreaterThanOrEqual(
          AA_GRAPHIC_MIN,
        );
      }
    }
  });
});

describe("WCAG 2.2 AA Token Contrast — Dark Theme", () => {
  const darkSurfaces = [
    DARK_CANVAS.bg,
    DARK_CANVAS.surface,
    DARK_CANVAS.surfaceElevated,
    DARK_CANVAS.subtle,
  ];

  it("ensures DARK_CANVAS text tokens meet >= 4.5:1 on all dark surfaces", () => {
    const textTokens = [
      ["textPrimary", DARK_CANVAS.textPrimary],
      ["textSecondary", DARK_CANVAS.textSecondary],
      ["textMuted", DARK_CANVAS.textMuted],
    ] as const;

    for (const [name, fg] of textTokens) {
      for (const surface of darkSurfaces) {
        const ratio = contrastRatio(fg, surface);
        expect(
          ratio,
          `DARK_CANVAS.${name} (${fg}) on ${surface} = ${ratio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
      }
    }
  });

  it("ensures DARK_BRAND tokens meet >= 4.5:1 on dark surfaces", () => {
    for (const surface of darkSurfaces) {
      expect(
        contrastRatio(DARK_BRAND.primary, surface),
        `DARK_BRAND.primary on ${surface}`,
      ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
      expect(
        contrastRatio(DARK_BRAND.primaryText, DARK_BRAND.primaryLight, surface),
        `DARK_BRAND.primaryText on primaryLight over ${surface}`,
      ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    }
  });

  it("ensures DARK_SEMANTIC tokens meet >= 4.5:1 text and >= 3.0:1 graphical contrast", () => {
    for (const [key, token] of Object.entries(DARK_SEMANTIC)) {
      for (const surface of darkSurfaces) {
        const pillRatio = contrastRatio(token.text, token.bg, surface);
        expect(
          pillRatio,
          `DARK_SEMANTIC.${key}.text (${token.text}) on ${token.bg} over ${surface} = ${pillRatio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);

        const baseRatio = contrastRatio(token.base, surface);
        expect(
          baseRatio,
          `DARK_SEMANTIC.${key}.base (${token.base}) on ${surface} = ${baseRatio.toFixed(2)}:1`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
        expect(baseRatio).toBeGreaterThanOrEqual(AA_GRAPHIC_MIN);
      }
    }
  });

  it("ensures DARK_URGENCY_PILL and DARK_URGENCY_HEAT meet WCAG AA contrast on dark surfaces", () => {
    for (const level of URGENCY_LEVELS) {
      const pill = getUrgencyPill(level, true);
      expect(pill).toEqual(DARK_URGENCY_PILL[level]);
      for (const surface of darkSurfaces) {
        expect(
          contrastRatio(pill.text, pill.bg, surface),
          `DARK_URGENCY_PILL.${level} over ${surface}`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
      }

      const heat = getUrgencyHeat(level, true);
      expect(heat).toBe(DARK_URGENCY_HEAT[level]);
      for (const surface of darkSurfaces) {
        expect(
          contrastRatio(heat, surface),
          `DARK_URGENCY_HEAT.${level} (${heat}) on ${surface}`,
        ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
        expect(contrastRatio(heat, surface)).toBeGreaterThanOrEqual(
          AA_GRAPHIC_MIN,
        );
      }
    }
  });

  it("returns the matching theme bundle from getThemeTokens", () => {
    expect(getThemeTokens(false)).toEqual({
      brand: BRAND,
      canvas: CANVAS,
      semantic: SEMANTIC,
    });
    expect(getThemeTokens(true)).toEqual({
      brand: DARK_BRAND,
      canvas: DARK_CANVAS,
      semantic: DARK_SEMANTIC,
    });
  });
});

describe("WCAG 2.2 AA CSS Custom Properties (index.css)", () => {
  const cssPath = path.resolve(__dirname, "../../index.css");
  const cssContent = fs.readFileSync(cssPath, "utf8");

  function extractBlock(selector: string): Record<string, string> {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const blockMatch = cssContent.match(
      new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\n\\}`),
    );
    if (!blockMatch) {
      throw new Error(`Could not find CSS block for ${selector}`);
    }
    const vars: Record<string, string> = {};
    for (const line of blockMatch[1].split("\n")) {
      const m = line.match(/^\s*(--[a-z0-9-]+)\s*:\s*([^;]+);/i);
      if (m) {
        vars[m[1]] = m[2].trim();
      }
    }
    return vars;
  }

  it("validates light :root CSS variables meet WCAG AA text and focus-ring contrast", () => {
    const root = extractBlock(":root");
    expect(
      contrastRatio(root["--foreground"], root["--background"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(root["--muted-foreground"], root["--background"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(root["--muted-foreground"], root["--card"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(root["--primary-foreground"], root["--primary"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(root["--destructive-foreground"], root["--destructive"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(root["--ring"], root["--background"]),
    ).toBeGreaterThanOrEqual(AA_GRAPHIC_MIN);
    expect(
      contrastRatio(root["--ring"], root["--card"]),
    ).toBeGreaterThanOrEqual(AA_GRAPHIC_MIN);
  });

  it("validates .dark CSS variables meet WCAG AA text and focus-ring contrast", () => {
    const dark = extractBlock(".dark");
    expect(
      contrastRatio(dark["--foreground"], dark["--background"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(dark["--muted-foreground"], dark["--background"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(dark["--muted-foreground"], dark["--card"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(dark["--primary-foreground"], dark["--primary"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(dark["--destructive-foreground"], dark["--destructive"]),
    ).toBeGreaterThanOrEqual(AA_TEXT_MIN);
    expect(
      contrastRatio(dark["--ring"], dark["--background"]),
    ).toBeGreaterThanOrEqual(AA_GRAPHIC_MIN);
    expect(
      contrastRatio(dark["--ring"], dark["--card"]),
    ).toBeGreaterThanOrEqual(AA_GRAPHIC_MIN);
  });

  it("validates .btn-sell background meets >= 4.5:1 with white text", () => {
    const btnSellBlock = cssContent.match(/\.btn-sell\s*\{([^}]*)\}/);
    expect(btnSellBlock).not.toBeNull();
    const bgMatch = btnSellBlock![1].match(
      /background(?:-color)?:\s*(#[0-9a-fA-F]{6})/,
    );
    expect(bgMatch).not.toBeNull();
    expect(contrastRatio("#FFFFFF", bgMatch![1])).toBeGreaterThanOrEqual(
      AA_TEXT_MIN,
    );
  });
});
