import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

const py = (code: string) => JSON.parse(execFileSync("python3", ["-c", `import sys, json, datetime; sys.path.insert(0, "scripts"); import build_schedule as b; print(json.dumps(${code}))`], { encoding: "utf8", env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" } }));

describe("festivos que el GTFS aún no trae", () => {
  const official2026 = "20260101 20260112 20260323 20260402 20260403 20260501 20260518 20260608 20260615 20260629 20260713 20260720 20260807 20260817 20261012 20261102 20261116 20261208 20261225".split(" ");
  it("da para 2026 las mismas fechas que publica TransMilenio", () => expect(py("b.holidays(2026)")).toEqual(official2026));
  it("completa 2027 (el 1 de enero es festivo) sin tocar lo publicado", () => {
    const d = py(`b.fill_holidays({"20260101": "su", "20261225": "sa"}, datetime.date(2026, 12, 26))`);
    expect(d).toMatchObject({ "20270101": "su", "20270111": "su", "20270325": "su", "20270326": "su", "20261225": "sa" });
    expect(d["20260112"]).toBeUndefined();
    expect(Object.keys(d).filter((k) => k.startsWith("2027"))).toHaveLength(19);
  });
});
