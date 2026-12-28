/**
 * Textures for skins. Order: a file the site sends, the drawn file shipped in
 * assets/textures (via catalog.json), and last a canvas texture drawn here
 * from the skin's colours, so a new skin from the site still gets a texture.
 */

const cache = new Map();

function rng(seedText) {
  let h = 2166136261;
  for (const ch of seedText) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const toRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function mix(a, b, t) {
  const [x, y] = [toRgb(a), toRgb(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
}

const PATTERNS = {
  plain() {},

  hull(ctx, s, { light, dark }, r) {
    ctx.strokeStyle = mix(dark, "#000000", 0.35);
    ctx.lineWidth = s / 128;
    for (let y = 0; y <= s; y += s / 4) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke();
      const off = r() * s / 2;
      for (let x = off % (s / 3); x < s; x += s / 3) {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + s / 4); ctx.stroke();
      }
    }
    ctx.fillStyle = mix(light, "#ffffff", 0.4);
    for (let y = s / 16; y < s; y += s / 4)
      for (let x = s / 24; x < s; x += s / 12) { ctx.beginPath(); ctx.arc(x, y, s / 160, 0, Math.PI * 2); ctx.fill(); }
  },

  scale(ctx, s, { light, dark }) {
    const w = s / 8;
    ctx.lineWidth = s / 170;
    for (let row = -1, y = 0; y < s + w; row++, y += w / 2) {
      for (let x = (row % 2) * w / 2 - w; x < s + w; x += w) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, w / 1.6);
        g.addColorStop(0, mix(light, "#ffffff", 0.15));
        g.addColorStop(1, dark);
        ctx.fillStyle = g;
        ctx.strokeStyle = mix(dark, "#000000", 0.4);
        ctx.beginPath(); ctx.arc(x, y, w / 1.6, 0, Math.PI); ctx.fill(); ctx.stroke();
      }
    }
  },

  stars(ctx, s, { number }, r) {
    for (let i = 0; i < 140; i++) {
      const big = r() < 0.08;
      ctx.globalAlpha = 0.3 + r() * 0.7;
      ctx.fillStyle = big ? number : "#ffffff";
      ctx.beginPath(); ctx.arc(r() * s, r() * s, (big ? 2.2 : 0.4 + r()) * s / 512, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  },

  specks(ctx, s, { light, number }, r) {
    for (let i = 0; i < 260; i++) {
      ctx.globalAlpha = 0.15 + r() * 0.5;
      ctx.fillStyle = r() < 0.1 ? number : light;
      ctx.fillRect(r() * s, r() * s, (1 + r() * 2) * s / 512, (1 + r() * 2) * s / 512);
    }
    ctx.globalAlpha = 0.18;
    const g = ctx.createLinearGradient(0, 0, s, s);
    g.addColorStop(0.35, "rgba(255,255,255,0)"); g.addColorStop(0.5, "#ffffff"); g.addColorStop(0.65, "rgba(255,255,255,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
    ctx.globalAlpha = 1;
  },

  cracks(ctx, s, { light, number }, r) {
    ctx.lineCap = "round";
    for (let i = 0; i < 18; i++) {
      let x = r() * s, y = r() * s, a = r() * Math.PI * 2;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 9; k++) {
        a += (r() - 0.5) * 1.4;
        x += Math.cos(a) * s / 22; y += Math.sin(a) * s / 22;
        ctx.lineTo(x, y);
      }
      ctx.shadowColor = light; ctx.shadowBlur = s / 40;
      ctx.strokeStyle = light; ctx.lineWidth = s / 90; ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = number; ctx.lineWidth = s / 300; ctx.stroke();
    }
  }
};

/** Draw a square texture for a skin and return it as a data: URL (PNG). */
export function drawTexture(skin, size = 512) {
  const key = `${skin.id}|${skin.colors.light}|${skin.colors.dark}|${skin.colors.number}|${skin.pattern}|${size}`;
  if (cache.has(key)) return cache.get(key);

  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const r = rng(skin.id);
  const { light, dark } = skin.colors;

  // Base: the site's facet look — patches mixed between dark and light.
  ctx.fillStyle = dark;
  ctx.fillRect(0, 0, size, size);
  const cell = size / 8;
  for (let y = 0; y < size; y += cell) {
    for (let x = 0; x < size; x += cell) {
      const t = r() * 0.6;
      ctx.fillStyle = mix(dark, light, t);
      ctx.beginPath();
      if ((x + y) / cell % 2) { ctx.moveTo(x, y); ctx.lineTo(x + cell, y); ctx.lineTo(x, y + cell); }
      else { ctx.moveTo(x + cell, y); ctx.lineTo(x + cell, y + cell); ctx.lineTo(x, y + cell); }
      ctx.fill();
    }
  }
  const glow = ctx.createRadialGradient(size * 0.35, size * 0.3, 0, size / 2, size / 2, size * 0.75);
  glow.addColorStop(0, mix(light, dark, 0.1)); glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.globalAlpha = 0.45; ctx.fillStyle = glow; ctx.fillRect(0, 0, size, size); ctx.globalAlpha = 1;

  (PATTERNS[skin.pattern] ?? PATTERNS.plain)(ctx, size, skin.colors, r);

  const url = canvas.toDataURL("image/png");
  cache.set(key, url);
  return url;
}

/** Texture URL for a skin and die type: the site's file if it sent one, else a drawn one. */
export function textureUrl(skin, dieType = "d20") {
  return skin.textures?.[dieType] ?? skin.textures?.default ?? drawTexture(skin);
}

/** Bump (height) map for a skin and die type, or "" when there is none. */
export function bumpUrl(skin, dieType = "d20") {
  return skin.bump?.[dieType] ?? skin.bump?.default ?? "";
}

/** A d20 preview in the site's flat style (SVG string). */
export function previewSvg(skin) {
  const { light, dark, number } = skin.colors;
  const P = (rad, deg) => [50 + rad * Math.cos(deg * Math.PI / 180), 50 + rad * Math.sin(deg * Math.PI / 180)].map(v => v.toFixed(1)).join(",");
  const k = [-90, -30, 30, 90, 150, 210].map(a => P(48, a));
  const w = [-90, 30, 150].map(a => P(29, a));
  const faces = [[[w[0], w[1], w[2]], .3], [[w[0], w[1], k[1]], .5], [[w[1], w[2], k[3]], .78], [[w[2], w[0], k[5]], .12],
    [[w[0], k[0], k[1]], .34], [[w[0], k[0], k[5]], 0], [[w[1], k[1], k[2]], .7], [[w[1], k[2], k[3]], .95],
    [[w[2], k[3], k[4]], .88], [[w[2], k[4], k[5]], .42]];
  const polys = faces.map(([pts, t]) =>
    `<polygon points="${pts.join(" ")}" fill="${mix(light, dark, t)}" stroke="${mix(light, dark, t * 0.8)}" stroke-width=".6" stroke-linejoin="round"/>`).join("");
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">${polys}<text x="50" y="57" text-anchor="middle" font-size="18" font-weight="700" fill="${number}">20</text></svg>`;
}
