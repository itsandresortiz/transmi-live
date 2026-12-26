import { FIREWORKS, FIREWORK_COLORS, GREETING, ROCKET_S, SHOW_S, SPARK_S, sparkDrop, sparkSpread, type Firework, SHADE, VEIL, shadeAt } from "@transmi/application";

/**
 * Dibuja los fuegos artificiales de Año Nuevo en un lienzo transparente. Cada chispa tiene su posición exacta para cada instante (sale
 * disparada, el aire la frena y cae), así se ve igual en un equipo lento, solo con menos cuadros. El guion está en `new-year.ts`.
 */
type RGB = [number, number, number];
interface Spark { x: number; y: number; v: number; life: number; w: number; tw: number; white: boolean }
interface Dot { x: number; y: number; d: number; tw: number }
export interface Area { x: number; y: number; w: number; h: number }

const rgb = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const css = (c: RGB, a: number) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const mix = (a: RGB, b: RGB, k: number): RGB => a.map((x, i) => Math.round(x + (b[i]! - x) * k)) as RGB;
const WHITE: RGB = [255, 250, 235], GOLD = rgb(FIREWORK_COLORS.dorado);
/** Azar repetible: la función se ve igual en todos los equipos. */
export function randomOf(seed: number): () => number { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Las chispas de una explosión, como una esfera vista de frente (por eso hay más hacia el borde que en un disco parejo). */
export function sparksOf(f: Pick<Firework, "kind">, seed: number): Spark[] {
  const rnd = randomOf(seed), out: Spark[] = [], n = f.kind === "sauce" ? 95 : f.kind === "anillo" ? 78 : 210;
  const tilt = 0.32 + rnd() * 0.25, turn = rnd() * 3;
  for (let i = 0; i < n; i++) {
    let x: number, y: number;
    if (f.kind === "anillo") {
      // un aro inclinado y, adentro, un puñado de chispas
      const a = (i / 54) * Math.PI * 2, core = i >= 54, m = core ? 0.38 * Math.sqrt(rnd()) : 1, b = core ? rnd() * 6.283 : a;
      const ex = Math.cos(b) * m, ey = Math.sin(b) * m * (core ? 1 : tilt + 0.25);
      x = ex * Math.cos(turn) - ey * Math.sin(turn); y = ex * Math.sin(turn) + ey * Math.cos(turn);
    } else {
      const z = 1 - (2 * (i + 0.5)) / n, a = i * 2.399963 + rnd() * 0.5, q = Math.sqrt(1 - z * z);
      const m = (i % 4 === 3 ? 0.55 : 0.92) + rnd() * 0.1;      // una de cada cuatro va más lento y llena el centro
      x = Math.cos(a) * q * m; y = Math.sin(a) * q * m;
    }
    out.push({ x, y, v: 1, life: 0.72 + rnd() * 0.28, w: 0.75 + rnd() * 0.5, tw: rnd() * 6.283, white: rnd() < 0.22 });
  }
  return out;
}

const glows = new Map<string, HTMLCanvasElement>();
function glow(c: RGB): HTMLCanvasElement {
  const k = c.join();
  let g = glows.get(k);
  if (!g) {
    g = document.createElement("canvas"); g.width = g.height = 64;
    const x = g.getContext("2d")!, r = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.12, css(mix(c, WHITE, 0.6), 0.95)); r.addColorStop(0.35, css(c, 0.32)); r.addColorStop(1, css(c, 0));
    x.fillStyle = r; x.fillRect(0, 0, 64, 64); glows.set(k, g);
  }
  return g;
}

let shade: HTMLCanvasElement | null = null;
/** Mancha oscura de bordes muy suaves. */
export function shadow(): HTMLCanvasElement {
  if (!shade) {
    shade = document.createElement("canvas"); shade.width = shade.height = 160;
    const x = shade.getContext("2d")!, r = x.createRadialGradient(80, 80, 0, 80, 80, 80);
    for (let i = 0; i <= 10; i++) r.addColorStop(i / 10, `rgba(0,0,0,${0.5 + 0.5 * Math.cos((Math.PI * i) / 10)})`);
    x.fillStyle = r; x.fillRect(0, 0, 160, 160);
  }
  return shade;
}

/** Una explosión `t` segundos después de estallar, con centro en (cx, cy) y radio `R`. `px`: grosor base de una chispa. */
export function drawBurst(ctx: CanvasRenderingContext2D, sparks: readonly Spark[], f: Pick<Firework, "kind" | "color">, cx: number, cy: number, R: number, t: number, px: number, opts: { fall?: boolean; twinkle?: number; flash?: boolean } = {}): void {
  const life = SPARK_S[f.kind];
  if (t < 0 || t > life) return;
  const { fall = true, twinkle = t * 22, flash = true } = opts, base = rgb(FIREWORK_COLORS[f.color]), willow = f.kind === "sauce";
  const k = willow ? 2.1 : 3, tail = willow ? 0.85 : 0.42, steps = willow ? 9 : 5;
  const at = (s: Spark, u: number): [number, number] => { const q = sparkSpread(u, k) * R; return [cx + s.x * q, cy + s.y * q + (fall ? sparkDrop(u) * R * (willow ? 1.5 : 1) : 0)]; };
  ctx.lineCap = "round";
  for (const s of sparks) {
    const p = t / (life * s.life);
    if (p >= 1) continue;
    // blanca al estallar, luego su color y al final titila hasta apagarse
    const hot = Math.max(0, 1 - t / 0.24), dim = p < 0.55 ? 1 : 1 - (p - 0.55) / 0.45, tw = p < 0.45 ? 1 : 0.55 + 0.45 * Math.sin(twinkle + s.tw * 7);
    const c = mix(s.white ? mix(base, WHITE, 0.55) : base, WHITE, hot), a = dim * tw;
    let [x0, y0] = at(s, Math.max(0, t - tail));
    for (let i = 1; i <= steps; i++) {
      const [x1, y1] = at(s, Math.max(0, t - tail * (1 - i / steps))), q = i / steps;
      ctx.strokeStyle = css(c, a * q * q * (willow ? 0.6 : 0.75)); ctx.lineWidth = px * s.w * (0.35 + 0.75 * q);
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      x0 = x1; y0 = y1;
    }
    const g = px * (willow ? 5 : 7.5) * s.w * (1 + hot);
    ctx.globalAlpha = Math.max(0, Math.min(1, a)); ctx.drawImage(glow(c), x0 - g / 2, y0 - g / 2, g, g); ctx.globalAlpha = 1;
  }
  // el resplandor del estallido: pequeño y suave (nada de destellos que llenen la pantalla)
  if (flash && t < 0.5) { const q = 1 - t / 0.5, g = R * (0.5 + 1.1 * sparkSpread(t, 6)); ctx.globalAlpha = 0.55 * q * q; ctx.drawImage(glow(base), cx - g, cy - g, 2 * g, 2 * g); ctx.globalAlpha = 1; }
}

/** El cohete subiendo: una cabeza brillante con su estela, que se frena al llegar arriba. `u`: 0–1 de la subida. */
function drawRocket(ctx: CanvasRenderingContext2D, x: number, y0: number, y1: number, u: number, c: RGB, px: number): void {
  const at = (q: number): [number, number] => { const e = 1 - (1 - q) * (1 - q); return [x + Math.sin(q * 9 + x) * px * 0.8 - (1 - e) * px * 12 * Math.sign(Math.sin(x)), y0 + (y1 - y0) * e]; };
  let [px0, py0] = at(Math.max(0, u - 0.3));
  for (let i = 1; i <= 10; i++) { const [a, b] = at(Math.max(0, u - 0.3 * (1 - i / 10))), q = i / 10; ctx.strokeStyle = css(mix(GOLD, WHITE, q * 0.6), q * q * 0.8 * (1 - u * 0.4)); ctx.lineWidth = px * (0.4 + q); ctx.beginPath(); ctx.moveTo(px0, py0); ctx.lineTo(a, b); ctx.stroke(); px0 = a; py0 = b; }
  const g = px * 11; ctx.drawImage(glow(mix(c, WHITE, 0.4)), px0 - g / 2, py0 - g / 2, g, g);
}

/** Los puntos que forman un texto, centrado en (0, 0), con la letra ancha de la app. */
export function textDots(lines: readonly string[], size: number, step: number, seed = 7): { dots: Dot[]; w: number; h: number } {
  const c = document.createElement("canvas"), x = c.getContext("2d", { willReadFrequently: true })!, font = `800 ${size}px "TM Wide", system-ui, sans-serif`, lh = size * 1.12, rnd = randomOf(seed);
  x.font = font; const w = Math.ceil(Math.max(...lines.map((l) => x.measureText(l).width))) + 8, h = Math.ceil(lh * lines.length + size * 0.2);
  c.width = w; c.height = h; x.font = font; x.textAlign = "center"; x.textBaseline = "middle"; lines.forEach((l, i) => x.fillText(l, w / 2, lh * (i + 0.6)));
  const px = x.getImageData(0, 0, w, h).data, dots: Dot[] = [];
  for (let j = 0; j * step < h; j++) for (let i = 0; i * step < w; i++) {
    const a = Math.round((i + (j % 2 ? 0.5 : 0)) * step), b = Math.round(j * step * 0.9);
    if (a < w && b < h && px[(b * w + a) * 4 + 3]! > 120) dots.push({ x: a - w / 2 + (rnd() - 0.5) * step * 0.35, y: b - h / 2 + (rnd() - 0.5) * step * 0.35, d: rnd() * 0.28, tw: rnd() * 6.283 });
  }
  return { dots, w, h };
}
/** El texto hecho de chispas. `t`: segundos desde que estalló; `out`: segundos desde que empezó a apagarse. */
export function drawText(ctx: CanvasRenderingContext2D, dots: readonly Dot[], cx: number, cy: number, t: number, out: number, dot: number, h: number, twinkle = t * 5, halo = 0.2): void {
  // cada chispa lleva detrás una sombra: juntas dibujan el contorno de las letras y se leen también sobre lo blanco
  const mode = ctx.globalCompositeOperation; ctx.globalCompositeOperation = "source-over";
  for (const d of dots) {
    const u = t - d.d * 0.5, a = Math.max(0, 1 - Math.max(0, out - d.d * 2) / 0.6);
    if (u <= 0 || a <= 0) continue;
    const k = 1 - Math.exp(-4.2 * u) * Math.cos(u * 3.2), g = dot * 3.4;
    ctx.globalAlpha = halo * a * Math.min(1, u * 3); ctx.drawImage(shadow(), cx + d.x * k - g / 2, cy + d.y * k - g / 2, g, g);
  }
  ctx.globalCompositeOperation = mode;
  const g0 = glow(GOLD), g1 = glow(rgb("#fff1c9"));
  for (const d of dots) {
    const u = t - d.d * 0.5;
    if (u <= 0) continue;
    const k = 1 - Math.exp(-4.2 * u) * Math.cos(u * 3.2), o = Math.max(0, out - d.d * 2), a = Math.max(0, 1 - o / 1.1);
    if (a <= 0) continue;
    const s = Math.sin(twinkle + d.tw * 5), g = dot * (1 + 0.28 * s) * (1 + 0.9 * Math.exp(-3 * u));
    ctx.globalAlpha = a * (0.8 + 0.2 * s);
    ctx.drawImage(s > 0.55 ? g1 : g0, cx + d.x * k - g / 2 + Math.sin(d.tw) * o * dot * 1.5, cy + d.y * k - g / 2 + o * o * h * 0.35, g, g);
  }
  ctx.globalAlpha = 1;
}

/** Corre la función en `canvas` y avisa al terminar. Devuelve cómo apagarla (se desvanece en vez de cortarse). */
export function playFireworks(canvas: HTMLCanvasElement, area: () => Area, year: number, onEnd: () => void): () => void {
  const ctx = canvas.getContext("2d")!, sparks = FIREWORKS.map((f, i) => sparksOf(f, 11 + i * 17));
  let W = 0, H = 0, A = area(), text: ReturnType<typeof textDots> | null = null, dot = 0, raf = 0, stopAt = Infinity, t0 = 0, done = false;
  const size = () => {
    const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H = innerHeight; A = area();
    canvas.width = Math.round(W * d); canvas.height = Math.round(H * d); ctx.setTransform(d, 0, 0, d, 0, 0);
    // el texto ocupa casi todo el ancho en un celular y no pasa de 620 px en un computador
    const probe = textDots(["¡Feliz", `año ${year}!`], 40, 40), fs = Math.min((Math.min(A.w * 0.94, 620) / probe.w) * 40, (A.h * 0.42) / 2.3), step = Math.max(3.1, fs / 14);
    text = textDots(["¡Feliz", `año ${year}!`], fs, step); dot = step * 2.1;
  };
  size(); addEventListener("resize", size);
  const end = () => { if (done) return; done = true; cancelAnimationFrame(raf); removeEventListener("resize", size); ctx.clearRect(0, 0, W, H); onEnd(); };
  const frame = (now: number) => {
    t0 ||= now;
    const t = (now - t0) / 1000, off = now > stopAt ? (now - stopAt) / 350 : 0;
    if (t > SHOW_S || off >= 1) return end();
    canvas.style.opacity = String(1 - off);
    ctx.globalCompositeOperation = "source-over"; ctx.clearRect(0, 0, W, H);
    // la app se sigue viendo: se oscurece poco, y un poco más detrás de cada explosión para que las chispas resalten también sobre lo blanco
    const veil = Math.min(1, t / 0.9, Math.max(0, (SHOW_S - t) / 1.4));
    ctx.fillStyle = `rgba(0,0,0,${VEIL * veil})`; ctx.fillRect(0, 0, W, H);
    const px = Math.max(1.3, Math.min(2.4, Math.min(A.w, A.h) / 300)), min = Math.min(A.w, A.h), floor = A.y + A.h * 1.02;
    const dark = (x: number, y: number, rx: number, ry: number, a: number) => { if (a > 0) { ctx.globalAlpha = SHADE * a * veil; ctx.drawImage(shadow(), x - rx, y - ry, 2 * rx, 2 * ry); } };
    for (const f of FIREWORKS) { const r = f.r * min * 1.45; dark(A.x + f.x * A.w, A.y + f.y * A.h + r * 0.06, r, r, shadeAt(t - f.at, SPARK_S[f.kind])); }
    if (text) dark(A.x + GREETING.x * A.w, A.y + GREETING.y * A.h, text.w * 0.78, text.h * 1.15, shadeAt(t - GREETING.at, 20) * Math.max(0, 1 - Math.max(0, t - GREETING.out) / 1.2));
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "lighter";
    FIREWORKS.forEach((f, i) => {
      const x = A.x + f.x * A.w, y = A.y + f.y * A.h, u = t - f.at;
      if (u < 0) { if (u > -ROCKET_S) drawRocket(ctx, x, floor, y, 1 + u / ROCKET_S, rgb(FIREWORK_COLORS[f.color]), px); } else drawBurst(ctx, sparks[i]!, f, x, y, f.r * min, u, px);
    });
    const gx = A.x + GREETING.x * A.w, gy = A.y + GREETING.y * A.h, g = t - GREETING.at;
    if (g < 0) { if (g > -ROCKET_S) drawRocket(ctx, gx, floor, gy, 1 + g / ROCKET_S, GOLD, px * 1.4); }
    else if (text) {
      if (g < 0.6) { const q = 1 - g / 0.6, r = min * (0.25 + 0.5 * sparkSpread(g, 6)); ctx.globalAlpha = 0.5 * q * q; ctx.drawImage(glow(GOLD), gx - r, gy - r, 2 * r, 2 * r); ctx.globalAlpha = 1; }
      drawText(ctx, text.dots, gx, gy, g, t - GREETING.out, dot, text.h);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => { if (stopAt === Infinity) stopAt = performance.now(); };
}
