import { describe, expect, it } from "vitest";
import { matchParts } from "../src";

const show = (t: string, q: string) => matchParts(t, q).map((p) => (p.hit ? `[${p.text}]` : p.text)).join("");
describe("resaltar lo que se escribió", () => {
  it("sin importar tildes ni mayúsculas", () => {
    expect(show("Portal Suba", "suba")).toBe("Portal [Suba]");
    expect(show("Av. Jiménez", "jimenez")).toBe("Av. [Jiménez]");
  });
  it("palabra por palabra cuando no está seguido", () => expect(show("Portal de Suba", "portal suba")).toBe("[Portal] de [Suba]"));
  it("nada escrito, o nada que coincida: el nombre entero", () => {
    expect(matchParts("Héroes", "")).toEqual([{ text: "Héroes", hit: false }]);
    expect(show("Héroes", "xyz")).toBe("Héroes");
  });
  it("nunca pierde letras", () => expect(matchParts("Cra. 47 · 15", "47").map((p) => p.text).join("")).toBe("Cra. 47 · 15"));
});
