import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { pickLanIPv4 } from "./lib/lan.mjs";

export const CERT_FILES = {
  ca: "ca.pem",
  caKey: "ca-key.pem",
  cert: "server.pem",
  key: "server-key.pem",
};

/**
 * Creates a local CA and a server certificate signed by it.
 * The server certificate lists localhost, 127.0.0.1 and the LAN IPv4 as SANs,
 * has EKU serverAuth, and is valid for 825 days (the iOS maximum).
 *
 * @param {{ outDir: string, lanIp?: string, run?: (cmd: string, args: string[]) => void }} opts
 */
export function generateCerts({ outDir, lanIp, run = (cmd, args) => void execFileSync(cmd, args, { stdio: "pipe" }) }) {
  mkdirSync(outDir, { recursive: true });
  /** @param {string} name */
  const f = (name) => join(outDir, name);
  const sans = ["DNS:localhost", "IP:127.0.0.1", ...(lanIp ? [`IP:${lanIp}`] : [])].join(",");

  run("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", f(CERT_FILES.caKey), "-out", f(CERT_FILES.ca),
    "-days", "3650", "-subj", "/CN=MotionFlow Dev CA",
    "-addext", "basicConstraints=critical,CA:TRUE",
    "-addext", "keyUsage=critical,keyCertSign,cRLSign",
  ]);
  run("openssl", [
    "req", "-newkey", "rsa:2048", "-nodes",
    "-keyout", f(CERT_FILES.key), "-out", f("server.csr"),
    "-subj", "/CN=localhost",
  ]);
  writeFileSync(
    f("server.ext"),
    [
      "basicConstraints=CA:FALSE",
      "keyUsage=critical,digitalSignature,keyEncipherment",
      "extendedKeyUsage=serverAuth",
      `subjectAltName=${sans}`,
      "",
    ].join("\n"),
  );
  run("openssl", [
    "x509", "-req", "-in", f("server.csr"),
    "-CA", f(CERT_FILES.ca), "-CAkey", f(CERT_FILES.caKey), "-CAcreateserial",
    "-out", f(CERT_FILES.cert), "-days", "825", "-sha256", "-extfile", f("server.ext"),
  ]);
  for (const tmp of ["server.csr", "server.ext", "ca.srl"]) rmSync(f(tmp), { force: true });
  for (const key of [CERT_FILES.key, CERT_FILES.caKey]) {
    try {
      chmodSync(f(key), 0o600);
    } catch {
      // not supported on this platform
    }
  }
  return { dir: outDir, sans };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const lanIp = pickLanIPv4(networkInterfaces());
  try {
    execFileSync("openssl", ["version"], { stdio: "pipe" });
  } catch {
    console.error("openssl was not found on PATH. Install OpenSSL, or use mkcert (see docs/dev-tls.md).");
    process.exit(1);
  }
  try {
    const { dir, sans } = generateCerts({ outDir: join(root, ".certs"), lanIp });
    console.log(`Certificates written to ${dir}`);
    console.log(`Subject alternative names: ${sans}`);
    if (!lanIp) console.warn("Warning: no LAN IPv4 address found; phones will not be able to use this certificate.");
    console.log(`Install ${join(dir, CERT_FILES.ca)} on your phone and trust it (see docs/dev-tls.md).`);
  } catch (error) {
    console.error(`Certificate generation failed: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
