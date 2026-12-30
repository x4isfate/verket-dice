import { MODULE_ID, DEFAULT_API, LEGACY_API, FONT_FAMILY, FONT_FILE, PIXEL_FONT_FAMILY, PIXEL_FONT_FILE } from "./const.js";
import { loadCatalog, catalogSkins, normalizeSkin } from "./catalog.js";
import * as client from "./client.js";
import { textureUrl, bumpUrl, drawTexture, previewSvg } from "./texture.js";
import * as dice from "./dsn.js";
import { VerketDicePanel } from "./panel.js";

/**
 * Skins this client knows. `site` is the last GET /dice answer: every die with owned
 * true/false, as the site confirms for this member's key. Only owned dice can be worn;
 * in test mode the GM unlocks the whole bundled list.
 *
 * The site is asked on world entry, on Refresh and right before wearing, never cached
 * for good. 401: the key is dead, skins come off. 429: wait Retry-After. 502 or no
 * network: keep the last answer and try again next time.
 *
 * «Двадцатка» (Twenty): what a die does on a natural 20. The site says per die whether
 * the member owns it (`twenty`) and whether the worn die is worn with it (`wornTwenty`).
 * Here it is a `twenty` field of the worn flag, on by default when owned.
 */
const state = { site: [], worn: null, wornTwenty: false, missing: false, loadedAt: 0, retryAt: 0, error: null };
const testMode = () => game.settings.get(MODULE_ID, "testCatalog");
const L = (k, d) => (d ? game.i18n.format(`VERKET_DICE.${k}`, d) : game.i18n.localize(`VERKET_DICE.${k}`));

let catalogReady = null;
const catalog = () => (catalogReady ??= loadCatalog());

/** Owned (or test-mode) skins first, then the locked ones, each with `owned`. */
function allDice() {
  const list = state.site.map(s => ({ ...s, owned: s.owned || testMode() }));
  for (const s of catalogSkins()) {
    if (!list.some(o => o.id === s.id)) list.push({ ...s, owned: testMode() });
  }
  return list.sort((a, b) => Number(b.owned) - Number(a.owned));
}
const available = () => allDice().filter(s => s.owned);

/** Can this skin be worn with its Twenty: the effect is in the module and the site confirms it. */
function twentyOwned(id) {
  const skin = getDie(id);
  if (!skin?.owned || !skin.look?.twenty) return false;
  return testMode() || state.site.some(s => s.id === id && s.owned && s.twenty);
}
const wornFlag = (user = game.user) => user.getFlag(MODULE_ID, "worn") ?? null;

/** Ask the site for the member's dice. Throws VerketError; keeps the last answer on 429/502. */
async function refresh() {
  await catalog();
  if (!client.hasKey()) { Object.assign(state, { site: [], worn: null, wornTwenty: false, missing: false, loadedAt: 0, error: null }); return available(); }
  if (state.retryAt > Date.now()) {
    const s = Math.ceil((state.retryAt - Date.now()) / 1000);
    throw new client.VerketError("too_many_requests", L("Error.TooMany", { s }), 429, s);
  }
  let res;
  try {
    res = await client.fetchDice();
  } catch (err) {
    state.error = err.code ?? "error";
    if (err.status === 401) await dropKey();
    else if (err.status === 429) state.retryAt = Date.now() + (err.retryAfter || 60) * 1000;
    throw err;
  }
  Object.assign(state, { site: res.dice, worn: res.worn, wornTwenty: res.wornTwenty === true, missing: res.missing, loadedAt: Date.now(), error: null });
  for (const s of state.site) if (s.owned && !s.look) await dice.registerSkin(s);
  // Took the die off on the site, or lost it: take it off here too.
  const wornHere = game.user.getFlag(MODULE_ID, "worn")?.id;
  if (wornHere && !res.missing && !testMode() && !available().some(s => s.id === wornHere)) await takeOff();
  else if (wornHere && !res.missing) await syncTwenty();
  Hooks.callAll(`${MODULE_ID}.refreshed`, available());
  return available();
}

/**
 * Keep the worn flag's Twenty in line with the site: off when it is no longer owned;
 * when the same die is worn on the site and its Twenty was switched there, follow it.
 * A switch made here stays until the site changes its own.
 */
async function syncTwenty() {
  const flag = wornFlag();
  if (!flag) return;
  const owned = twentyOwned(flag.id);
  let twenty = flag.twenty === true && owned;
  let siteTwenty = flag.siteTwenty;
  if (!testMode() && state.worn === flag.id) {
    if (state.wornTwenty !== flag.siteTwenty) twenty = state.wornTwenty && owned;
    siteTwenty = state.wornTwenty;
  }
  if (twenty === (flag.twenty === true) && siteTwenty === flag.siteTwenty) return;
  await game.user.setFlag(MODULE_ID, "worn", { ...flag, twenty, siteTwenty });
  await dice.syncTwentyLine(twenty);
  Hooks.callAll(`${MODULE_ID}.worn`, getDie(flag.id), game.user);
}

/** The site no longer accepts the key: forget it and take the skin off. */
async function dropKey() {
  await client.unlink();
  Object.assign(state, { site: [], worn: null, wornTwenty: false, loadedAt: 0 });
  if (!testMode()) await takeOff();
  ui.notifications?.warn(L("Error.KeyDropped"));
}

async function listDice({ refresh: force = false, all = false } = {}) {
  await catalog();
  if (force || (client.hasKey() && !state.loadedAt)) {
    try { await refresh(); } catch (err) { console.warn(`${MODULE_ID} | refresh`, err); }
  }
  return all ? allDice() : available();
}

/** Does the site confirm this die for the linked member? Asks the site again when refresh is set. */
async function owns(id, { refresh: force = false } = {}) {
  await listDice({ refresh: force });
  return available().some(s => s.id === id);
}

/** A skin by id ("d-lava"), owned or not; check `.owned`. */
function getDie(id) {
  return allDice().find(s => s.id === id) ?? null;
}

/**
 * Texture of a skin for a die type.
 * format: "url" (default) — file path, https or data: URL; "bump" — height map URL;
 * "preview" — a rendered d20 picture of a bundled skin; "faces" — every face of the
 * bundled art for that die type { labels, bumpMaps, emissiveMaps? };
 * "image" — loaded HTMLImageElement; "pixi" — a PIXI texture through Foundry's loader.
 */
async function getTexture(id, { dieType = "d20", format = "url" } = {}) {
  const skin = typeof id === "object" ? id : getDie(id);
  if (!skin) return null;
  const url = textureUrl(skin, dieType);
  if (format === "url") return url;
  if (format === "bump") return bumpUrl(skin, dieType) || null;
  if (format === "preview") return skin.preview ?? null;
  if (format === "faces") return skin.look && dice.SKINNED_TYPES.includes(dieType) ? dice.faceArt(skin, dieType) : null;
  if (format === "image") {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = url;
    await img.decode();
    return img;
  }
  if (format === "pixi") {
    const load = foundry.canvas?.loadTexture ?? globalThis.loadTexture;
    return load ? load(url) : PIXI.Texture.from(url);
  }
  throw new Error(`Unknown format: ${format}`);
}

/**
 * Wear a skin: Dice So Nice appearance + a user flag so other clients can draw it.
 * twenty: wear it with its Twenty. By default as on the site when it is the die worn
 * there, otherwise on whenever the member owns it.
 */
async function wear(id, { twenty } = {}) {
  const skinId = typeof id === "object" ? id.id : id;
  // Ask the site right before wearing, so a die taken back on the site cannot be put on.
  // If the site is down or busy, the last answer it gave decides.
  if (!testMode()) {
    try { await refresh(); }
    catch (err) { if (err.status === 401 || !state.loadedAt) throw err; }
  }
  await catalog();
  if (!available().some(s => s.id === skinId)) throw new Error(L("Error.NotOwned"));
  const skin = getDie(skinId);
  const keep = m => Object.fromEntries(Object.entries(m ?? {}).filter(([, v]) => !v.startsWith("data:")));
  const { look, preview, ...rest } = skin;
  const owned = twentyOwned(skinId);
  const siteSame = !testMode() && state.worn === skinId;
  const on = owned && (typeof twenty === "boolean" ? twenty : siteSame ? state.wornTwenty : true);
  const stored = { ...rest, twenty: on, siteTwenty: siteSame ? state.wornTwenty : null, textures: keep(skin.textures), bump: keep(skin.bump) };
  await game.user.unsetFlag(MODULE_ID, "worn");
  await game.user.setFlag(MODULE_ID, "worn", stored);
  if (dice.dsnActive()) {
    await dice.wearSkin(skin);
    await dice.syncTwentyLine(on);
  }
  Hooks.callAll(`${MODULE_ID}.worn`, skin, game.user);
  return skin;
}

/** Switch the worn die's Twenty on or off. */
async function setTwenty(on) {
  const flag = wornFlag();
  if (!flag) throw new Error(L("Error.NothingWorn"));
  if (on && !twentyOwned(flag.id)) throw new Error(L("Error.NoTwenty"));
  await game.user.setFlag(MODULE_ID, "worn", { ...flag, twenty: !!on });
  await dice.syncTwentyLine(!!on);
  Hooks.callAll(`${MODULE_ID}.worn`, getDie(flag.id), game.user);
  return !!on;
}

/**
 * The effect for a die that came up 20, or null. The die must show a Verket skin with
 * an effect, and its roller must wear that skin with the Twenty on. Called on every
 * client that shows the roll.
 */
function effectFor(mesh, options) {
  const system = mesh?.userData?.system;
  if (typeof system !== "string" || !system.startsWith("verket-")) return null;
  const type = mesh.notation?.type;
  if (type && type !== "d20") return null;
  const wearsIt = u => {
    const f = u ? wornFlag(u) : null;
    return !!f && dice.systemName(f) === system;
  };
  let roller = game.messages?.get(options?._messageId)?.author ?? null;
  if (!roller) roller = wearsIt(game.user) ? game.user : game.users.find(u => wearsIt(u) && wornFlag(u).twenty) ?? null;
  if (!wearsIt(roller)) return null;
  const flag = wornFlag(roller);
  if (flag.twenty !== true) return null;
  const skin = catalogSkins().find(s => s.id === flag.id);
  return skin?.look?.twenty ?? null;
}

async function takeOff() {
  const had = !!wornFlag();
  await game.user.unsetFlag(MODULE_ID, "worn");
  if (dice.dsnActive()) {
    await dice.clearSkin(game.user);
    if (had) await dice.syncTwentyLine(false);
  }
  Hooks.callAll(`${MODULE_ID}.worn`, null, game.user);
}

const api = {
  /** Link with the one-time code; if the member wears a die on the site, wear it here too. */
  connect: async code => {
    const m = await client.link(code);
    state.retryAt = 0;
    await listDice({ refresh: true });
    if (state.worn && !game.user.getFlag(MODULE_ID, "worn") && available().some(s => s.id === state.worn)) {
      try { await wear(state.worn); } catch (err) { console.warn(`${MODULE_ID} | wear site die`, err); }
    }
    return m;
  },
  disconnect: async () => { await client.unlink(); Object.assign(state, { site: [], worn: null, wornTwenty: false, loadedAt: 0, error: null }); if (!testMode()) await takeOff(); },
  status: () => ({
    linked: client.hasKey(),
    member: game.settings.get(MODULE_ID, "member"),
    siteServesDice: !state.missing,
    worn: wornFlag()?.id ?? null,
    twenty: wornFlag()?.twenty === true,
    siteWorn: state.worn,
    siteWornTwenty: state.wornTwenty,
    checkedAt: state.loadedAt || null,
    error: state.error
  }),
  me: () => client.me(),
  refresh,
  listDice,
  getDie,
  owns,
  getTexture,
  wear,
  takeOff,
  setTwenty,
  hasTwenty: twentyOwned,
  /** Which Twenty a DSN die mesh would play now ("ice", …) or null; for macros and checks. */
  twentyEffect: (mesh, options = {}) => effectFor(mesh, options),
  catalog: () => catalogSkins(),
  normalizeSkin,
  drawTexture,
  previewSvg,
  openPanel: () => new VerketDicePanel(api).render({ force: true })
};

Hooks.once("init", () => {
  const s = (key, data) => game.settings.register(MODULE_ID, key, data);
  s("apiKey", { scope: "client", config: false, type: String, default: "" });
  s("member", { scope: "client", config: false, type: Object, default: null });
  s("apiUrl", {
    name: "VERKET_DICE.Settings.ApiUrl.Name", hint: "VERKET_DICE.Settings.ApiUrl.Hint",
    scope: "world", config: true, type: String, default: DEFAULT_API, restricted: true
  });
  s("dicePath", {
    name: "VERKET_DICE.Settings.DicePath.Name", hint: "VERKET_DICE.Settings.DicePath.Hint",
    scope: "world", config: true, type: String, default: "dice", restricted: true
  });
  s("testCatalog", {
    name: "VERKET_DICE.Settings.TestCatalog.Name", hint: "VERKET_DICE.Settings.TestCatalog.Hint",
    scope: "world", config: true, type: Boolean, default: false, restricted: true
  });
  game.settings.registerMenu(MODULE_ID, "panel", {
    name: "VERKET_DICE.Panel.Title", label: "VERKET_DICE.Panel.Open", hint: "VERKET_DICE.Panel.Hint",
    icon: "fa-solid fa-dice-d20", type: VerketDicePanel, restricted: false
  });
  // The dice font, so Foundry and Dice So Nice see it as an available family.
  CONFIG.fontDefinitions[FONT_FAMILY] = { editor: false, fonts: [{ urls: [FONT_FILE], weight: 400 }] };
  CONFIG.fontDefinitions[PIXEL_FONT_FAMILY] = { editor: false, fonts: [{ urls: [PIXEL_FONT_FILE], weight: 400 }] };
  game.modules.get(MODULE_ID).api = api;
});

// Dice So Nice: register every bundled skin (hidden), so anyone's worn die renders here.
Hooks.once("diceSoNiceReady", async d3d => {
  // Default effect line first: DSN reads the defaults right after this hook returns.
  dice.addTwentyDefaults(d3d);
  const twenty = dice.registerTwenty(effectFor);
  await catalog();
  await dice.ensureFont();
  await dice.registerBundled();
  await dice.registerWornByEveryone();
  const worn = normalizeSkin(game.user.getFlag(MODULE_ID, "worn"), "flag");
  if (worn) dice.preload(worn);
  await twenty;
});

/** The site moved to verket.club (0.6.0): a world that saved the old address gets the new one. The key stays. */
async function moveApiUrl() {
  if (!game.user.isGM) return;
  const saved = String(game.settings.get(MODULE_ID, "apiUrl") || "").trim().replace(/\/+$/, "").toLowerCase();
  if (!LEGACY_API.includes(saved)) return;
  try { await game.settings.set(MODULE_ID, "apiUrl", DEFAULT_API); } catch (err) { console.warn(`${MODULE_ID} | apiUrl`, err); }
}

Hooks.once("ready", async () => {
  moveApiUrl();
  await catalog();
  await listDice();
  Hooks.callAll(`${MODULE_ID}.ready`, api);
});

Hooks.on("updateUser", async (user, change) => {
  const worn = foundry.utils.getProperty(change, `flags.${MODULE_ID}.worn`);
  if (!worn || !dice.dsn()) return;
  const skin = normalizeSkin(worn, "flag");
  if (skin) await dice.registerSkin(skin);
});
