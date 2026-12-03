const EXCLUDED_PREFIXES = ["docker", "br-", "bridge", "veth", "utun", "vmnet"];

/**
 * @param {string} address
 * @returns {boolean} true for 10/8, 172.16/12 and 192.168/16
 */
export function isPrivateIPv4(address) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(address);
  if (!m) return false;
  const [a = 0, b = 0, c = 0, d = 0] = m.slice(1).map(Number);
  if ([a, b, c, d].some((n) => n > 255)) return false;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * First non-internal private-range IPv4 address on a non-excluded interface.
 * @param {Record<string, Array<{ address: string, family: string | number, internal: boolean }> | undefined>} interfaces
 *   shape of `os.networkInterfaces()`
 * @returns {string | undefined}
 */
export function pickLanIPv4(interfaces) {
  for (const [name, addrs] of Object.entries(interfaces ?? {})) {
    if (EXCLUDED_PREFIXES.some((p) => name.startsWith(p))) continue;
    for (const a of addrs ?? []) {
      const isV4 = a.family === "IPv4" || a.family === 4;
      if (isV4 && !a.internal && isPrivateIPv4(a.address)) return a.address;
    }
  }
  return undefined;
}
