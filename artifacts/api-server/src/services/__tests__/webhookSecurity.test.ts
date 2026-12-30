import { describe, it, expect, vi } from "vitest";
import {
  validateWebhookUrl,
  validateWebhookUrlWithDns,
  signWebhookPayload,
  verifyWebhookSignature,
  isPrivateOrReservedIPv4,
  isPrivateOrReservedIPv6,
} from "../webhookSecurity.js";

describe("webhookSecurity", () => {
  describe("validateWebhookUrl (SSRF prevention)", () => {
    it("accepts valid HTTPS public URLs", () => {
      expect(validateWebhookUrl("https://hooks.slack.com/services/T00/B00/XXX").valid).toBe(true);
      expect(validateWebhookUrl("https://outlook.office.com/webhook/abc").valid).toBe(true);
      expect(validateWebhookUrl("https://api.example.com:8443/alerts").valid).toBe(true);
    });

    it("rejects non-HTTPS schemes", () => {
      expect(validateWebhookUrl("http://hooks.slack.com/services/abc").valid).toBe(false);
      expect(validateWebhookUrl("ftp://example.com/hook").valid).toBe(false);
      expect(validateWebhookUrl("file:///etc/passwd").valid).toBe(false);
      expect(validateWebhookUrl("javascript:alert(1)").valid).toBe(false);
    });

    it("rejects loopback, localhost, and internal hostnames", () => {
      expect(validateWebhookUrl("https://localhost/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://sub.localhost/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://service.internal/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://metadata.google.internal/computeMetadata/v1/").valid).toBe(false);
      expect(validateWebhookUrl("https://127.0.0.1/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://127.0.0.2:8080/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://[::1]/hook").valid).toBe(false);
    });

    it("rejects RFC 1918 private IPs and cloud metadata link-local IPs", () => {
      expect(validateWebhookUrl("https://10.0.0.1/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://172.16.0.5/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://192.168.1.1/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://169.254.169.254/latest/meta-data/").valid).toBe(false);
      expect(validateWebhookUrl("https://100.64.0.1/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://[fe80::1]/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://[fc00::1]/hook").valid).toBe(false);
      expect(validateWebhookUrl("https://[::ffff:127.0.0.1]/hook").valid).toBe(false);
    });

    it("rejects URLs with embedded credentials", () => {
      expect(validateWebhookUrl("https://user:pass@hooks.slack.com/services/abc").valid).toBe(false);
    });

    it("checks private IPv4 and IPv6 helpers directly", () => {
      expect(isPrivateOrReservedIPv4("8.8.8.8")).toBe(false);
      expect(isPrivateOrReservedIPv4("169.254.169.254")).toBe(true);
      expect(isPrivateOrReservedIPv6("2606:4700:4700::1111")).toBe(false);
      expect(isPrivateOrReservedIPv6("fd12:3456:789a::1")).toBe(true);
    });

    it("blocks DNS rebinding when hostname resolves to private IP", async () => {
      const mockLookup = vi.fn().mockResolvedValue([
        { address: "169.254.169.254", family: 4 },
      ]);
      const result = await validateWebhookUrlWithDns(
        "https://evil-rebind.example.com/hook",
        mockLookup as any,
      );
      expect(result.valid).toBe(false);
      expect(result.reason).toContain("private or reserved");
    });

    it("allows hostname resolving to public IP", async () => {
      const mockLookup = vi.fn().mockResolvedValue([
        { address: "93.184.216.34", family: 4 },
      ]);
      const result = await validateWebhookUrlWithDns(
        "https://hooks.example.com/alert",
        mockLookup as any,
      );
      expect(result.valid).toBe(true);
    });
  });

  describe("HMAC-SHA256 payload signing", () => {
    it("signs and verifies webhook payloads with constant-time equality", () => {
      const body = JSON.stringify({ eventType: "PRICE_FLOOR", severity: "CRITICAL" });
      const secret = "whsec_test_1234567890";
      const { signatureHeader } = signWebhookPayload(body, secret, 1700000000);

      expect(signatureHeader).toMatch(/^t=1700000000,v1=[a-f0-9]{64}$/);
      expect(verifyWebhookSignature(body, secret, signatureHeader)).toBe(true);
      expect(verifyWebhookSignature(body + " ", secret, signatureHeader)).toBe(false);
      expect(verifyWebhookSignature(body, "wrong-secret", signatureHeader)).toBe(false);
    });
  });
});
