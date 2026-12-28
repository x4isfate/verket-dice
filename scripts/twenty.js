/**
 * «Двадцатка» (Natural 20): what a Verket d20 does when it shows a natural twenty, for a
 * member whose site profile says they own that die's Twenty and wear it.
 *
 * Dice So Nice plays it as a special effect: one line "d20 shows 20 → VerketTwenty" in the
 * roller's DSN effect list. The effect itself checks the roll: the die must wear a Verket
 * system and its roller's worn flag must carry `twenty`; otherwise it does nothing.
 *
 * DSN does not share its three.js classes, so everything here is built from the objects
 * of the die itself (its Mesh, Vector3 and Quaternion constructors) plus a 2D canvas over
 * the dice board for light: flames, stars, the eye, the trail.
 *
 * As on the site:
 *  hull      fires its engines, flies a lap around the table and lands where it was;
 *  scale     flares with blue flame and opens two wings of fire;
 *  midnight  the five stars of Cassiopeia light up one by one above it;
 *  ice       breaks into shards, a light (Ultima) shows inside, and it comes together;
 *  obsidian  an eye opens on the face and the cracks in the stone flare up.
 */

export const SFX_ID = "VerketTwenty";
export const EFFECTS = ["hull", "scale", "midnight", "ice", "obsidian"];
/** Seconds. Replaced in tests to step the animation by hand. */
export const clock = { now: () => performance.now() / 1000 };

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = t => { t = clamp(t); return t * t * (3 - 2 * t); };
/** 0 → 1 between a and b, 1 → 0 between c and d. */
const env = (t, a, b, c, d) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)));
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${clamp(a).toFixed(3)})`;
// cheap smooth flicker
const wob = (t, k) => 0.5 + 0.25 * Math.sin(t * 11.3 + k * 1.7) + 0.25 * Math.sin(t * 17.9 + k * 4.1);

/** A 2D canvas laid over the dice board for the light of an effect. */
class Overlay {
  constructor(box) {
    const gl = box.renderer?.domElement;
    const host = gl?.parentElement;
    this.ok = !!(gl && host);
    if (!this.ok) return;
    this.gl = gl;
    this.w = gl.clientWidth || gl.width;
    this.h = gl.clientHeight || gl.height;
    const dpr = gl.width / (this.w || 1) || 1;
    const c = document.createElement("canvas");
    c.width = Math.round(this.w * dpr);
    c.height = Math.round(this.h * dpr);
    Object.assign(c.style, {
      position: "absolute", left: `${gl.offsetLeft}px`, top: `${gl.offsetTop}px`,
      width: `${this.w}px`, height: `${this.h}px`, pointerEvents: "none"
    });
    const z = getComputedStyle(gl).zIndex;
    if (z && z !== "auto") c.style.zIndex = z;
    gl.after(c);
    this.canvas = c;
    this.ctx = c.getContext("2d");
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  clear() { if (this.ok) this.ctx.clearRect(0, 0, this.w, this.h); }
  remove() { this.canvas?.remove(); }
}

/** Common state of one effect on one die. */
class Run {
  constructor(box, mesh) {
    this.box = box;
    this.mesh = mesh;
    this.cam = box.camera;
    this.V = mesh.position.constructor;
    this.Q = mesh.quaternion.constructor;
    const g = mesh.geometry;
    if (g && !g.boundingSphere) g.computeBoundingSphere?.();
    const s = mesh.getWorldScale(new this.V());
    this.rw = (g?.boundingSphere?.radius ?? 1) * Math.max(s.x, s.y, s.z); // world radius
    this.o = new Overlay(box);
  }
  center() { return this.mesh.getWorldPosition(new this.V()); }
  /** World point → overlay pixels. */
  screen(v) {
    const p = v.clone().project(this.cam);
    return { x: (p.x + 1) / 2 * this.o.w, y: (1 - p.y) / 2 * this.o.h };
  }
  /** Die radius in overlay pixels, at world point c. */
  pixels(c) {
    const right = new this.V().setFromMatrixColumn(this.cam.matrixWorld, 0).multiplyScalar(this.rw);
    const a = this.screen(c), b = this.screen(c.clone().add(right));
    return Math.max(4, Math.hypot(b.x - a.x, b.y - a.y));
  }
  start() { return this.o.ok; }
  end() { this.o.remove(); }
  glow(x, y, r, col, a) {
    const ctx = this.o.ctx, g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(col, a));
    g.addColorStop(0.35, rgba(col, a * 0.45));
    g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  /** Hide what was drawn so far behind the die: a soft hole where the die is. */
  behind(x, y, r) {
    const ctx = this.o.ctx;
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    const g = ctx.createRadialGradient(x, y, r * 0.7, x, y, r * 1.02);
    g.addColorStop(0, "rgba(0,0,0,1)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 1.1, y - r * 1.1, r * 2.2, r * 2.2);
    ctx.restore();
  }
}

/* ---------------- Обшивка: engines, a lap around the table, landing ---------------- */
class Hull extends Run {
  T = 3.6;
  start() {
    if (!super.start()) return false;
    this.body = this.mesh.parent ?? this.mesh;
    this.p0 = this.body.position.clone();
    this.q0 = this.body.quaternion.clone();
    // fly the lap towards the middle of the table, so the die stays on screen
    const toMid = new this.V(-this.p0.x, 0, -this.p0.z);
    if (toMid.lengthSq() < 1e-8) toMid.set(1, 0, 0);
    toMid.normalize();
    this.R = this.rw * 5;
    this.mid = this.p0.clone().addScaledVector(toMid, this.R);
    this.a0 = Math.atan2(this.p0.z - this.mid.z, this.p0.x - this.mid.x);
    this.trail = [];
    return true;
  }
  frame(t) {
    const lift = env(t, 0.15, 0.85, 2.75, 3.4);
    const lap = ease((t - 0.55) / 2.3);
    const a = this.a0 + lap * Math.PI * 2;
    const pos = new this.V(
      this.mid.x + Math.cos(a) * this.R, this.p0.y + lift * this.rw * 6, this.mid.z + Math.sin(a) * this.R);
    // blend the circle in and out so take-off and landing are straight up and down
    const k = env(t, 0.45, 0.8, 2.6, 2.95);
    pos.x = this.p0.x + (pos.x - this.p0.x) * k;
    pos.z = this.p0.z + (pos.z - this.p0.z) * k;
    this.body.position.copy(pos);
    // one full turn around the vertical while flying, same face up at the end
    const yaw = new this.Q().setFromAxisAngle(new this.V(0, 1, 0), lap * Math.PI * 2);
    this.body.quaternion.copy(yaw.multiply(this.q0));

    const c = this.center(), C = this.screen(c), r = this.pixels(c), ctx = this.o.ctx;
    this.o.clear();
    this.trail.push({ ...C, t });
    this.trail = this.trail.filter(p => t - p.t < 0.8);
    const jet = env(t, 0.05, 0.35, 3.0, 3.5);
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    // trail: a blue streak that thins and melts
    ctx.lineCap = "butt";
    ctx.lineJoin = "round";
    for (let i = 1; i < this.trail.length; i++) {
      const p = this.trail[i - 1], q = this.trail[i], age = (t - q.t) / 0.8;
      ctx.strokeStyle = rgba([60, 130, 255], (1 - age) * 0.5 * jet);
      ctx.lineWidth = r * 0.34 * (1 - age * 0.75);
      ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
    }
    // the engines: a ring of blue fire under the die, and the exhaust behind it in flight
    const back = this.trail[Math.max(0, this.trail.length - 7)];
    let vx = C.x - back.x, vy = C.y - back.y;
    const speed = Math.hypot(vx, vy) / r;
    this.glow(C.x, C.y, r * (1.5 + 0.15 * wob(t, 2)), [50, 110, 255], 0.55 * jet);
    if (speed > 0.25) {
      vx /= speed * r; vy /= speed * r;
      const len = r * (1.2 + Math.min(speed, 2.5) * 0.7) * (0.9 + 0.2 * wob(t, 1));
      ctx.translate(C.x, C.y);
      ctx.rotate(Math.atan2(-vy, -vx));
      const g = ctx.createLinearGradient(r * 0.6, 0, r * 0.6 + len, 0);
      g.addColorStop(0, rgba([200, 228, 255], 0.95 * jet));
      g.addColorStop(0.35, rgba([70, 140, 255], 0.7 * jet));
      g.addColorStop(1, rgba([20, 60, 200], 0));
      ctx.fillStyle = g;
      for (const side of [-1, 1]) {
        // two nozzles, side by side
        const o = side * r * 0.3, w = r * 0.2;
        ctx.beginPath();
        ctx.moveTo(r * 0.6, o - w);
        ctx.quadraticCurveTo(r * 0.6 + len * 0.5, o - w * 0.7, r * 0.6 + len, o);
        ctx.quadraticCurveTo(r * 0.6 + len * 0.5, o + w * 0.7, r * 0.6, o + w);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
    this.behind(C.x, C.y, r);
  }
  end() {
    this.body.position.copy(this.p0);
    this.body.quaternion.copy(this.q0);
    super.end();
  }
}

/* ---------------- Чешуя: blue flame and two wings of fire ---------------- */
class Scale extends Run {
  T = 2.9;
  frame(t) {
    const c = this.center(), C = this.screen(c), r = this.pixels(c), ctx = this.o.ctx;
    const blaze = env(t, 0.0, 0.35, 2.2, 2.9), open = ease((t - 0.12) / 0.75);
    this.o.clear();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const side of [-1, 1]) {
      const sx = C.x + side * r * 0.3, sy = C.y - r * 0.15;
      const tips = [];
      for (let k = 0; k < 4; k++) {
        // fingers fan out from the shoulder: up and outward
        const a = -Math.PI / 2 + side * (0.25 + k * 0.42) * (0.35 + 0.65 * open);
        const L = r * (2.5 - k * 0.32) * (0.4 + 0.6 * open) * (0.92 + 0.12 * wob(t, k + side));
        tips.push([sx + Math.cos(a) * L, sy + Math.sin(a) * L, a, L]);
      }
      // fire between the fingers, its lower edge scalloped
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      for (let k = 0; k < tips.length; k++) {
        const [x, y] = tips[k];
        ctx.lineTo(x, y);
        if (k < tips.length - 1) {
          const [x2, y2] = tips[k + 1];
          ctx.quadraticCurveTo((x + x2) / 2 * 0.8 + sx * 0.2, (y + y2) / 2 * 0.8 + sy * 0.2, x2, y2);
        }
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(sx, sy, r * 0.2, sx, sy, r * 2.6);
      g.addColorStop(0, rgba([120, 170, 255], 0.7 * blaze));
      g.addColorStop(0.5, rgba([40, 90, 230], 0.45 * blaze));
      g.addColorStop(1, rgba([10, 30, 140], 0.0));
      ctx.fillStyle = g;
      ctx.fill();
      // the fingers: bright tongues of flame
      for (const [x, y, a, L] of tips) {
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(a);
        const f = ctx.createLinearGradient(0, 0, L, 0);
        f.addColorStop(0, rgba([210, 230, 255], 0.85 * blaze));
        f.addColorStop(0.5, rgba([80, 140, 255], 0.55 * blaze));
        f.addColorStop(1, rgba([30, 70, 220], 0));
        ctx.fillStyle = f;
        const w = r * 0.13;
        ctx.beginPath();
        ctx.moveTo(0, -w);
        ctx.quadraticCurveTo(L * 0.6, -w * 0.9, L, 0);
        ctx.quadraticCurveTo(L * 0.6, w * 0.9, 0, w);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
    this.behind(C.x, C.y, r);
    // the die itself burns: a halo of blue fire
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < 7; k++) {
      const a = k / 7 * Math.PI * 2 + t * 0.8, d = r * (0.85 + 0.15 * wob(t, k));
      this.glow(C.x + Math.cos(a) * d, C.y + Math.sin(a) * d - r * 0.2 * wob(t, k + 3), r * 0.7, [60, 120, 255], 0.3 * blaze);
    }
    this.glow(C.x, C.y, r * 1.8, [40, 90, 255], 0.25 * blaze);
    ctx.restore();
  }
}

/* ---------------- Полночь: the five stars of Cassiopeia ---------------- */
const CASSIOPEIA = [[-2.1, -0.3], [-1.05, 0.5], [0, -0.05], [1.0, 0.6], [2.0, -0.2]];
class Midnight extends Run {
  T = 3.2;
  frame(t) {
    const c = this.center(), C = this.screen(c), r = this.pixels(c), ctx = this.o.ctx;
    const out = 1 - ease((t - 2.5) / 0.7);
    const s = r * 1.3, top = Math.max(r * 1.4, C.y - r * 3.0);
    const pts = CASSIOPEIA.map(([x, y]) => [C.x + x * s, top + y * s]);
    this.o.clear();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.lineCap = "round";
    for (let i = 0; i < pts.length; i++) {
      const at = 0.25 + i * 0.33, on = ease((t - at) / 0.18);
      if (i > 0) {
        // the line grows towards the star as it lights
        const k = ease((t - at + 0.12) / 0.3), [ax, ay] = pts[i - 1], [bx, by] = pts[i];
        if (k > 0) {
          ctx.strokeStyle = rgba([128, 158, 218], 0.55 * out);
          ctx.lineWidth = Math.max(1, r * 0.04);
          ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax + (bx - ax) * k, ay + (by - ay) * k); ctx.stroke();
        }
      }
      if (on <= 0) continue;
      const [x, y] = pts[i], flash = 1 + 1.2 * Math.exp(-(t - at) * 6) * on;
      const tw = (0.85 + 0.15 * Math.sin(t * 7 + i * 2.3)) * on * out;
      this.glow(x, y, r * 0.7 * flash, [220, 232, 255], 0.55 * tw);
      ctx.fillStyle = rgba([235, 242, 255], tw);
      ctx.beginPath(); ctx.arc(x, y, r * (i === 1 || i === 2 ? 0.1 : 0.08), 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = rgba([220, 232, 255], 0.6 * tw);
      ctx.lineWidth = Math.max(1, r * 0.02);
      const sp = r * 0.6 * flash;
      ctx.beginPath(); ctx.moveTo(x - sp, y); ctx.lineTo(x + sp, y); ctx.moveTo(x, y - sp); ctx.lineTo(x, y + sp); ctx.stroke();
    }
    ctx.restore();
  }
}

/* ---------------- Обсидиан: an eye opens, the cracks flare ---------------- */
class Obsidian extends Run {
  T = 3.0;
  start() {
    if (!super.start()) return false;
    const m = this.mesh.material;
    if (m && !Array.isArray(m) && "emissiveIntensity" in m) {
      // own copy, so other dice with the same look keep theirs
      const userData = m.userData;
      m.userData = {};
      const copy = m.clone();
      m.userData = userData;
      copy.userData = { ...userData };
      copy.onBeforeCompile = m.onBeforeCompile;
      copy.customProgramCacheKey = m.customProgramCacheKey;
      this.baseMat = m;
      this.mesh.material = copy;
      this.e0 = m.emissiveIntensity;
    }
    this.sparks = Array.from({ length: 10 }, (_, i) => ({ x: (Math.random() - 0.5) * 1.8, at: 0.3 + Math.random() * 1.6, v: 0.8 + Math.random() * 0.6, k: i }));
    return true;
  }
  frame(t) {
    const c = this.center(), C = this.screen(c), r = this.pixels(c), ctx = this.o.ctx;
    const heat = env(t, 0.2, 0.8, 2.1, 2.9);
    if (this.baseMat) this.mesh.material.emissiveIntensity = this.e0 * (1 + 2.2 * heat);
    // lids: open, a slow blink, open, close
    const lid = env(t, 0.25, 0.7, 2.15, 2.6) * (1 - 0.85 * env(t, 1.3, 1.42, 1.48, 1.62));
    this.o.clear();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    this.glow(C.x, C.y, r * 1.6, [255, 110, 30], 0.28 * heat);
    for (const s of this.sparks) {
      const u = (t - s.at) * s.v;
      if (u < 0 || u > 1) continue;
      const x = C.x + s.x * r + Math.sin(t * 2 + s.k) * r * 0.08, y = C.y + r * 0.5 - u * r * 2.4;
      ctx.fillStyle = rgba([255, 120, 30], (1 - u) * 0.9);
      ctx.beginPath(); ctx.arc(x, y, Math.max(1, r * 0.035), 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
    if (lid < 0.02) return;
    const w = r * 0.78, h = r * 0.42 * lid, x0 = C.x, y0 = C.y - r * 0.05;
    const almond = () => {
      ctx.beginPath();
      ctx.moveTo(x0 - w, y0);
      ctx.quadraticCurveTo(x0, y0 - h * 2, x0 + w, y0);
      ctx.quadraticCurveTo(x0, y0 + h * 2, x0 - w, y0);
      ctx.closePath();
    };
    ctx.save();
    ctx.shadowColor = rgba([255, 120, 40], 0.9);
    ctx.shadowBlur = r * 0.5;
    almond();
    ctx.fillStyle = "rgba(24,8,4,0.92)";
    ctx.fill();
    ctx.restore();
    ctx.save();
    almond();
    ctx.clip();
    const ir = r * 0.36, g = ctx.createRadialGradient(x0, y0, 0, x0, y0, ir);
    g.addColorStop(0, "rgba(255,226,140,1)");
    g.addColorStop(0.45, "rgba(255,138,40,1)");
    g.addColorStop(0.85, "rgba(170,40,8,1)");
    g.addColorStop(1, "rgba(60,10,2,1)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x0, y0, ir, 0, Math.PI * 2); ctx.fill();
    // slit pupil
    ctx.fillStyle = "rgba(8,2,1,1)";
    ctx.beginPath(); ctx.ellipse(x0, y0, ir * 0.16, ir * 0.85, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "rgba(255,240,210,0.7)";
    ctx.beginPath(); ctx.arc(x0 - ir * 0.35, y0 - ir * 0.35, ir * 0.1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.save();
    almond();
    ctx.strokeStyle = rgba([255, 150, 60], 0.8);
    ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.stroke();
    ctx.restore();
  }
  end() {
    if (this.baseMat) {
      const copy = this.mesh.material;
      this.mesh.material = this.baseMat;
      copy.dispose?.();
    }
    super.end();
  }
}

/* ---------------- Лёд: shards, the light inside, back together ---------------- */
class Ice extends Run {
  T = 3.1;
  start() {
    if (!super.start()) return false;
    const g = this.mesh.geometry, pos = g?.getAttribute?.("position");
    if (!pos || !this.mesh.parent) return false;
    const idx = g.index ? Array.from(g.index.array) : Array.from({ length: pos.count }, (_, i) => i);
    const V = this.V, tri = [];
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const a = new V().fromBufferAttribute(pos, idx[i]), b = new V().fromBufferAttribute(pos, idx[i + 1]), c = new V().fromBufferAttribute(pos, idx[i + 2]);
      const n = b.clone().sub(a).cross(c.clone().sub(a));
      const area = n.length();
      if (area < 1e-12) continue;
      tri.push({ i: [idx[i], idx[i + 1], idx[i + 2]], n: n.normalize(), area, mid: a.add(b).add(c).multiplyScalar(1 / 3) });
    }
    // faces: big triangles grouped by normal; bevel slivers join the nearest face
    const faces = [];
    const sorted = [...tri].sort((p, q) => q.area - p.area);
    const big = sorted[0]?.area ?? 0;
    for (const t of sorted) {
      let best = null, d = -2;
      for (const f of faces) { const k = f.n.dot(t.n); if (k > d) { d = k; best = f; } }
      if (best && (d > 0.97 || t.area < big * 0.25)) best.tris.push(t);
      else faces.push({ n: t.n.clone(), tris: [t] });
    }
    // shards: pairs of neighbouring faces
    const left = [...faces], shards = [];
    while (left.length) {
      const f = left.shift();
      let j = -1, d = -2;
      left.forEach((o, k) => { const v = o.n.dot(f.n); if (v > d) { d = v; j = k; } });
      const group = j >= 0 && Math.random() < 0.85 ? [f, left.splice(j, 1)[0]] : [f];
      shards.push(group.flatMap(x => x.tris));
    }
    const Mesh = this.mesh.constructor, Geo = g.constructor, parent = this.mesh.parent;
    const toWorld = this.mesh.getWorldQuaternion(new this.Q());
    const toParent = parent.getWorldQuaternion(new this.Q()).invert();
    const pScale = parent.getWorldScale(new V());
    this.unit = 1 / Math.max(pScale.x, 1e-6); // world length → parent length
    this.up = new V(0, 1, 0).applyQuaternion(toParent);
    this.shards = shards.map(tris => {
      const geo = new Geo();
      for (const [name, attr] of Object.entries(g.attributes)) geo.setAttribute(name, attr.clone());
      geo.setIndex(tris.flatMap(t => t.i));
      const m = new Mesh(geo, this.mesh.material);
      m.castShadow = this.mesh.castShadow;
      m.layers.mask = this.mesh.layers.mask;
      m.renderOrder = this.mesh.renderOrder;
      m.position.copy(this.mesh.position);
      m.quaternion.copy(this.mesh.quaternion);
      m.scale.copy(this.mesh.scale);
      // out from the middle, in world space bent upwards so no shard sinks into the table
      const dir = tris.reduce((s, t) => s.add(t.mid.clone().multiplyScalar(t.area)), new V()).normalize().applyQuaternion(toWorld);
      dir.y = Math.abs(dir.y) * 0.6 + 0.25;
      dir.normalize().applyQuaternion(toParent);
      const axis = new V(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      parent.add(m);
      return { m, dir, axis, spin: (Math.random() - 0.5) * 1.4, far: 0.75 + Math.random() * 0.5 };
    });
    this.mesh.visible = false;
    return true;
  }
  frame(t) {
    const open = env(t, 0.12, 0.5, 1.95, 2.6);
    const back = this.mesh.quaternion, k = this.rw * this.unit;
    for (const s of this.shards) {
      // the die rises a little and its shards drift out, each its own way
      const d = s.dir.clone().multiplyScalar(open * s.far * k * 1.1).addScaledVector(this.up, open * k * 0.5);
      s.m.position.copy(this.mesh.position).add(d);
      const q = new this.Q().setFromAxisAngle(s.axis, s.spin * open);
      s.m.quaternion.copy(back).premultiply(q);
    }
    const c = this.center(), C = this.screen(c), r = this.pixels(c), ctx = this.o.ctx;
    this.o.clear();
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    // the crack: a cold flash when it breaks
    const crack = env(t, 0.08, 0.16, 0.18, 0.5);
    this.glow(C.x, C.y, r * (1.2 + 1.6 * ease((t - 0.08) / 0.4)), [170, 215, 255], 0.5 * crack);
    // Ultima: a violet light in the heart of the die, with slow rays
    const core = env(t, 0.25, 0.7, 1.8, 2.45);
    this.glow(C.x, C.y, r * 1.5, [120, 90, 255], 0.45 * core);
    this.glow(C.x, C.y, r * 0.55, [235, 225, 255], 0.9 * core);
    ctx.strokeStyle = rgba([200, 180, 255], 0.45 * core);
    ctx.lineWidth = Math.max(1, r * 0.03);
    ctx.lineCap = "round";
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2 + t * 0.35, L = r * (k % 2 ? 0.9 : 1.4) * core;
      ctx.beginPath(); ctx.moveTo(C.x + Math.cos(a) * r * 0.2, C.y + Math.sin(a) * r * 0.2); ctx.lineTo(C.x + Math.cos(a) * L, C.y + Math.sin(a) * L); ctx.stroke();
    }
    ctx.restore();
  }
  end() {
    for (const s of this.shards ?? []) { s.m.parent?.remove(s.m); s.m.geometry.dispose?.(); }
    this.mesh.visible = true;
    super.end();
  }
}

const RUNS = { hull: Hull, scale: Scale, midnight: Midnight, ice: Ice, obsidian: Obsidian };

/**
 * The DSN effect class. `effectFor(dicemesh, options)` says which effect this die plays,
 * or null when it is not a Verket Twenty roll.
 */
export function twentyClass(DiceSFX, effectFor) {
  return class VerketTwenty extends DiceSFX {
    static id = SFX_ID;
    static specialEffectName = "VERKET_DICE.Twenty.Sfx";
    static PLAY_ONLY_ONCE_PER_MESH = true;

    async play() {
      const effect = effectFor(this.dicemesh, this.options ?? {});
      const Kind = RUNS[effect];
      if (!Kind || !this.box?.camera) return false;
      try {
        this.run = new Kind(this.box, this.dicemesh);
        if (this.run.start() === false) { this.run.end(); this.run = null; return false; }
      } catch (err) {
        console.warn("verket-dice | twenty", err);
        this.run?.end?.();
        return false;
      }
      this.t0 = clock.now();
      this.renderReady = true;
    }

    render() {
      if (!this.renderReady || this.destroyed) return;
      const t = clock.now() - this.t0;
      if (t >= this.run.T) { this.destroy(); return; }
      try { this.run.frame(t); }
      catch (err) { console.warn("verket-dice | twenty", err); this.destroy(); }
    }

    destroy() {
      if (this.destroyed) return;
      this.renderReady = false;
      try { this.run?.end(); } catch (err) { console.warn("verket-dice | twenty", err); }
      this.destroyed = true;
    }
  };
}
