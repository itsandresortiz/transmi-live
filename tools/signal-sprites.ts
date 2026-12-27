/** Genera las imágenes de la luz de los semáforos para la app con el mismo dibujo de la web (apps/web/src/map/signalLight.ts).
 *  Uso: npx tsx tools/signal-sprites.ts */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { transformSync } from "esbuild";
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");

const OUT = "apps/mobile/assets/semaforos";
async function main() {
  const js = transformSync(readFileSync("apps/web/src/map/signalLight.ts", "utf8"), { loader: "ts", format: "iife", globalName: "SL" }).code;
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.addScriptTag({ content: js });
  for (const c of ["r", "y", "g"]) for (const [name, fn] of [["calzada", "groundLightCanvas"], ["foco", "lampCanvas"], ["luz", "plainLampCanvas"]] as const) {
    const url = await page.evaluate(`SL.${fn}("${c}").toDataURL("image/png")`) as string;
    writeFileSync(`${OUT}/${name}-${c}.png`, Buffer.from(url.split(",")[1]!, "base64"));
  }
  const head = await page.evaluate('SL.headCanvas().toDataURL("image/png")') as string;
  writeFileSync("apps/mobile/assets/semaforo.png", Buffer.from(head.split(",")[1]!, "base64"));      // el ícono de todos los semáforos
  await browser.close();
}
void main();
