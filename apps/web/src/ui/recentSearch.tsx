import { create } from "zustand";
import { pushRecent, rememberable, sameSearch, type PlanPlace, type RecentSearch } from "@transmi/application";
import { routeTitle, SYSTEM_LABEL } from "@transmi/domain";
import { transit } from "../composition-root";
import { safeStorage } from "../storage";
import { routeBadgeColor, type MapTheme } from "../map/theme";
import { usePlanner } from "./plannerStore";
import { useUi } from "./store";
import { stopText } from "./stopname";
import { Chevron } from "./icons";

const KEY = "tm.searches.v1";
const load = (): RecentSearch[] => {
  try {
    const a = JSON.parse(safeStorage.get(KEY) ?? "[]") as RecentSearch[];
    return Array.isArray(a) ? a.filter((x) => x && (x.k === "place" ? rememberable(x.place) : (x.k === "route" || x.k === "stop") && typeof x.id === "string")) : [];
  } catch { return []; }
};

/** Lo que se abrió desde el buscador (rutas, paradas, lugares): solo en este navegador. */
export const useRecentSearches = create<{ list: RecentSearch[]; add(x: RecentSearch): void; clear(): void }>((set, get) => ({
  list: load(),
  add: (x) => { const list = pushRecent(get().list, x, sameSearch); safeStorage.set(KEY, JSON.stringify(list)); set({ list }); },
  clear: () => { safeStorage.set(KEY, "[]"); set({ list: [] }); },
}));
export const rememberSearch = (x: RecentSearch) => useRecentSearches.getState().add(x);

interface Acts { openRoute(id: string): void; openStop(id: string): void; openGroup(ids: string[]): void }

/** «Recientes» del buscador, con el campo vacío: un toque y se vuelve a abrir. */
export function RecentSearches({ th, act, only }: { th: MapTheme; act: Acts; /** Solo rutas (pestaña Rutas) o solo paradas y lugares (Paradas). */ only: "routes" | "stops" }) {
  const list = useRecentSearches((s) => s.list);
  const rows = list.filter((x) => (only === "routes" ? x.k === "route" : x.k !== "route")).flatMap((x) => {
    if (x.k === "route") {
      const r = transit.network.routes.get(x.id);
      return r ? [{ key: "r" + r.id, badge: r.shortName, color: routeBadgeColor(th, r), title: r.longName ? routeTitle(r) : SYSTEM_LABEL[r.system], sub: `Ruta ${r.shortName} · ${SYSTEM_LABEL[r.system]}`, go: () => act.openRoute(r.id) }] : [];
    }
    if (x.k === "stop") {
      const st = transit.stopById(x.id);
      if (!st) return [];
      const ids = (x.ids ?? []).filter((id) => transit.stopById(id));
      const group = ids.length > 1;
      return [{ key: "s" + st.id, badge: group ? "TM" : "·", color: group ? th.troncal : th.system.otro, title: group ? transit.labelOf(st).title : stopText(st), sub: group ? "Estación" : "Parada", go: () => { rememberSearch(x); if (group) act.openGroup(ids); else act.openStop(st.id); } }];
    }
    const pl = x.place;
    return [{ key: "p" + pl.name + pl.position.lat, badge: "↗", color: "var(--accent, #0a84ff)", title: pl.name.split(" · ")[0]!, sub: pl.detail ?? "Cómo llegar", go: () => goPlace(pl) }];
  }).slice(0, 5);
  if (!rows.length) return null;
  return (
    <>
      <div className="sec sec-act" style={{ marginTop: 14 }}>Recientes <button className="linkbtn" onClick={() => useRecentSearches.getState().clear()} aria-label="Borrar las búsquedas recientes">Borrar</button></div>
      <div className="list">
        {rows.map((r) => (
          <button key={r.key} className="row" onClick={r.go} aria-label={`${r.title}, ${r.sub}`}>
            <span className="rb sm" style={{ ["--c" as string]: r.color }}>{r.badge}</span>
            <span className="rm"><span className="rt">{r.title}</span><span className="rs">{r.sub}</span></span><span className="chev"><Chevron /></span>
          </button>
        ))}
      </div>
    </>
  );
}

/** Abre «Cómo llegar» desde donde estás hasta el lugar (y lo deja en recientes). */
export function goPlace(pl: PlanPlace) {
  rememberSearch({ k: "place", place: pl });
  usePlanner.getState().setPlace("origin", "me"); usePlanner.getState().setPlace("dest", pl); useUi.getState().setTab("viaje");
}
