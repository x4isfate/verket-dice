/**
 * The pixel dice (Синий пиксель, Малиновый пиксель): after Dice So Nice has lit a face,
 * every point takes one of the skin's few inks, and where the light falls between two
 * of them it is dotted, as on the site's pixel dice. The dots are squares of the face
 * art itself (they sit in texture space), so they turn with the die instead of
 * crawling over it.
 *
 * Plain string work on the shader, no three.js import: it runs on DSN's own materials
 * through DiceSystem.registerBeforeShaderCompileCallback.
 */

const SHAPE = { d100: "d10" };
const PRE = shape => (shape === "d10" || shape === "d2" ? 1 : 2);
const FACES = { d2: 2, d4: 4, d6: 6, d8: 8, d10: 10, d12: 12, d20: 20 };

/** Squares of the face art across one unit of the atlas UV, as DSN sizes the atlas: 256 px per label. */
export function squaresPerUv(type, grid) {
  const shape = SHAPE[type] ?? type;
  const n = (FACES[shape] ?? 20) + PRE(shape);
  const atlas = 2 ** Math.ceil(Math.log2(Math.sqrt(n) * 256));
  return (atlas / 256) * (grid[shape] ?? grid.default ?? 32);
}

const vec3 = hex => {
  const n = parseInt(hex.slice(1), 16);
  return `vec3(${[(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => (v / 255).toFixed(4)).join(", ")})`;
};

/** GLSL for one skin: its inks (sRGB '#rrggbb') and the size of its squares. */
export function pixelChunk(inks, squares) {
  const list = inks.filter(c => /^#[0-9a-f]{6}$/i.test(c));
  return /* glsl */ `
const int VP_N = ${list.length};
const vec3 VP_INK[VP_N] = vec3[VP_N](${list.map(vec3).join(", ")});
vec3 vpEncode(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 vpDecode(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
void vpPixel(inout vec4 frag) {
  #ifdef USE_MAP
    vec2 cell = floor(vMapUv * ${squares.toFixed(1)});
  #else
    vec2 cell = floor(gl_FragCoord.xy / 2.0);
  #endif
  // as on the site: a shade near an ink is that ink, one between two of them is a checker of both
  bool odd = mod(cell.x + cell.y, 2.0) > 0.5;
  // DSN draws into a linear target and encodes at the end; drawn straight to the screen it is encoded already
  bool linear = linearToOutputTexel(vec4(0.5)).r < 0.6;
  vec3 c = linear ? vpEncode(frag.rgb) : clamp(frag.rgb, 0.0, 1.0);
  const vec3 eye = vec3(0.30, 0.59, 0.11);
  int a = 0, b = 0; float da = 1e9, db = 1e9;
  for (int i = 0; i < VP_N; i++) {
    vec3 d = c - VP_INK[i]; float e = dot(d * d, eye);
    if (e < da) { db = da; b = a; da = e; a = i; } else if (e < db) { db = e; b = i; }
  }
  vec3 A = VP_INK[a], B = VP_INK[b], ab = B - A;
  float t = clamp(dot(c - A, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  vec3 o = (t > 0.58 || (t > 0.42 && odd)) ? B : A;
  frag.rgb = linear ? vpDecode(o) : o;
}
`;
}

/** Patch a fragment shader once: the function before main, the call right after DSN's lighting. */
export function pixelPatch(shader, inks, squares) {
  if (!shader?.fragmentShader || shader.fragmentShader.includes("vpPixel(")) return false;
  const hook = "#include <dithering_fragment>";
  if (!shader.fragmentShader.includes(hook)) return false;
  const at = shader.fragmentShader.indexOf("void main(");
  if (at < 0) return false;
  const src = shader.fragmentShader;
  shader.fragmentShader = src.slice(0, at) + pixelChunk(inks, squares) + src.slice(at).replace(hook, `${hook}\n\tvpPixel(gl_FragColor);`);
  return true;
}

/** Hook a skin's dice system into DSN's shader callbacks; false when DSN has no such API. */
export function registerPixel(system, skin) {
  const pixel = skin.look?.pixel;
  if (!pixel || typeof system?.registerBeforeShaderCompileCallback !== "function") return false;
  const key = `verket-pixel-${skin.id}`;
  system.registerProcessMaterialCallback?.((diceType, material) => {
    // without a key of its own the program of another die with the same settings would be reused
    const before = material.customProgramCacheKey?.bind(material);
    material.customProgramCacheKey = () => `${key}-${diceType}-${before ? before() : ""}`;
  });
  system.registerBeforeShaderCompileCallback((shader, material, diceType) => {
    try {
      pixelPatch(shader, pixel.inks, squaresPerUv(diceType ?? "d20", pixel.grid ?? {}));
    } catch (err) {
      console.warn(`verket-dice | pixel shader for ${skin.id}`, err);
    }
  });
  return true;
}
