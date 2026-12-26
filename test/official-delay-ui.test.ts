import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * El retraso que informa TransMilenio es el de la SALIDA del bus: se conserva, pero ninguna pantalla puede usarlo como si dijera cómo va el
 * bus ahora (ver packages/domain/src/transit/delay.ts). Web, iPhone y Android lo muestran con la misma frase y solo en la ficha del bus.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SKIP = new Set(["node_modules", "dist", "test", "ios-build", ".expo", "public"]);
function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (SKIP.has(e.name) ? [] : e.isDirectory() ? files(join(dir, e.name)) : /\.(tsx?|swift|kt)$/.test(e.name) ? [join(dir, e.name)] : []));
}
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");
const using = (list: string[], re: RegExp) => list.filter((f) => re.test(read(f))).map((f) => relative("", f)).sort();
const screens = files("apps"), core = [...files("packages/domain/src"), ...files("packages/application/src"), ...files("packages/infrastructure/src")];
const CARDS = ["apps/mobile/app/bus/[id].tsx", "apps/web/src/ui/views.tsx"];

describe("el retraso oficial en las pantallas", () => {
  it("se muestra solo en la ficha del bus, una vez, con la frase compartida", () => {
    expect(screens.length).toBeGreaterThan(100);
    expect(using(screens, /departure(Of|Text)\(/)).toEqual(CARDS);
    for (const f of CARDS) {
      expect(read(f).match(/departureOf\(/g)).toHaveLength(1);
      expect(read(f)).toContain("departureText(transit.departureOf(v))");
    }
  });
  it("ninguna pantalla lee el dato crudo ni habla de puntualidad", () => {
    expect(using(screens, /delaySeconds|\.tripUpdates\b|departureDelay\(|delayOf|hasDelays|averageDelay|[Pp]untualidad/)).toEqual([]);
  });
  it("el núcleo no lo usa para contar, ordenar, promediar ni calcular llegadas", () => {
    expect(using(core, /departureOf\(/)).toEqual(["packages/application/src/transit-state.ts"]);
    expect(using(core, /delaySeconds/)).toEqual([
      "packages/application/src/official-delay.ts", "packages/application/src/transit-state.ts",
      "packages/domain/src/transit/trip-update.ts", "packages/infrastructure/src/gtfsrt/decoders.ts",
    ]);
  });
});
