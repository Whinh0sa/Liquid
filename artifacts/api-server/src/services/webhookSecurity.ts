// ─── Webhook Security — SSRF Prevention & HMAC-SHA256 Payload Signing ────────
//
// Enforces:
//   - HTTPS-only scheme
//   - No embedded credentials in URL
//   - Blocks loopback, private IPv4/IPv6 ranges, link-local / cloud metadata IPs
//   - Blocks localhost / *.local / *.internal / metadata.google.internal hostnames
//   - Optional DNS lookup verification to block domains resolving to private IPs
//   - Deterministic HMAC-SHA256 payload signing

import crypto from "node:crypto";
import dns from "node:dns/promises";
import net from "node:net";

export interface WebhookUrlValidationResult {
  valid: boolean;
  reason?: string;
  normalizedUrl?: string;
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata",
  "instance-data",
]);

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
  ".home.arpa",
];

/**
 * Checks whether an IPv4 address falls into any private, loopback, link-local,
 * CGNAT, multicast, broadcast, or unspecified range.
 */
export function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;

  // 0.0.0.0/8 (unspecified / "this network")
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC 1918 private)
  if (a === 10) return true;
  // 100.64.0.0/10 (RFC 6598 CGNAT / shared address space)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & AWS/GCP/Azure metadata 169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC 1918 private)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 (IETF protocol assignments)
  if (a === 192 && b === 0 && parts[2] === 0) return true;
  // 192.0.2.0/24, 198.51.100.0/24, 203.0.113.0/24 (TEST-NET)
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  // 192.168.0.0/16 (RFC 1918 private)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/4 (multicast) and 240.0.0.0/4 (reserved / broadcast)
  if (a >= 224) return true;

  return false;
}

/**
 * Checks whether an IPv6 address is loopback, unspecified, link-local,
 * unique local (fc00::/7), multicast, or an IPv4-mapped private IP.
 */
export function isPrivateOrReservedIPv6(rawIp: string): boolean {
  const ip = rawIp.toLowerCase().replace(/^\[|\]$/g, "").split("%")[0];

  if (ip === "::" || ip === "::1" || ip === "0:0:0:0:0:0:0:0" || ip === "0:0:0:0:0:0:0:1") {
    return true;
  }

  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (ip.startsWith("::ffff:")) {
    const mapped = ip.slice(7);
    if (net.isIPv4(mapped)) {
      return isPrivateOrReservedIPv4(mapped);
    }
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0], 16);
      const lo = parseInt(hexParts[1], 16);
      if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
        const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
        return isPrivateOrReservedIPv4(ipv4);
      }
    }
    return true;
  }

  // Expand first hextet for prefix checks
  const firstHextetStr = ip.split(":")[0];
  const firstHextet = firstHextetStr ? parseInt(firstHextetStr, 16) : 0;
  if (Number.isNaN(firstHextet)) return true;

  // fc00::/7 (Unique Local Addresses: fc00..fdff)
  if ((firstHextet & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (Link-local: fe80..febf)
  if ((firstHextet & 0xffc0) === 0xfe80) return true;
  // fec0::/10 (Deprecated site-local)
  if ((firstHextet & 0xffc0) === 0xfec0) return true;
  // ff00::/8 (Multicast)
  if ((firstHextet & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (Documentation)
  if (ip.startsWith("2001:db8:") || ip.startsWith("2001:0db8:")) return true;

  return false;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const cleaned = ip.replace(/^\[|\]$/g, "");
  const version = net.isIP(cleaned);
  if (version === 4) return isPrivateOrReservedIPv4(cleaned);
  if (version === 6) return isPrivateOrReservedIPv6(cleaned);
  return true;
}

/**
 * Synchronous syntactic & IP-literal SSRF validation for outbound webhook / push URLs.
 */
export function validateWebhookUrl(rawUrl: string): WebhookUrlValidationResult {
  if (!rawUrl || typeof rawUrl !== "string") {
    return { valid: false, reason: "Webhook URL is required" };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, reason: "Invalid URL format" };
  }

  if (parsed.protocol !== "https:") {
    return { valid: false, reason: "Webhook URL must use HTTPS" };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, reason: "Webhook URL must not contain embedded credentials" };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname) {
    return { valid: false, reason: "Webhook URL must include a valid hostname" };
  }

  if (BLOCKED_HOSTNAMES.has(hostname) || BLOCKED_SUFFIXES.some((s) => hostname.endsWith(s))) {
    return { valid: false, reason: "Loopback and internal hostnames are not allowed" };
  }

  // Block octal/decimal/hex IP obfuscation attempts (e.g. http://2130706433 or 0x7f000001)
  if (/^\d+$/.test(hostname) || /^0x[0-9a-f]+$/i.test(hostname)) {
    return { valid: false, reason: "Numeric IP literals are not allowed" };
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion === 4 && isPrivateOrReservedIPv4(hostname)) {
    return { valid: false, reason: "Private, loopback, or link-local IPv4 addresses are not allowed" };
  }
  if (ipVersion === 6 && isPrivateOrReservedIPv6(hostname)) {
    return { valid: false, reason: "Private, loopback, or link-local IPv6 addresses are not allowed" };
  }

  return { valid: true, normalizedUrl: parsed.toString() };
}

/**
 * Asynchronous SSRF validation that also resolves DNS and verifies every
 * returned IP address is public.
 */
export async function validateWebhookUrlWithDns(
  rawUrl: string,
  lookupFn: typeof dns.lookup = dns.lookup,
): Promise<WebhookUrlValidationResult> {
  const basic = validateWebhookUrl(rawUrl);
  if (!basic.valid || !basic.normalizedUrl) {
    return basic;
  }

  const hostname = new URL(basic.normalizedUrl).hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(hostname) !== 0) {
    return basic;
  }

  try {
    const records = await lookupFn(hostname, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      return { valid: false, reason: "Webhook hostname could not be resolved" };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          valid: false,
          reason: "Webhook hostname resolves to a private or reserved network address",
        };
      }
    }
  } catch {
    return { valid: false, reason: "Webhook hostname DNS resolution failed" };
  }

  return basic;
}

/**
 * Computes an HMAC-SHA256 signature for an outbound webhook payload.
 * Format: `t=<unix_seconds>,v1=<hex_digest>`
 */
export function signWebhookPayload(
  body: string,
  secret: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): { signatureHeader: string; timestamp: number; digest: string } {
  const digest = crypto
    .createHmac("sha256", secret)
    .update(`${timestampSeconds}.${body}`)
    .digest("hex");

  return {
    signatureHeader: `t=${timestampSeconds},v1=${digest}`,
    timestamp: timestampSeconds,
    digest,
  };
}

/**
 * Verifies an HMAC-SHA256 webhook signature using constant-time comparison.
 */
export function verifyWebhookSignature(
  body: string,
  secret: string,
  signatureHeader: string,
): boolean {
  const match = /^t=(\d+),v1=([a-f0-9]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;

  const timestamp = Number(match[1]);
  const providedHex = match[2].toLowerCase();
  const expected = signWebhookPayload(body, secret, timestamp).digest;

  const a = Buffer.from(providedHex, "hex");
  const b = Buffer.from(expected, "hex");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
