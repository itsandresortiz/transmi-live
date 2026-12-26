/** Un bus visto desde arriba, mirando hacia ARRIBA (norte), con volumen: carrocería con brillo, parabrisas, luces y, en los articulados, el fuelle.
 *  Lo dibuja la web con canvas y de él salen también las imágenes de la app (tools/bus-sprites.ts): así se ven iguales en los dos. */
export const TOP_W = 19, TOP_H = 42, TOP_LONG_H = 66;      // tamaño del lienzo (unidades), con margen para la sombra
const BW = 11;

function rounded(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath(); c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}

/** Medidas del dibujo, con el cuerpo de 100 de ancho: `front` el cuerpo de adelante; `rear` y `gap`, el de atrás y el fuelle (articulados). */
export interface BusArt { front: number; rear?: number; gap?: number; /** desenfoque de la sombra */ shadow: number; /** letrero más alto, para que quepa el número */ sign?: number }
const MAP_SHORT: BusArt = { front: 310, shadow: 27 }, MAP_LONG: BusArt = { front: 285, gap: 26, rear: 215, shadow: 27 };      // caben en el lienzo de siempre
/** El bus grande de Inicio en la app: con el mismo dibujo, con los vagones algo más largos. */
export const HERO_SHORT: BusArt = { front: 330, shadow: 13, sign: 8 }, HERO_LONG: BusArt = { front: 300, gap: 28, rear: 225, shadow: 13, sign: 8 };
export const artLength = (a: BusArt) => a.front + (a.gap ?? 0) + (a.rear ?? 0);

/** Dibuja el bus mirando hacia ABAJO, desde y = 0 (cola) y centrado en x = 0: carrocería curva con brillo a lado y lado, franjas blancas,
 *  aire acondicionado con rejilla, claraboyas, parabrisas, espejos y luces. `px`: píxeles por unidad (la sombra se mide en píxeles).
 *  `roof`: segundo color de la pintura (duales: el frente gris, cortado en diagonal, y el resto rojo, como en la calle). */
export function drawBusArt(c: CanvasRenderingContext2D, color: string, art: BusArt, px: number, roof?: string): void {
  const F = art.front, L = artLength(art), split = L - F, NOSE = [14, 14, 24, 24], long = !!art.rear;
  const path = (x: number, y: number, w: number, h: number, r: number | number[]) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const n = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const mix = (a: string, b: string, t: number) => `rgb(${[0, 1, 2].map((i) => Math.round(n(a, i) * (1 - t) + n(b, i) * t)).join(",")})`;
  const light = (h: string, t: number) => mix(h, "#ffffff", t), dark = (h: string, t: number) => mix(h, "#000000", t);
  /** Brillo de lado a lado: el techo es curvo. */
  const skin = (h: string) => {
    const g = c.createLinearGradient(-50, 0, 50, 0);
    for (const [at, col] of [[0, dark(h, 0.34)], [0.07, dark(h, 0.08)], [0.2, light(h, 0.24)], [0.36, h], [0.68, h], [0.84, light(h, 0.12)], [0.94, dark(h, 0.1)], [1, dark(h, 0.4)]] as const) g.addColorStop(at, col);
    return g;
  };
  const shell = (y: number, h: number, r: number[]) => {
    c.save(); c.shadowColor = "rgba(0,0,0,.36)"; c.shadowBlur = art.shadow * px; c.shadowOffsetX = art.shadow * 0.25 * px; c.shadowOffsetY = art.shadow * 0.35 * px;
    c.fillStyle = color; path(-50, y, 100, h, r); c.fill(); c.restore();
    c.fillStyle = skin(color); path(-50, y, 100, h, r); c.fill();
  };
  const vent = (y: number, h: number) => {
    c.fillStyle = "rgba(0,0,0,.16)"; path(-21, y + 1.5, 42, h, 7); c.fill();
    const g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, light(color, 0.2)); g.addColorStop(1, dark(color, 0.1));
    c.fillStyle = g; path(-21, y, 42, h, 7); c.fill();
    c.strokeStyle = "rgba(255,255,255,.26)"; c.lineWidth = 0.8; path(-20.6, y + 0.4, 41.2, h - 0.8, 6.6); c.stroke();
    c.fillStyle = "rgba(0,0,0,.36)"; for (let i = 0; i < 6; i++) { path(-14, y + 8 + i * ((h - 16) / 5.4), 28, 2.4, 1.2); c.fill(); }
  };
  const hatch = (y: number, h: string) => {
    c.fillStyle = "rgba(0,0,0,.13)"; path(-13, y + 1, 26, 19, 4); c.fill(); c.fillStyle = light(h, 0.13); path(-13, y, 26, 19, 4); c.fill();
    c.strokeStyle = "rgba(0,0,0,.18)"; c.lineWidth = 0.7; path(-13, y, 26, 19, 4); c.stroke();
  };
  const stripes = (y0: number, y1: number) => { c.strokeStyle = "rgba(255,255,255,.86)"; c.lineWidth = 1.8; for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 41.5, y0); c.lineTo(s * 41.5, y1); c.stroke(); } };

  c.save();
  if (long) {
    const R = art.rear!, G = art.gap!;
    shell(0, R, [18, 18, 10, 10]); stripes(12, R - 8); vent(R * 0.5 - 34, 68);
    const g = c.createLinearGradient(-44, 0, 44, 0); for (const [at, col] of [[0, "#0c0d10"], [0.3, "#3a3d44"], [0.7, "#2a2c32"], [1, "#0c0d10"]] as const) g.addColorStop(at, col);
    c.fillStyle = g; c.fillRect(-44, R - 2, 88, G + 6);                                                     // fuelle
    c.fillStyle = "rgba(0,0,0,.5)"; for (let y = R + 2; y < R + G - 1; y += 4.4) c.fillRect(-44, y, 88, 1.4);
  }
  c.fillStyle = "#15171c"; for (const s of [-1, 1]) { c.save(); c.translate(s * 53, L - 34); c.rotate(s * 0.22); path(-5, -9, 10, 19, 4.5); c.fill(); c.restore(); }      // espejos
  shell(split, F, NOSE);
  if (roof) {
    // la diagonal: más larga del lado izquierdo del bus (que aquí, mirando hacia abajo, queda a la derecha)
    c.save(); path(-50, split, 100, F, NOSE); c.clip(); c.beginPath(); c.moveTo(-50, L - F * 0.4); c.lineTo(50, L - F * 0.56); c.lineTo(50, L + 2); c.lineTo(-50, L + 2); c.closePath();
    c.fillStyle = skin(roof); c.fill(); c.restore();
  }
  stripes(split + 12, L - 72);
  if (long) { hatch(split + F * 0.07, color); vent(split + F * 0.36 - 34, 68); } else { hatch(split + F * 0.1, color); vent(split + F * 0.34 - 34, 68); }
  // letrero electrónico: franja negra delgada sobre el parabrisas (en el bus grande la app escribe ahí el número de la ruta)
  c.fillStyle = "#0b0c0f"; path(-39, L - 63 - (art.sign ?? 0), 78, 18 + (art.sign ?? 0), 5); c.fill();
  c.strokeStyle = "rgba(255,255,255,.22)"; c.lineWidth = 0.8; path(-38.6, L - 62.6 - (art.sign ?? 0), 77.2, 17.2 + (art.sign ?? 0), 4.7); c.stroke();
  // parabrisas: vidrio negro que abraza el frente, con el reflejo del cielo
  const glass = () => { c.beginPath(); c.moveTo(-39, L - 42); c.quadraticCurveTo(0, L - 47, 39, L - 42); c.lineTo(43, L - 17); c.quadraticCurveTo(0, L - 5, -43, L - 17); c.closePath(); };
  c.save(); glass(); const w = c.createLinearGradient(-30, L - 46, 26, L - 8); w.addColorStop(0, "#4b525e"); w.addColorStop(0.42, "#171a20"); w.addColorStop(1, "#07080a");
  c.fillStyle = w; c.fill(); c.clip(); c.fillStyle = "rgba(255,255,255,.13)"; c.beginPath(); c.moveTo(-20, L - 50); c.lineTo(-4, L - 50); c.lineTo(-18, L); c.lineTo(-36, L); c.closePath(); c.fill(); c.restore();
  c.strokeStyle = "rgba(255,255,255,.2)"; c.lineWidth = 0.9; glass(); c.stroke();
  // frente: sombra en la nariz y luces
  c.save(); path(-50, split, 100, F, NOSE); c.clip(); const nose = c.createLinearGradient(0, L - 14, 0, L); nose.addColorStop(0, "rgba(0,0,0,0)"); nose.addColorStop(1, "rgba(0,0,0,.3)"); c.fillStyle = nose; c.fillRect(-50, L - 14, 100, 14); c.restore();
  c.save(); c.shadowColor = "rgba(255,246,214,.95)"; c.shadowBlur = 7 * px; c.strokeStyle = "#fffdf4"; c.lineWidth = 3.6; c.lineCap = "round";
  for (const s of [-1, 1]) { c.beginPath(); c.moveTo(s * 45, L - 11); c.quadraticCurveTo(s * 41, L - 4.5, s * 29, L - 3); c.stroke(); } c.restore();
  c.restore();
}

/** El bus del mapa: el mismo dibujo, mirando hacia ARRIBA y centrado en el lienzo. `ratio` es cuántos píxeles tiene cada unidad. */
export function drawTopBus(c: CanvasRenderingContext2D, color: string, long: boolean, ratio = 1, roof?: string): void {
  const art = long ? MAP_LONG : MAP_SHORT, k = BW / 100;
  c.save(); c.rotate(Math.PI); c.scale(k, k); c.translate(0, -artLength(art) / 2);
  drawBusArt(c, color, art, ratio * k, roof);
  c.restore();
}

/** Imagen del bus de arriba lista para usar en un mapa (mirando al norte). */
export function busTopSprite(color: string, long: boolean, ratio = 2, roof?: string): ImageData {
  const W = TOP_W, H = long ? TOP_LONG_H : TOP_H;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * ratio); canvas.height = Math.round(H * ratio);
  const c = canvas.getContext("2d")!;
  c.scale(ratio, ratio); c.translate(W / 2, H / 2);
  drawTopBus(c, color, long, ratio, roof);
  return c.getImageData(0, 0, canvas.width, canvas.height);
}

/** Cabina de TransMiCable vista desde arriba, con el mismo estilo de los buses (sombra suave, filo oscuro fino, sin borde blanco):
 *  roja con techo negro, ventanas adelante y atrás y el agarre al cable en el centro, mirando hacia ARRIBA (norte; el cable va de arriba a
 *  abajo). La app usa la misma imagen (assets/cabina.png). */
export const CABIN_W = 19, CABIN_H = 24;
export function drawTopCabin(c: CanvasRenderingContext2D, ratio = 1): void {
  const W = 11, L = 12, x = -W / 2, y = -L / 2;
  c.save();
  c.strokeStyle = "#111114"; c.lineWidth = 1.1; c.beginPath(); c.moveTo(0, -CABIN_H / 2 + 0.5); c.lineTo(0, CABIN_H / 2 - 0.5); c.stroke();      // el cable
  c.shadowColor = "rgba(0,0,0,.38)"; c.shadowBlur = 3.4 * ratio; c.shadowOffsetX = 1.1 * ratio; c.shadowOffsetY = 1.5 * ratio;
  c.fillStyle = "#e30613"; rounded(c, x, y, W, L, 3); c.fill();
  c.restore();
  c.save(); c.lineWidth = 0.55; c.strokeStyle = "rgba(0,0,0,.32)"; rounded(c, x, y, W, L, 3); c.stroke(); c.restore();
  c.save();
  c.fillStyle = "#16181d"; rounded(c, x + 1.6, y + 2.6, W - 3.2, L - 5.2, 1.8); c.fill();                       // techo negro
  c.fillStyle = "rgba(18,24,34,.9)"; rounded(c, x + 1.6, y + 0.8, W - 3.2, 1.5, 0.7); c.fill();                   // ventana adelante
  rounded(c, x + 1.6, y + L - 2.3, W - 3.2, 1.5, 0.7); c.fill();                                                   // ventana atrás
  c.fillStyle = "rgba(255,255,255,.22)"; c.fillRect(x + 2.4, y + 1.1, W - 4.8, 0.45);                            // reflejo
  c.fillStyle = "#3a3d44"; rounded(c, -1.6, -1.6, 3.2, 3.2, 0.8); c.fill();                                       // agarre al cable
  c.fillStyle = "#e30613"; c.fillRect(-0.5, -0.5, 1, 1);
  c.restore();
}
export function cabinTopSprite(ratio = 2): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(CABIN_W * ratio); canvas.height = Math.round(CABIN_H * ratio);
  const c = canvas.getContext("2d")!;
  c.scale(ratio, ratio); c.translate(CABIN_W / 2, CABIN_H / 2);
  drawTopCabin(c, ratio);
  return c.getImageData(0, 0, canvas.width, canvas.height);
}
