export const MODULE_ID = "verket-dice";
export const DEFAULT_API = "https://verket.club/api/v1";
/** Where the site used to live (up to 0.5.0): a world that still has it saved is moved to DEFAULT_API. */
export const LEGACY_API = ["https://verket-club.vercel.app/api/v1"];
export const DSN_CATEGORY = "Verket";
/** Unbounded (OFL), digits only, renamed so it cannot clash with an installed copy. */
export const FONT_FAMILY = "VerketDice";
export const FONT_FILE = `modules/${MODULE_ID}/fonts/verket-dice.woff2`;
/** Digits of the site's pixel dice, three squares by five (tools/paint/pixelfont.py). */
export const PIXEL_FONT_FAMILY = "VerketPixel";
export const PIXEL_FONT_FILE = `modules/${MODULE_ID}/fonts/verket-pixel.woff2`;
export const SKIN_DIR = `modules/${MODULE_ID}/assets/skins`;
