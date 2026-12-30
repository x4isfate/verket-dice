import { MODULE_ID } from "./const.js";
import { EFFECTS } from "./twenty.js";

/**
 * Die skins. The site answers GET /dice (since 3.2.1) with all its dice:
 *   { "dice": [ { "id": "d-scale", "name": "Чешуя",
 *                 "colors": { "light": "#9db4f2", "dark": "#2a4fc4", "number": "#ffffff" },
 *                 "owned": true, "twenty": true } ],
 *     "worn": "d-scale", "wornTwenty": true }
 * `twenty`: the member owns that die's «Двадцатка» (what it does on a natural 20);
 * `wornTwenty`: the worn die is worn with it.
 * The look of a known die (material, face art, glow) comes from data/catalog.json,
 * never from the site or from another user's flag. normalizeSkin() also takes colors
 * as [light, dark, number] and textures as one URL or a map by die type.
 */

const HEX = /^#[0-9a-f]{6}$/i;
const hex = (v, fallback) => (typeof v === "string" && HEX.test(v.trim()) ? v.trim().toLowerCase() : fallback);
// https, data: images, or a file shipped with this module.
const imageUrl = v => (typeof v === "string" && /^(https:\/\/|data:image\/|modules\/verket-dice\/assets\/[\w./-]+$)/i.test(v.trim()) && !v.includes("..") ? v.trim() : null);
const MATERIALS = ["plastic", "metal", "glass", "wood", "chrome", "pristine", "iridescent", "stone"];
const PATTERNS = ["plain", "hull", "scale", "stars", "specks", "cracks"];

const TYPES = ["d2", "d4", "d6", "d8", "d10", "d12", "d20", "d100", "default"];
/** Per-type numbers within [lo, hi], or null. */
function pickByType(raw, lo, hi, int = false) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  for (const t of TYPES) {
    const v = Number(raw[t]);
    if (Number.isFinite(v) && v >= lo && v <= hi) out[t] = int ? Math.trunc(v) : v;
  }
  return Object.keys(out).length ? out : null;
}

/** The pixel dice: their inks (light to dark does not matter) and squares per face tile. */
function pickPixel(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.inks)) return null;
  const inks = raw.inks.map(c => hex(c, null)).filter(Boolean).slice(0, 16);
  if (inks.length < 2) return null;
  return { inks, grid: pickByType(raw.grid, 4, 64, true) ?? { default: 20 } };
}

/** Look of a bundled skin: material, edge and outline colours, face art variants, glow. */
function pickLook(raw) {
  if (!raw || typeof raw !== "object") return null;
  const variants = Math.max(0, Math.min(16, Math.trunc(Number(raw.variants) || 0)));
  if (!variants) return null;
  const intensity = Number(raw.emissiveIntensity);
  return {
    material: MATERIALS.includes(raw.material) ? raw.material : "plastic",
    edge: hex(raw.edge, null),
    outline: raw.outline === "none" ? "none" : hex(raw.outline, "none"),
    variants,
    glow: raw.glow === true,
    shapes: raw.shapes === true,
    perFace: raw.perFace === true,
    // number colour of the bundled art, when it differs from the site's palette
    number: hex(raw.number, null),
    twenty: EFFECTS.includes(raw.twenty) ? raw.twenty : null,
    // "pixel": the square digits of the pixel dice, with their own sizes per die type
    font: raw.font === "pixel" ? "pixel" : null,
    fontScale: pickByType(raw.fontScale, 0.2, 2),
    pixel: pickPixel(raw.pixel),
    emissive: hex(raw.emissive, null),
    emissiveIntensity: Number.isFinite(intensity) ? Math.max(0, Math.min(3, intensity)) : 1
  };
}

let catalog = [];

/** Load the stub list shipped with the module (data/catalog.json). */
export async function loadCatalog() {
  try {
    const res = await fetch(`modules/${MODULE_ID}/data/catalog.json`, { cache: "no-cache" });
    const json = await res.json();
    catalog = (json.dice ?? []).map(d => normalizeSkin(d, "catalog")).filter(Boolean);
  } catch (err) {
    console.error(`${MODULE_ID} | catalog.json`, err);
    catalog = [];
  }
  return catalog;
}

export const catalogSkins = () => catalog.slice();
export const catalogSkin = id => catalog.find(s => s.id === id) ?? null;

function pickName(name, fallback) {
  if (typeof name === "string") return name.slice(0, 60);
  if (name && typeof name === "object") {
    const lang = game.i18n?.lang ?? "en";
    const v = name[lang] ?? name.en ?? name.ru ?? Object.values(name)[0];
    if (typeof v === "string") return v.slice(0, 60);
  }
  return fallback;
}

function pickTextures(raw) {
  const out = {};
  if (!raw) return out;
  const single = imageUrl(raw);
  if (single) return { default: single };
  if (typeof raw === "object") {
    for (const [k, v] of Object.entries(raw)) {
      const url = imageUrl(v);
      if (url && /^(default|d\d{1,3})$/.test(k)) out[k] = url;
    }
  }
  return out;
}

/**
 * One die from the site (or the stub) → plain skin:
 * { id, name, colors: { light, dark, number }, material, pattern, textures: { d20?, default? }, bump: {…}, source }
 */
export function normalizeSkin(raw, source = "site") {
  const obj = typeof raw === "string" ? { id: raw } : raw;
  if (!obj || typeof obj !== "object") return null;
  const id = String(obj.id ?? "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,40}$/i.test(id)) return null;

  const known = source === "catalog" ? null : catalogSkin(id);
  const look = source === "catalog" ? pickLook(obj.look) : (known?.look ?? null);
  const c = obj.colors ?? null;
  const arr = Array.isArray(c) ? c : null;
  const colors = {
    light: hex(arr?.[0] ?? c?.light, known?.colors.light ?? "#cccccc"),
    dark: hex(arr?.[1] ?? c?.dark ?? c?.base, known?.colors.dark ?? "#333333"),
    number: hex(arr?.[2] ?? c?.number ?? c?.label, known?.colors.number ?? "#ffffff")
  };

  return {
    id,
    // Site answer: owned true/false per die. Missing means "owned" (a list of own dice only).
    owned: obj.owned !== false,
    // Site answer and worn flag: the member owns this die's Twenty (flag: wears it).
    twenty: source !== "catalog" && obj.twenty === true,
    name: pickName(obj.name, known?.name ?? id),
    colors,
    material: MATERIALS.includes(obj.material) ? obj.material : (known?.material ?? "plastic"),
    pattern: PATTERNS.includes(obj.pattern) ? obj.pattern : (known?.pattern ?? "plain"),
    textures: { ...(known?.textures ?? {}), ...pickTextures(obj.textures ?? obj.texture) },
    bump: { ...(known?.bump ?? {}), ...pickTextures(obj.bump ?? obj.bumps) },
    // Bundled art only: a die the module ships gets its own Dice So Nice system.
    look,
    preview: source === "catalog" ? imageUrl(obj.preview) : (known?.preview ?? null),
    source
  };
}

/** Parse a GET /dice answer in any of the shapes the site may use. */
export function parseDiceResponse(json) {
  const list = Array.isArray(json) ? json : (json?.dice ?? json?.skins ?? json?.items ?? []);
  const dice = (Array.isArray(list) ? list : []).map(d => normalizeSkin(d, "site")).filter(Boolean);
  const worn = typeof json?.worn === "string" ? json.worn : null;
  const ok = dice.some(d => d.id === worn && d.owned);
  return { dice, worn: ok ? worn : null, wornTwenty: ok && json?.wornTwenty === true };
}
