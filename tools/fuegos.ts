/**
 * Saca las imágenes de los fuegos artificiales de la app (`apps/mobile/assets/fuegos/`) del mismo dibujo que usa la web
 * (`apps/web/src/ui/fireworks.ts`). En la app cada explosión son dos imágenes que crecen y caen: como todas las chispas se frenan igual,
 * agrandar la imagen da exactamente el mismo movimiento que mover cada chispa, y el teléfono casi no trabaja.
 *
 *   npx tsx tools/fuegos.ts      (necesita Playwright con Chromium; NODE_PATH si está instalado aparte)
 */
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { buildSync } from "esbuild";

const OUT = "apps/mobile/assets/fuegos";
const js = buildSync({ stdin: { contents: `export * from "./apps/web/src/ui/fireworks"; export * from "./packages/application/src/new-year";`, resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", globalName: "F", tsconfigRaw: { compilerOptions: { paths: { "@transmi/application": ["./packages/application/src/new-year.ts"] }, baseUrl: process.cwd() } } as never, alias: { "@transmi/application": `${process.cwd()}/packages/application/src/new-year.ts` } }).outputFiles[0]!.text;
const font = readFileSync("apps/web/public/fonts/TMWide-ExtraBold.woff2").toString("base64");

function draw(): Record<string, string> {      // corre en el navegador
  const F = (window as unknown as { F: any }).F, out: Record<string, string> = {};
  const cv = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!; x.globalCompositeOperation = "lighter"; return [c, x] as const; };
  const burst = (name: string, kind: string, color: string, seed: number, t: number, tw: number) => {
    const N = 560, [c, x] = cv(N, N), k = kind === "sauce" ? 2.1 : 3;
    F.drawBurst(x, F.sparksOf({ kind }, seed), { kind, color }, N / 2, N / 2, (N * 0.475) / 1.02 / F.sparkSpread(t, k), t, 2.6, { fall: false, twinkle: tw, flash: false });
    out[name] = c.toDataURL("image/png");
  };
  Object.keys(F.FIREWORK_COLORS).forEach((color, i) => { burst(`esfera-${color}-a`, "esfera", color, 11 + i * 17, 0.42, 0); burst(`esfera-${color}-b`, "esfera", color, 11 + i * 17, 1.05, 2); });
  for (const [i, color] of ["rojo", "azul"].entries()) { burst(`anillo-${color}-a`, "anillo", color, 50 + i * 9, 0.42, 0); burst(`anillo-${color}-b`, "anillo", color, 50 + i * 9, 0.95, 2); }
  burst("sauce-a", "sauce", "dorado", 96, 0.8, 0); burst("sauce-b", "sauce", "dorado", 96, 1.75, 2);
  // el saludo y las cifras del año, hechos de chispas; dos versiones que titilan distinto
  const FS = 170, step = FS / 14, dot = step * 2.1;
  for (const [v, tw] of [["a", 0], ["b", 3.1]] as const) {
    const t = F.textDots(["¡Feliz año"], FS, step), [c, x] = cv(t.w + 50, t.h + 40);
    F.drawText(x, t.dots, c.width / 2, c.height / 2, 9, 0, dot, t.h, tw, 0.07); out[`feliz-${v}`] = c.toDataURL("image/png");
    const W = 160, H = 230, [d, y] = cv(W * 11, H);
    [..."0123456789!"].forEach((ch, i) => { const g = F.textDots([ch], FS, step, 20 + i); F.drawText(y, g.dots, W * (i + 0.5), H / 2, 9, 0, dot, g.h, tw, 0.07); }); out[`cifras-${v}`] = d.toDataURL("image/png");
  }
  // cohete (cabeza arriba, estela abajo) y resplandor
  const [c, x] = cv(48, 240), g = x.createLinearGradient(0, 20, 0, 240); g.addColorStop(0, "rgba(255,236,190,.95)"); g.addColorStop(0.35, "rgba(255,201,77,.45)"); g.addColorStop(1, "rgba(255,201,77,0)");
  x.fillStyle = g; x.beginPath(); x.moveTo(20, 24); x.lineTo(28, 24); x.lineTo(24.5, 240); x.lineTo(23.5, 240); x.fill();
  const h = x.createRadialGradient(24, 24, 0, 24, 24, 24); h.addColorStop(0, "#fff"); h.addColorStop(0.2, "rgba(255,240,205,.9)"); h.addColorStop(0.45, "rgba(255,210,110,.3)"); h.addColorStop(1, "rgba(255,201,77,0)"); x.fillStyle = h; x.fillRect(0, 0, 48, 48);
  out.cohete = c.toDataURL("image/png");
  const [e, z] = cv(160, 160), q = z.createRadialGradient(80, 80, 0, 80, 80, 80); q.addColorStop(0, "rgba(255,255,255,.9)"); q.addColorStop(0.3, "rgba(255,255,255,.35)"); q.addColorStop(1, "rgba(255,255,255,0)"); z.fillStyle = q; z.fillRect(0, 0, 160, 160);
  out.brillo = e.toDataURL("image/png");
  out.sombra = F.shadow().toDataURL("image/png");
  return out;
}

void (async () => {
  const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: any };
  const b = await chromium.launch(), p = await b.newPage();
  await p.setContent(`<style>@font-face{font-family:"TM Wide";src:url(data:font/woff2;base64,${font});font-weight:800}</style><b style="font:800 20px 'TM Wide'">¡Feliz año!</b>`);
  await p.addScriptTag({ content: `var __name=(f)=>f;${js};window.F=F` });
  await p.evaluate("document.fonts.load('800 40px \"TM Wide\"')");
  const imgs = (await p.evaluate(draw)) as Record<string, string>;
  await b.close();
  mkdirSync(OUT, { recursive: true });
  for (const [n, u] of Object.entries(imgs)) writeFileSync(`${OUT}/${n}.png`, Buffer.from(u.split(",")[1]!, "base64"));
  // 256 tonos por imagen bastan (cada una es de un solo color) y pesan la cuarta parte; el resplandor no, que se vería a anillos
  execFileSync("python3", ["-c", "import sys,glob\nfrom PIL import Image\nfor f in glob.glob(sys.argv[1]+'/*.png'):\n  if 'brillo' not in f and 'sombra' not in f and 'feliz' not in f and 'cifras' not in f: Image.open(f).quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(f, optimize=True)", OUT], { stdio: "inherit" });
  console.log(`${Object.keys(imgs).length} imágenes en ${OUT}`);
})();
