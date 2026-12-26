/**
 * Genera las imágenes de los buses para la app: vistos desde arriba (apps/mobile/assets/sprites-top, para el mapa, y sprites-hero, grandes, para Inicio)
 * y en 3/4 desde atrás (apps/mobile/assets/sprites-rear, para la escena del viaje: el modelo 3D de la web, en tools/bus-rear-render.ts).
 * Usa el mismo dibujo que la web (apps/web/src/map/busTop.ts), renderizado en un navegador.
 * Uso: npx tsx tools/bus-sprites.ts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildSync, transformSync } from "esbuild";
import { createRequire } from "node:module";
// Playwright (un navegador sin pantalla) solo hace falta para regenerar las imágenes; no es una dependencia de la app
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");

const SRC = readFileSync("apps/web/src/map/busTop.ts", "utf8");
const js = transformSync(SRC, { loader: "ts", format: "iife", globalName: "BT" }).code;
const OUT = "apps/mobile/assets/sprites-top";
const COLORS: Record<string, string> = { troncal: "#e11d2e", dual: "#e11d2e", alimentador: "#12945f", zonal: "#1f6fd1", amarillo: "#f2b200", otro: "#8e8e93" };
const RATIO = 6;
/** Segundo color de la pintura (la parte de adelante, en diagonal): los duales van rojos con el frente gris. */
const ROOFS: Record<string, string> = { dual: "#c3c7cd" };

async function main() {
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] }), page = await browser.newPage();
  await page.setContent("<canvas id=c></canvas>");
  await page.addScriptTag({ content: js });
  for (const [system, color] of Object.entries(COLORS)) for (const long of system === "troncal" ? [false, true] : [false]) {      // solo los rojos de TransMilenio tienen dos vagones
    const roof = ROOFS[system];
    const url = await page.evaluate(({ color, long, RATIO, roof }) => {
      // @ts-expect-error BT lo define el script
      const { TOP_W, TOP_H, TOP_LONG_H, drawTopBus } = BT;
      const cv = document.getElementById("c") as HTMLCanvasElement, H = long ? TOP_LONG_H : TOP_H;
      cv.width = Math.round(TOP_W * RATIO); cv.height = Math.round(H * RATIO);
      const c = cv.getContext("2d")!; c.clearRect(0, 0, cv.width, cv.height);
      c.scale(RATIO, RATIO); c.translate(TOP_W / 2, H / 2);
      drawTopBus(c, color, long, RATIO, roof);
      return cv.toDataURL("image/png");
    }, { color, long, RATIO, roof });
    writeFileSync(`${OUT}/top-${system}-${long ? "l" : "s"}.png`, Buffer.from(url.split(",")[1]!, "base64"));
  }
  // los mismos, grandes y mirando hacia la persona (escena de Inicio, StopHero.tsx); solo la troncal es articulada
  const HERO = "apps/mobile/assets/sprites-hero";
  mkdirSync(HERO, { recursive: true });
  for (const [system, color] of Object.entries(COLORS)) {
    const url = await page.evaluate(({ color, long, roof }) => {
      // @ts-expect-error BT lo define el script
      const { drawBusArt, artLength, HERO_SHORT, HERO_LONG } = BT;
      const cv = document.getElementById("c") as HTMLCanvasElement, art = long ? HERO_LONG : HERO_SHORT, k = 2.4;
      cv.width = Math.round(148 * k); cv.height = Math.round((artLength(art) + 28) * k);      // 24 de margen a los lados y 14 arriba y abajo
      const c = cv.getContext("2d")!; c.scale(k, k); c.translate(74, 14);
      drawBusArt(c, color, art, k, roof);
      return cv.toDataURL("image/png");
    }, { color, long: system === "troncal", roof: ROOFS[system] });
    writeFileSync(`${HERO}/hero-${system}.png`, Buffer.from(url.split(",")[1]!, "base64"));
  }
  // buses en 3/4 desde atrás (escena de «Voy en este bus»)
  const REAR = "apps/mobile/assets/sprites-rear";
  mkdirSync(REAR, { recursive: true });
  const model = buildSync({ entryPoints: ["tools/bus-rear-render.ts"], bundle: true, write: false, format: "iife", nodePaths: ["node_modules", "apps/web/node_modules"], loader: { ".css": "empty" }, logLevel: "error",
    alias: { "@transmi/application": "./packages/application/src/index.ts", "@transmi/domain": "./packages/domain/src/index.ts" } }).outputFiles[0]!.text;
  await page.addScriptTag({ content: model });
  // la misma cámara de la escena; además de la imagen sale dónde ponerla (meta.json, lo lee RideScene)
  const meta: Record<string, unknown> = {};
  for (const [system, color] of Object.entries(COLORS)) {
    const long = system === "troncal";      // solo los rojos de TransMilenio tienen dos vagones
    const out = await page.evaluate(({ color, long, roof }) => (window as unknown as { renderRear(c: string, l: boolean, r: number, f?: string): { png: string; meta: unknown } }).renderRear(color, long, 4, roof), { color, long, roof: ROOFS[system] });
    writeFileSync(`${REAR}/rear-${system}.png`, Buffer.from(out.png.split(",")[1]!, "base64"));
    meta[long ? "l" : "s"] = out.meta;
  }
  writeFileSync(`${REAR}/meta.json`, JSON.stringify(meta) + "\n");
  // el haz («linterna») que muestra hacia dónde apunta el teléfono, igual al de la web (.me .cone en app.css): un abanico azul de 68° que se desvanece hacia afuera, mirando al norte
  await page.setContent(`<body style="margin:0;background:transparent"><div id="k" style="width:168px;height:168px;border-radius:50%;background:conic-gradient(from -34deg,rgba(37,99,235,.72) 0deg 68deg,transparent 68deg);-webkit-mask:radial-gradient(circle,#000 8%,transparent 70%);mask:radial-gradient(circle,#000 8%,transparent 70%)"></div></body>`);
  await (await page.$("#k"))!.screenshot({ path: `${OUT}/me-cone.png`, omitBackground: true });
  await browser.close();
  console.log("Imágenes listas en", OUT);
}
void main();
