import { MODULE_ID, DEFAULT_API, LEGACY_API } from "./const.js";
import { parseDiceResponse } from "./catalog.js";

/** Error with the site's { error, message } fields. */
export class VerketError extends Error {
  constructor(code, message, status = 0, retryAfter = 0) {
    super(message || code);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

const setting = key => game.settings.get(MODULE_ID, key);

/** The old address of the site counts as the new one: worlds that saved it keep working. */
export function apiUrl(value) {
  const raw = String(value || DEFAULT_API).trim().replace(/\/+$/, "");
  if (LEGACY_API.includes(raw.toLowerCase())) return DEFAULT_API;
  return /^https:\/\//i.test(raw) ? raw : DEFAULT_API;
}

const baseUrl = () => apiUrl(setting("apiUrl"));

export const hasKey = () => /^vk_/.test(String(setting("apiKey") || ""));

async function request(path, { method = "GET", body, auth = true } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth) {
    const key = String(setting("apiKey") || "");
    if (!key) throw new VerketError("no_key", game.i18n.localize("VERKET_DICE.Error.NoKey"));
    headers.Authorization = `Bearer ${key}`;
  }

  let res;
  try {
    res = await fetch(baseUrl() + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "omit", cache: "no-store"
    });
  } catch (err) {
    throw new VerketError("network", game.i18n.localize("VERKET_DICE.Error.Network"));
  }

  let json = null;
  try { json = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const retry = Number(res.headers.get("retry-after")) || 0;
    throw new VerketError(json?.error ?? `http_${res.status}`, json?.message ?? res.statusText, res.status, retry);
  }
  return json;
}

/** Exchange the one-time code from the site's settings for a key and store it on this client. */
export async function link(code) {
  const clean = String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (clean.length !== 8) throw new VerketError("bad_code", game.i18n.localize("VERKET_DICE.Error.BadCode"));
  const app = `Foundry, ${game.world?.title ?? "world"}`.slice(0, 60);
  const json = await request("/link", { method: "POST", body: { code: `${clean.slice(0, 4)}-${clean.slice(4)}`, app }, auth: false });
  const key = json?.key;
  if (typeof key !== "string" || !key.startsWith("vk_")) throw new VerketError("bad_answer", "No key in answer");
  await game.settings.set(MODULE_ID, "apiKey", key);
  return me();
}

export async function unlink() {
  await game.settings.set(MODULE_ID, "apiKey", "");
  await game.settings.set(MODULE_ID, "member", null);
}

/** GET /me — the Verket member this key belongs to. Cached on the client. */
export async function me() {
  const json = await request("/me");
  const member = json && typeof json === "object"
    ? { id: json.id ?? null, nick: typeof json.nick === "string" ? json.nick.slice(0, 40) : "", url: json.url ?? null, role: json.role ?? null }
    : null;
  await game.settings.set(MODULE_ID, "member", member);
  return member;
}

/** Language for names in the site's answers: ru, en or de. */
export function siteLang() {
  const lang = String(game.i18n?.lang ?? "en").slice(0, 2).toLowerCase();
  return ["ru", "en", "de"].includes(lang) ? lang : "en";
}

/**
 * GET /dice?lang= — every die of the site with owned true/false for this key, and the
 * worn one. A site without the route (404) gives { dice: [], worn: null, missing: true }.
 * Other errors are thrown as VerketError: 401 unauthorized, 429 with retryAfter, 502.
 */
export async function fetchDice() {
  const path = "/" + String(setting("dicePath") || "dice").replace(/^\/+/, "");
  const sep = path.includes("?") ? "&" : "?";
  try {
    return { ...parseDiceResponse(await request(`${path}${sep}lang=${siteLang()}`)), missing: false };
  } catch (err) {
    if (err instanceof VerketError && err.status === 404) return { dice: [], worn: null, wornTwenty: false, missing: true };
    throw err;
  }
}
