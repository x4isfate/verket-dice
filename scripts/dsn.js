import { MODULE_ID, DSN_CATEGORY, FONT_FAMILY, FONT_FILE, PIXEL_FONT_FAMILY, PIXEL_FONT_FILE, SKIN_DIR } from "./const.js";
import { registerPixel } from "./pixel.js";
import { textureUrl, bumpUrl } from "./texture.js";
import { normalizeSkin, catalogSkins } from "./catalog.js";
import { SFX_ID, twentyClass } from "./twenty.js";

/**
 * Dice So Nice integration. Everything here is a no-op when DSN is absent.
 *
 * A bundled skin becomes three DSN things:
 *  - a texture `verket-tex-<id>` (one face of its art), for dice the skin has no art for;
 *  - a hidden colorset `verket-<id>`: colours, material, font, that texture;
 *  - a hidden dice system `verket-<id>` whose presets put a different painted face behind
 *    every number (backgrounds), with bump and, for the glowing skins, emissive maps.
 * Hidden means the DSN pickers do not list them: they are worn through this module,
 * after the site confirms the die. A saved choice still renders, on every client.
 */

const registered = new Set();
export const dsnActive = () => !!game.modules.get("dice-so-nice")?.active;
export const dsn = () => game.dice3d ?? null;
export const colorsetName = skin => `verket-${skin.id}`;
export const systemName = skin => `verket-${skin.id}`;
export const textureName = skin => `verket-tex-${skin.id}`;
// A role nobody has: listing a system for it only keeps it out of every picker.
const HIDDEN_ROLE = "verket-hidden";

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String(a + i));
// Numbered dice that get face art. Labels follow the DSN standard presets; font sizes
// are tuned for the wide Verket font (about 0.63 of DSN's own).
const DICE = {
  d2: { labels: ["1", "2"], fontScale: 0.65 },
  d4: { labels: range(1, 4), fontScale: 0.65 },
  d6: { labels: range(1, 6), fontScale: 0.82 },
  d8: { labels: range(1, 8), fontScale: 0.69 },
  d10: { labels: [...range(1, 9), "0"], fontScale: 0.69 },
  d12: { labels: range(1, 12), fontScale: 0.69 },
  d20: { labels: range(1, 20), fontScale: 0.62 },
  d100: { labels: ["10", "20", "30", "40", "50", "60", "70", "80", "90", "00"], fontScale: 0.52 }
};
export const SKINNED_TYPES = Object.keys(DICE);

const hexNumber = h => (typeof h === "string" && /^#[0-9a-f]{6}$/i.test(h) ? parseInt(h.slice(1), 16) : 0);

// Dice that share a face shape with another type.
const SHAPE_OF = { d100: "d10" };

/**
 * Face art for one die type: the skin's variants spread over the faces, neighbours differ.
 * Skins with `look.shapes` are painted per face shape (triangle, kite, pentagon...) so that
 * the pattern meets across every edge; their art sits in `<skin>/<shape>/`, with at most
 * one variant per face of that shape.
 */
export function faceArt(skin, type) {
  const { variants, glow, shapes, perFace } = skin.look;
  const n = DICE[type].labels.length;
  const off = SKINNED_TYPES.indexOf(type) * 3;
  const shape = SHAPE_OF[type] ?? type;
  // perFace: one tile for each face of the shape, in the order of the labels, painted for
  // that face's place on the die (Жребий: its orbits run on across the edges)
  const count = perFace ? DICE[shape].labels.length : shapes ? Math.min(variants, DICE[shape].labels.length) : variants;
  const dir = shapes || perFace ? `${SKIN_DIR}/${skin.id}/${shape}` : `${SKIN_DIR}/${skin.id}`;
  const index = i => (perFace ? i % count : (i * 5 + off) % count);
  const pick = kind => Array.from({ length: n }, (_, i) => `${dir}/${kind}-${index(i)}.webp`);
  const art = { labels: pick("face"), bumpMaps: pick("bump") };
  if (glow) art.emissiveMaps = pick("glow");
  return art;
}

const FONT_FILES = { [FONT_FAMILY]: FONT_FILE, [PIXEL_FONT_FAMILY]: PIXEL_FONT_FILE };
const OUR_FONTS = Object.keys(FONT_FILES);

/** The font of a bundled look: the Verket font, or the square digits of the pixel dice. */
export const fontOf = look => (look?.font === "pixel" ? PIXEL_FONT_FAMILY : FONT_FAMILY);

/** Make a Verket font usable on canvas before DSN draws any label with it. */
const fontReady = new Map();
export function ensureFont(family = FONT_FAMILY) {
  if (!FONT_FILES[family]) return Promise.resolve(false);
  if (!fontReady.has(family)) fontReady.set(family, (async () => {
    try {
      if (!document.fonts.check(`32px ${family}`, "0")) {
        const face = new FontFace(family, `url(${foundry.utils.getRoute(FONT_FILES[family])})`);
        document.fonts.add(await face.load());
      }
      await document.fonts.load(`32px ${family}`, "0123456789");
      return true;
    } catch (err) {
      console.warn(`${MODULE_ID} | font ${family}`, err);
      return false;
    }
  })());
  return fontReady.get(family);
}

let DiceSystemClass;
async function diceSystemClass() {
  if (DiceSystemClass !== undefined) return DiceSystemClass;
  try {
    DiceSystemClass = (await import("../../dice-so-nice/api.js")).DiceSystem ?? null;
  } catch (err) {
    console.warn(`${MODULE_ID} | Dice So Nice api.js not found, Verket systems will be listed in the picker`, err);
    DiceSystemClass = null;
  }
  return DiceSystemClass;
}

async function addSystem(d3d, skin) {
  const id = systemName(skin);
  if (d3d.DiceFactory?.systems?.has?.(id)) return id;
  const name = `Verket: ${skin.name}`;
  const DiceSystem = await diceSystemClass();
  if (DiceSystem) {
    const system = new DiceSystem(id, name, "default", DSN_CATEGORY);
    system.includeRoles?.(HIDDEN_ROLE);
    // the pixel dice: DSN's light turned into the skin's few inks (scripts/pixel.js)
    if (skin.look?.pixel && !registerPixel(system, skin)) console.warn(`${MODULE_ID} | this Dice So Nice has no shader callbacks: ${skin.id} keeps smooth light`);
    d3d.addSystem(system, "default");
  } else {
    d3d.addSystem({ id, name, group: DSN_CATEGORY }, "default");
  }
  const look = skin.look;
  const font = fontOf(look);
  for (const [type, { labels, fontScale }] of Object.entries(DICE)) {
    const art = faceArt(skin, type);
    const preset = {
      type, labels, system: id, colorset: colorsetName(skin), font,
      fontScale: look.fontScale?.[type] ?? look.fontScale?.default ?? fontScale,
      backgrounds: art,
      // DSN only registers background bump/emissive maps when the preset has its own
      // list of the same length; empty entries mean "no image, draw the number".
      bumpMaps: labels.map(() => "")
    };
    if (art.emissiveMaps) {
      preset.emissiveMaps = labels.map(() => "");
      preset.emissive = hexNumber(look.emissive) || 0xffffff;
      preset.emissiveIntensity = look.emissiveIntensity;
    }
    d3d.addDicePreset(preset, type);
  }
  return id;
}

/**
 * Register a skin with DSN: texture, colorset and, for bundled art, the dice system.
 * Safe to call often. Skins the site knows but the module has no art for get the
 * colorset with a texture drawn from their colours.
 */
export async function registerSkin(skin) {
  const d3d = dsn();
  if (!d3d || !skin) return null;
  const name = colorsetName(skin);
  const look = skin.look;
  const key = `${name}|${skin.colors.light}|${skin.colors.dark}|${skin.colors.number}|${JSON.stringify(skin.textures)}|${JSON.stringify(skin.bump)}|${!!look}`;
  if (registered.has(key)) return name;
  if (look) await ensureFont(fontOf(look));

  const tex = textureName(skin);
  try {
    await d3d.addTexture(tex, { name: `Verket: ${skin.name}`, composite: "source-over", source: textureUrl(skin, "d20"), bump: bumpUrl(skin, "d20") });
  } catch (err) {
    console.warn(`${MODULE_ID} | addTexture ${tex}`, err);
  }
  await d3d.addColorset({
    name,
    description: `Verket: ${skin.name}`,
    category: DSN_CATEGORY,
    foreground: look?.number ?? skin.colors.number,
    background: skin.colors.dark,
    outline: look ? look.outline : skin.colors.dark,
    edge: look?.edge ?? skin.colors.light,
    texture: tex,
    material: look?.material ?? skin.material,
    font: look ? fontOf(look) : "Arial",
    visibility: "hidden"
  }, "default");
  if (look) {
    try {
      await addSystem(d3d, skin);
    } catch (err) {
      console.error(`${MODULE_ID} | dice system for ${skin.id}`, err);
    }
  }
  registered.add(key);
  return name;
}

/** Every bundled skin, so any player's worn die renders on this client. */
export async function registerBundled() {
  for (const skin of catalogSkins()) await registerSkin(skin);
}

/** Load the face art of a skin ahead of its first roll. */
export async function preload(skin) {
  const d3d = dsn();
  if (!d3d?.preloadPresets || !skin?.look) return;
  try { await d3d.preloadPresets(systemName(skin)); } catch (err) { console.warn(`${MODULE_ID} | preload ${skin.id}`, err); }
}

const ours = v => typeof v === "string" && v.startsWith("verket-");
const wearsOurs = app => !!app?.global && (ours(app.global.colorset) || ours(app.global.system) || ours(app.global.texture));

/** setFlag merges into the stored object, so removed keys would survive: replace it whole. */
async function replaceAppearance(user, value) {
  await user.unsetFlag("dice-so-nice", "appearance");
  if (value) await user.setFlag("dice-so-nice", "appearance", value);
}

/**
 * Put the skin on the user's dice (DSN appearance flag, which DSN syncs to others).
 * The look the user had before is kept in a flag and comes back on takeOff. Per-type
 * looks for the skinned dice are dropped while the skin is on, or the d20 the player
 * once styled apart would not change.
 */
export async function wearSkin(skin, user = game.user) {
  if (!dsnActive()) throw new Error(game.i18n.localize("VERKET_DICE.Error.NoDsn"));
  const name = await registerSkin(skin);
  const look = skin.look;
  const current = user.getFlag("dice-so-nice", "appearance") ?? null;
  if (!wearsOurs(current)) await user.setFlag(MODULE_ID, "dsnBackup", { appearance: current ? foundry.utils.deepClone(current) : null });
  const appearance = foundry.utils.deepClone(current ?? {});
  for (const type of SKINNED_TYPES) delete appearance[type];
  appearance.global = {
    ...(appearance.global ?? {}),
    system: look ? systemName(skin) : "standard",
    colorset: name,
    labelColor: look?.number ?? skin.colors.number,
    diceColor: skin.colors.dark,
    outlineColor: look ? look.outline : skin.colors.dark,
    edgeColor: look?.edge ?? skin.colors.light,
    texture: textureName(skin),
    material: look?.material ?? skin.material,
    font: look ? fontOf(look) : (!appearance.global?.font || OUR_FONTS.includes(appearance.global.font) ? "auto" : appearance.global.font)
  };
  await replaceAppearance(user, appearance);
  preload(skin);
  return name;
}

/** Take a Verket skin off the DSN look: the user's earlier look comes back. */
export async function clearSkin(user = game.user) {
  const app = user.getFlag("dice-so-nice", "appearance");
  const backup = user.getFlag(MODULE_ID, "dsnBackup");
  if (!wearsOurs(app)) {
    if (backup) await user.unsetFlag(MODULE_ID, "dsnBackup");
    return false;
  }
  if (backup) {
    await replaceAppearance(user, backup.appearance);
    await user.unsetFlag(MODULE_ID, "dsnBackup");
    return true;
  }
  const next = foundry.utils.deepClone(app);
  for (const k of ["colorset", "texture", "labelColor", "diceColor", "outlineColor", "edgeColor", "material"]) delete next.global[k];
  next.global.system = "standard";
  if (OUR_FONTS.includes(next.global.font)) delete next.global.font;
  await replaceAppearance(user, next);
  return true;
}

/** Skins other users wear that the module has no bundled art for (dice only the site knows). */
export async function registerWornByEveryone() {
  for (const u of game.users) {
    const skin = normalizeSkin(u.getFlag(MODULE_ID, "worn"), "flag");
    if (skin) await registerSkin(skin);
  }
}

/* ---------------- «Двадцатка» ---------------- */

// The DSN effect line: a d20 showing 20 plays our effect, which itself checks the roll.
const TWENTY_LINE = { diceType: "d20", onResult: ["20"], specialEffect: SFX_ID, options: {} };

/**
 * Called synchronously inside diceSoNiceReady: DSN reads default lines right after the
 * hook. Players who never saved their DSN effects get the line from the defaults.
 */
export function addTwentyDefaults(d3d = dsn()) {
  try { (d3d ?? dsn())?.addSFXDefaults?.([foundry.utils.deepClone(TWENTY_LINE)]); }
  catch (err) { console.warn(`${MODULE_ID} | twenty defaults`, err); }
}

/** Register the effect class; DiceSFX lives in DSN's api.js. */
export async function registerTwenty(effectFor) {
  const d3d = dsn();
  if (!d3d?.addSFXMode) return false;
  try {
    const { DiceSFX } = await import("../../dice-so-nice/api.js");
    if (!DiceSFX) return false;
    d3d.addSFXMode(twentyClass(DiceSFX, effectFor));
    return true;
  } catch (err) {
    console.warn(`${MODULE_ID} | twenty effect`, err);
    return false;
  }
}

/**
 * A player who saved their own DSN effects does not get default lines: put ours into
 * their list while they wear a Twenty, and take it out when they stop.
 */
export async function syncTwentyLine(on, user = game.user) {
  if (!dsnActive() || !user.getFlag("dice-so-nice", "saved")?.sfx) return;
  const raw = user.getFlag("dice-so-nice", "sfxList");
  const list = Array.isArray(raw) ? foundry.utils.deepClone(raw) : Object.values(raw ?? {});
  const has = list.some(l => l?.specialEffect === SFX_ID);
  if (on === has) return;
  const next = on ? [...list, foundry.utils.deepClone(TWENTY_LINE)] : list.filter(l => l?.specialEffect !== SFX_ID);
  await user.unsetFlag("dice-so-nice", "sfxList");
  await user.setFlag("dice-so-nice", "sfxList", next);
}
