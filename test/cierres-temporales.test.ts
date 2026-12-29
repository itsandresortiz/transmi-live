import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEMP_NOTICES, tempNoticeAlerts } from "@transmi/infrastructure";

/** Un GTFS mínimo con la 8 en sus dos sentidos (un código por sentido), la H15 y la K23, corregido «hoy». Devuelve las paradas de cada viaje. */
function stopsOn(today: string): Record<string, string[]> {
  const dir = mkdtempSync(join(tmpdir(), "cierres-")), code = `
import sys, json, zipfile, csv, io
sys.path.insert(0, "scripts")
import patch_gtfs as p
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(src, "w") as z:
    z.writestr("routes.txt", "route_id,route_short_name\\nS8,8\\nN8,8\\nH,H15\\nK,K23\\n")
    z.writestr("trips.txt", "route_id,service_id,trip_id,shape_id\\nS8,1,s8,a\\nN8,1,n8,b\\nH,1,h,c\\nK,1,k,d\\n")
    z.writestr("stops.txt", "stop_id,stop_name\\n" + "".join(f"{i},{i}\\n" for i in ("A", "Z", "74430", "74432", "74433", "74434")))
    t = {"s8": ["A", "74434", "Z"], "n8": ["Z", "74433", "A"], "h": ["A", "74430", "Z"], "k": ["A", "74434", "Z"]}
    z.writestr("stop_times.txt", "trip_id,arrival_time,departure_time,stop_id,stop_sequence\\n" + "".join(f"{k},05:0{i}:00,05:0{i}:00,{s},{i}\\n" for k, v in t.items() for i, s in enumerate(v)))
so, sys.stdout = sys.stdout, io.StringIO()
p.main(src, dst, sys.argv[3])
sys.stdout = so
out = {}
for r in csv.DictReader(io.TextIOWrapper(zipfile.ZipFile(dst).open("stop_times.txt"))): out.setdefault(r["trip_id"], []).append(r["stop_id"])
print(json.dumps(out))`;
  try {
    return JSON.parse(execFileSync("python3", ["-c", code, join(dir, "a.zip"), join(dir, "b.zip"), today], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const off = (d: string): string[] => JSON.parse(execFileSync("python3", ["-c", `import sys, json; sys.path.insert(0, "scripts"); import patch_gtfs as p; print(json.dumps(sorted(p.suspended("${d}"))))`], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }));

describe("cierres de Calle 53 (28-dic-2026 a 11-ene-2027)", () => {
  const normal = { s8: ["A", "74434", "Z"], n8: ["Z", "74433", "A"], h: ["A", "74430", "Z"], k: ["A", "74434", "Z"] };
  it("antes y después no cambia nada", () => { expect(stopsOn("2026-12-27")).toEqual(normal); expect(stopsOn("2027-01-12")).toEqual(normal); });
  it("con el vagón 3 cerrado, la 8 hacia el sur pasa al 2 y la K23 se lo salta; hacia el norte sigue igual", () => {
    for (const d of ["2026-12-28", "2027-01-06"]) expect(stopsOn(d)).toEqual({ ...normal, s8: ["A", "74432", "Z"], k: ["A", "Z"] });
  });
  it("con el vagón 1 cerrado, la H15 pasa al 3 y la 8 vuelve a su sitio", () => {
    for (const d of ["2027-01-07", "2027-01-11"]) expect(stopsOn(d)).toEqual({ ...normal, h: ["A", "74434", "Z"] });
  });
  it("la B23 y la K23 quedan sin horario solo hasta el 9 de enero", () => {
    expect(off("2026-12-27")).toEqual([]); expect(off("2027-01-09")).toEqual(["B23", "K23"]); expect(off("2027-01-10")).toEqual([]);
  });
  it("las rutas en pausa por temporada vuelven después del 8 de enero", () => {
    const six = ["B55", "C73", "D55", "H76", "J73", "J76"], on = (d: string) => tempNoticeAlerts(Date.parse(`${d}T12:00:00-05:00`), () => []).some((a) => /C73-J73/.test(a.title ?? ""));
    for (const d of ["2026-12-28", "2027-01-08"]) { expect(off(d)).toEqual(expect.arrayContaining(six)); expect(on(d)).toBe(true); }
    expect(off("2027-01-09")).not.toEqual(expect.arrayContaining(["C73"])); expect(on("2027-01-09")).toBe(false);
  });
  it("cada aviso sale en sus fechas", () => {
    const on = (d: string) => tempNoticeAlerts(Date.parse(`${d}T12:00:00-05:00`), () => [], TEMP_NOTICES.filter((n) => /Calle 53|B23 y la K23/.test(n.title))).map((a) => a.title);
    expect(on("2026-12-27")).toEqual([]);
    expect(on("2027-01-06")).toEqual(["Calle 53: vagón 3 cerrado hacia el sur", "La B23 y la K23 no operan hasta el 9 de enero"]);
    expect(on("2027-01-07")).toEqual(["Calle 53: vagón 1 cerrado hacia el sur", "La B23 y la K23 no operan hasta el 9 de enero"]);
    expect(on("2027-01-11")).toEqual(["Calle 53: vagón 1 cerrado hacia el sur"]);
    expect(on("2027-01-12")).toEqual([]);
  });
});
