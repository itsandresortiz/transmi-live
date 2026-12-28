/** Dibujo del letrero de un paradero (azul, con el bus) y del fondo de cada ruta. La app usa estas mismas imágenes: npx tsx tools/stop-sprites.ts */
export const SIGN_RATIO = 4;
const canvas = (w: number, h: number) => { const cv = document.createElement("canvas"); cv.width = w * SIGN_RATIO; cv.height = h * SIGN_RATIO; const c = cv.getContext("2d")!; c.scale(SIGN_RATIO, SIGN_RATIO); return [cv, c] as const; };

/** El de una estación o un portal tocado en la app: rojo TransMilenio, con filo oscuro. */
const LOOK = { azul: ["#1f6fd1", "#3b8bea", "#1b63c0", "rgba(255,255,255,.9)"], rojo: ["#b62d25", "#cf3a31", "#8f2120", "rgba(30,14,14,.85)"] } as const;
/** 28 × 28: el letrero mide 24 y deja 2 de margen para la sombra. */
export function stopSignCanvas(look: keyof typeof LOOK = "azul"): HTMLCanvasElement {
  const [base, top, bottom, edge] = LOOK[look];
  const [cv, c] = canvas(28, 28);
  c.save(); c.shadowColor = "rgba(0,0,0,.35)"; c.shadowBlur = 2 * SIGN_RATIO; c.shadowOffsetY = 0.7 * SIGN_RATIO;
  c.fillStyle = base; c.beginPath(); c.roundRect(2, 2, 24, 24, 7); c.fill(); c.restore();
  const g = c.createLinearGradient(0, 2, 0, 26); g.addColorStop(0, top); g.addColorStop(1, bottom);
  c.fillStyle = g; c.beginPath(); c.roundRect(2, 2, 24, 24, 7); c.fill();
  c.strokeStyle = edge; c.lineWidth = 1.2; c.beginPath(); c.roundRect(2.6, 2.6, 22.8, 22.8, 6.4); c.stroke();
  // el bus de frente
  c.fillStyle = "#ffffff";
  c.beginPath(); c.roundRect(8.4, 7.2, 11.2, 12, 2.4); c.fill();
  c.beginPath(); c.roundRect(9.4, 18.2, 2.6, 2.9, 0.8); c.roundRect(16, 18.2, 2.6, 2.9, 0.8); c.fill();
  c.beginPath(); c.roundRect(6.6, 10.4, 1.2, 3.6, 0.6); c.roundRect(20.2, 10.4, 1.2, 3.6, 0.6); c.fill();
  c.fillStyle = base;
  c.beginPath(); c.roundRect(9.8, 9.4, 8.4, 5.2, 1); c.fill();
  c.beginPath(); c.arc(10.8, 16.9, 0.85, 0, 7); c.arc(17.2, 16.9, 0.85, 0, 7); c.fill();
  return cv;
}

export const BADGE_COLORS: Record<string, string> = { zonal: "#2563eb", alimentador: "#15803d", dual: "#7c3aed", otro: "#52606f", mas: "#4b5563" };
/** Fondo de una ruta (36 × 18), con un filo oscuro fino para que se despegue de la calle. */
export function routeBadgeCanvas(kind: string): HTMLCanvasElement {
  const [cv, c] = canvas(38, 20);
  c.fillStyle = BADGE_COLORS[kind] ?? BADGE_COLORS.otro!; c.beginPath(); c.roundRect(1, 1, 36, 18, 6); c.fill();
  c.strokeStyle = "rgba(0,0,0,.28)"; c.lineWidth = 0.8; c.stroke();
  return cv;
}
