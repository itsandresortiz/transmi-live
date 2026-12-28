/** Genera para la app las imágenes de los paraderos con el mismo dibujo de la web (apps/web/src/map/stopSign.ts).
 *  Uso: npx tsx tools/stop-sprites.ts */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { transformSync } from "esbuild";
const { chromium } = createRequire(import.meta.url)("playwright") as typeof import("playwright");

const OUT = "apps/mobile/assets/paraderos";
async function main() {
  const js = transformSync(readFileSync("apps/web/src/map/stopSign.ts", "utf8"), { loader: "ts", format: "iife", globalName: "SS" }).code;
  mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch(), page = await browser.newPage();
  await page.addScriptTag({ content: js });
  const save = async (name: string, call: string) => { const url = await page.evaluate(`SS.${call}.toDataURL("image/png")`) as string; writeFileSync(`${OUT}/${name}.png`, Buffer.from(url.split(",")[1]!, "base64")); };
  await save("paradero", "stopSignCanvas()");
  await save("estacion", 'stopSignCanvas("rojo")');
  for (const k of ["zonal", "alimentador", "dual", "otro", "mas"]) await save(`ruta-${k}`, `routeBadgeCanvas("${k}")`);
  await browser.close();
}
void main();
