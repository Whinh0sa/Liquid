import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import pg from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const SSL_REQUEST_CODE = 80877103;

interface MockPgTlsServer {
  port: number;
  state: {
    sslRequestReceived: boolean;
    tlsHandshakeCompleted: boolean;
    startupReceived: boolean;
  };
  close: () => Promise<void>;
}

function startMockPgTlsServer(key: string, cert: string): Promise<MockPgTlsServer> {
  const state = {
    sslRequestReceived: false,
    tlsHandshakeCompleted: false,
    startupReceived: false,
  };

  const server = net.createServer((socket) => {
    socket.once("data", (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length >= 8 && buf.readInt32BE(4) === SSL_REQUEST_CODE) {
        state.sslRequestReceived = true;
        socket.write("S");

        const tlsSocket = new tls.TLSSocket(socket, {
          isServer: true,
          key,
          cert,
        });

        tlsSocket.once("secure", () => {
          state.tlsHandshakeCompleted = true;
        });

        tlsSocket.once("data", () => {
          state.startupReceived = true;
          tlsSocket.end();
        });

        tlsSocket.on("error", () => {
          // Expected when client aborts TLS handshake on untrusted certificates.
        });
      } else {
        state.startupReceived = true;
        socket.end();
      }
    });

    socket.on("error", () => {
      // Ignore abrupt client disconnects during failed handshakes.
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        reject(new Error("Failed to bind mock PostgreSQL TLS server"));
        return;
      }
      resolve({
        port: address.port,
        state,
        close: () =>
          new Promise<void>((res) => {
            server.close(() => res());
          }),
      });
    });
  });
}

describe("PostgreSQL TLS verification", () => {
  let tmpDir: string;
  let untrustedKey: string;
  let untrustedCert: string;
  let trustedKey: string;
  let trustedCert: string;

  const originalDatabaseUrl = process.env.DATABASE_URL;
  const originalDatabaseCaCert = process.env.DATABASE_CA_CERT;
  const activeServers: MockPgTlsServer[] = [];
  const activePools: pg.Pool[] = [];

  beforeAll(() => {
    tmpDir = mkdtempSync(path.join(os.tmpdir(), "liquid-pg-tls-test-"));

    const untrustedKeyPath = path.join(tmpDir, "untrusted-key.pem");
    const untrustedCertPath = path.join(tmpDir, "untrusted-cert.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        untrustedKeyPath,
        "-out",
        untrustedCertPath,
        "-days",
        "1",
        "-subj",
        "/CN=untrusted-attacker.invalid",
      ],
      { stdio: "ignore" },
    );
    untrustedKey = readFileSync(untrustedKeyPath, "utf8");
    untrustedCert = readFileSync(untrustedCertPath, "utf8");

    const trustedKeyPath = path.join(tmpDir, "trusted-key.pem");
    const trustedCertPath = path.join(tmpDir, "trusted-cert.pem");
    execFileSync(
      "openssl",
      [
        "req",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        trustedKeyPath,
        "-out",
        trustedCertPath,
        "-days",
        "1",
        "-subj",
        "/CN=localhost",
        "-addext",
        "subjectAltName=DNS:localhost,IP:127.0.0.1",
      ],
      { stdio: "ignore" },
    );
    trustedKey = readFileSync(trustedKeyPath, "utf8");
    trustedCert = readFileSync(trustedCertPath, "utf8");
  });

  afterEach(async () => {
    while (activePools.length > 0) {
      const p = activePools.pop();
      await p?.end().catch(() => {});
    }
    while (activeServers.length > 0) {
      const s = activeServers.pop();
      await s?.close();
    }

    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }

    if (originalDatabaseCaCert === undefined) {
      delete process.env.DATABASE_CA_CERT;
    } else {
      process.env.DATABASE_CA_CERT = originalDatabaseCaCert;
    }

    vi.resetModules();
  });

  afterAll(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("aborts TLS handshake on a self-signed certificate before sending StartupMessage", async () => {
    const server = await startMockPgTlsServer(untrustedKey, untrustedCert);
    activeServers.push(server);

    process.env.DATABASE_URL = `postgresql://canary_user:canary_pass@127.0.0.1:${server.port}/canary_db`;
    delete process.env.DATABASE_CA_CERT;
    vi.resetModules();

    const { pool } = await import("./db.js");
    activePools.push(pool);

    await expect(pool.query("SELECT 1")).rejects.toThrow(
      /self-signed certificate|unable to verify|certificate|ERR_TLS_CERT_ALTNAME_INVALID/i,
    );

    expect(server.state.sslRequestReceived).toBe(true);
    expect(server.state.tlsHandshakeCompleted).toBe(false);
    expect(server.state.startupReceived).toBe(false);
  });

  it("accepts a private CA configured via DATABASE_CA_CERT even when sslmode=verify-full is set", async () => {
    const server = await startMockPgTlsServer(trustedKey, trustedCert);
    activeServers.push(server);

    process.env.DATABASE_URL = `postgresql://canary_user:canary_pass@localhost:${server.port}/canary_db?sslmode=verify-full`;
    process.env.DATABASE_CA_CERT = trustedCert.replace(/\n/g, "\\n");
    vi.resetModules();

    const { pool } = await import("./db.js");
    activePools.push(pool);

    // Mock server closes the socket after receiving StartupMessage, so query fails
    // with connection termination rather than a TLS verification error.
    await expect(pool.query("SELECT 1")).rejects.toThrow();

    expect(server.state.sslRequestReceived).toBe(true);
    expect(server.state.tlsHandshakeCompleted).toBe(true);
    expect(server.state.startupReceived).toBe(true);
  });

  it("preserves explicit sslmode=disable for local plaintext connections", async () => {
    process.env.DATABASE_URL = "postgresql://dev:dev@127.0.0.1:5432/liquid?sslmode=disable";
    delete process.env.DATABASE_CA_CERT;
    vi.resetModules();

    const { createPoolConfig } = await import("./db.js");
    const config = createPoolConfig(process.env.DATABASE_URL);
    const client = new pg.Client(config);

    expect(client.ssl).toBe(false);
  });
});
