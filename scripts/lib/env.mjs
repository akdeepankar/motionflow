/**
 * @typedef {{ variable: string, value: string, reason: string }} EnvError
 * @typedef {{ relay: any, controllerPort: number, demoPort: number, gamePort: number, productPort: number }} DevConfig
 */

/** @param {Record<string, string | undefined>} env @param {string} name */
const raw = (env, name) => {
  const v = env[name];
  return v === undefined || v.trim() === "" ? undefined : v.trim();
};

/**
 * Parses the dev launcher environment. Relay variables are validated by the
 * relay's own parser (injected, because it is TypeScript and gets bundled).
 * Unset or empty variables take their documented default.
 *
 * @param {Record<string, string | undefined>} env
 * @param {{ parseRelayConfig: (env: Record<string, string | undefined>) => any }} deps
 * @returns {{ ok: true, config: DevConfig } | { ok: false, errors: EnvError[] }}
 */
export function parseDevEnv(env, deps) {
  /** @type {EnvError[]} */
  const errors = [];

  /** @param {string} name @param {number} def */
  const port = (name, def) => {
    const v = raw(env, name);
    if (v === undefined) return def;
    if (!/^\d+$/.test(v) || Number(v) < 1 || Number(v) > 65535) {
      errors.push({ variable: name, value: v, reason: "must be an integer between 1 and 65535" });
      return def;
    }
    return Number(v);
  };
  const controllerPort = port("CONTROLLER_PORT", 5173);
  const demoPort = port("DEMO_PORT", 5174);
  const gamePort = port("GAME_PORT", 5175);
  const productPort = port("PRODUCT_PORT", 5176);

  const relay = deps.parseRelayConfig(env);
  if (!relay.ok) errors.push(...relay.errors);

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, config: { relay: relay.config, controllerPort, demoPort, gamePort, productPort } };
}

/**
 * Default allowed origins: the controller and demo pages on every host name
 * they can be opened with.
 * @param {{ scheme: "http" | "https", hosts: string[], controllerPort: number, demoPort: number, gamePort?: number, productPort?: number }} p
 * @returns {string[]}
 */
export function defaultOrigins({ scheme, hosts, controllerPort, demoPort, gamePort, productPort }) {
  const out = [];
  for (const host of hosts) {
    out.push(`${scheme}://${host}:${controllerPort}`, `${scheme}://${host}:${demoPort}`);
    if (gamePort !== undefined) out.push(`${scheme}://${host}:${gamePort}`);
    if (productPort !== undefined) out.push(`${scheme}://${host}:${productPort}`);
  }
  return [...new Set(out)];
}
