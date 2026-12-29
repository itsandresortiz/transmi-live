import type { Stop, StopLabel, TransitNetwork } from "@transmi/domain";
import { byRouteName } from "./route-order";

/** Lo que hace falta de `TransitState` (la web se lo pasa al mapa sin el estado entero). */
export interface PlatformSource { readonly network: TransitNetwork; labelOf(stop: Stop): StopLabel }

/**
 * Lo que dice el mapa junto a una plataforma de portal: el número y las rutas que se toman ahí («T4 · F19»). Antes era un punto blanco
 * sin nada y en Portal Suba había cuatro casi encima uno de otro: no se sabía cuál era cuál ni se podía tocar el que uno quería.
 * Solo cuentan las rutas que **salen** o pasan por ahí (no la que termina en esa plataforma: ahí uno se baja, no se sube).
 */
const cache = new WeakMap<object, Map<string, string>>();
export function platformTag(state: PlatformSource, stopId: string): string | null {
  let m = cache.get(state.network);
  if (!m) {
    m = new Map();
    const board = new Map<string, Set<string>>();
    for (const [rid, shapes] of state.network.shapes) for (const sh of shapes) sh.stopIds.forEach((id, i) => {
      if (i === sh.stopIds.length - 1) return;
      const name = state.network.routes.get(rid)?.shortName ?? rid;
      (board.get(id) ?? board.set(id, new Set()).get(id)!).add(name);
    });
    for (const s of state.network.stops.values()) {
      const p = state.labelOf(s).platform;
      if (!p) continue;
      const r = [...(board.get(s.id) ?? [])].sort(byRouteName);
      m.set(s.id, r.length ? `${p} · ${r.slice(0, 3).join(" ")}${r.length > 3 ? ` +${r.length - 3}` : ""}` : p);
    }
    cache.set(state.network, m);
  }
  return m.get(stopId) ?? null;
}
