/** Dibujos de la luz de un semáforo medido (web y app: las imágenes de la app salen de aquí con `npx tsx tools/signal-sprites.ts`). */
export type LightColor = "g" | "y" | "r";
const LIT: Record<LightColor, { rgb: string; core: string; dx: number }> = {
  r: { rgb: "255,59,48", core: "#ffe9e6", dx: -6.4 }, y: { rgb: "255,184,0", core: "#fff8e2", dx: 0 }, g: { rgb: "31,208,108", core: "#e6fff0", dx: 6.4 },
};
/** La caja del semáforo vista desde arriba: una cápsula oscura y lisa, atravesada a la vía (la imagen mira al norte y el mapa la gira). Sin
 *  luces dibujadas: el detalle lo pone el destello cuando se sabe su color. */
export const HEAD_W = 30, HEAD_H = 16;
export function drawHead(g: CanvasRenderingContext2D, cx = HEAD_W / 2, cy = HEAD_H / 2) {
  const f = g.createLinearGradient(0, cy - 4.2, 0, cy + 4.2);
  f.addColorStop(0, "#5b6577"); f.addColorStop(0.45, "#3a4252"); f.addColorStop(1, "#272d39");
  g.fillStyle = f; g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 0.7;
  g.beginPath(); g.roundRect(cx - 11.5, cy - 4.2, 23, 8.4, 4.2); g.fill(); g.stroke();
}
/** Reflejo en la calzada: mira al norte (hacia donde van los carros), fuerte junto a la línea de pare y desvanecido hacia atrás y a los lados. */
export const GROUND_W = 160, GROUND_H = 320;
export function drawGroundLight(g: CanvasRenderingContext2D, c: LightColor) {
  const { rgb } = LIT[c];
  // dos manchas alargadas, una dentro de otra: la de adentro es el brillo más vivo cerca de la línea de pare
  const blob = (cy: number, rx: number, up: number, down: number, a: number) => {
    for (const [ry, clipY, clipH] of [[up, 0, cy], [down, cy, GROUND_H - cy]] as const) {
      g.save(); g.beginPath(); g.rect(0, clipY, GROUND_W, clipH); g.clip();
      g.translate(GROUND_W / 2, cy); g.scale(rx, ry);
      const f = g.createRadialGradient(0, 0, 0, 0, 0, 1);
      for (let i = 0; i <= 10; i++) { const x = i / 10; f.addColorStop(x, `rgba(${rgb},${(a * (1 - x * x) ** 2).toFixed(3)})`); }
      g.fillStyle = f; g.fillRect(-1, -1, 2, 2); g.restore();
    }
  };
  blob(100, 78, 96, 214, 0.55);
  blob(92, 46, 60, 110, 0.42);
}
/** La cápsula con su luz encendida, en el borde que ven los carros que llegan (abajo en la imagen), y el destello que sale hacia ellos.
 *  `beam: false`: sin sentido conocido, un brillo parejo alrededor. Misma escala y centro que la cápsula sola, para quedar justo encima. */
export const LAMP_BOX = 96, LAMP_SCALE = 4;
export function drawLamp(g: CanvasRenderingContext2D, c: LightColor, beam = true) {
  const L = LIT[c], cx = LAMP_BOX / 2, cy = LAMP_BOX / 2, lx = cx + L.dx, ly = cy + (beam ? 3 : 0);
  // brillo de radio `r`; `lean` (0–1) lo tira hacia los carros: el foco queda en un borde y la luz se abre hacia abajo
  const glow = (r: number, lean: number, a: number, pow: number) => {
    const f = g.createRadialGradient(lx, ly, 0, lx, ly + r * lean, r);
    for (let i = 0; i <= 14; i++) { const k = i / 14; f.addColorStop(k, `rgba(${L.rgb},${(a * (1 - k) ** pow).toFixed(3)})`); }
    g.fillStyle = f; g.fillRect(0, 0, LAMP_BOX, LAMP_BOX);
  };
  if (!beam) glow(28, 0, 0.75, 2.2);
  drawHead(g, cx, cy);
  if (beam) { glow(23, 0.86, 0.95, 1.5); glow(12, 0.75, 0.9, 1.3); } else glow(15, 0, 0.9, 2);
  glow(5.5, 0, 1, 1);
  g.fillStyle = L.core; g.beginPath(); g.arc(lx, ly, 1.7, 0, 6.3); g.fill();
}
const canvas = (w: number, h: number, scale: number, draw: (g: CanvasRenderingContext2D) => void) => {
  const c = document.createElement("canvas"); c.width = w * scale; c.height = h * scale;
  const g = c.getContext("2d")!; g.scale(scale, scale); draw(g); return c;
};
export const groundLightCanvas = (c: LightColor) => canvas(GROUND_W, GROUND_H, 1, (g) => drawGroundLight(g, c));
export const lampCanvas = (c: LightColor) => canvas(LAMP_BOX, LAMP_BOX, LAMP_SCALE, (g) => drawLamp(g, c));
export const plainLampCanvas = (c: LightColor) => canvas(LAMP_BOX, LAMP_BOX, LAMP_SCALE, (g) => drawLamp(g, c, false));
export const headCanvas = () => canvas(HEAD_W, HEAD_H, LAMP_SCALE, (g) => drawHead(g));
