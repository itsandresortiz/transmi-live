import { useMemo } from "react";
import {
  arrivalAtIndex, busStopTimes, upcomingAtStop, kpis, listVehicles, normalize, routeDetail, routesAtStop, searchAlerts, searchRoutes, searchStopGroups, siblingStops,
  pickDirection, routeDirections, shapeSchedule,
} from "@transmi/application";
import { useRide } from "./ride";
import { nowMode } from "./plannerStore";
import { LIVE_DOWN_TEXT, LIVE_DOWN_TITLE, downText, liveDown } from "./liveStatus";
import { haptic } from "./haptics";
import { departureText, routeCodes, routeOfficialName, routeTitle, routeVariant, ALERT_EFFECT_LABEL, SERVICE_GROUPS, SERVICE_GROUP_LABEL, inServiceGroup, systemFullLabel, SYSTEM_LABEL, type Route, type ServiceGroup, type SystemType, type Vehicle, ownerMessageUntil } from "@transmi/domain";
import { useActiveMessages } from "./messages";
import { transit } from "../composition-root";
import estaciones from "../data/estaciones.json";
import { Back, Bus, Chevron } from "./icons";
import { nowMs } from "../clock";
import { stopCode, stopKind, stopTag, stopText } from "./stopname";
import { FirstBadge, LastBadge, RouteSchedule, RouteStatusNote, clockOfDay } from "./lastService";
import { FavoritesSection, NearbySection, QuickTrips, StarButton } from "./mine";
import { ShareButton } from "./share";
import { useFavs } from "./favorites";
import { useLocation } from "./location";
import { alertView, routeAlertViews, serviceDay, alertsFor, connectionStatus, nearestStops, routeIdsAtStops } from "@transmi/application";
import { useState } from "react";
import { useUi } from "./store";
import { agoShort, etaText, stopsAwayText, untilText } from "./format";
import { useEffect, useRef } from "react";
import { useNow, useTransitVersion } from "./hooks";
import { routeBadgeColor, type MapTheme } from "../map/theme";
import { placeToPlan, sameSpot, type PlanPlace } from "@transmi/application";
import { usePlaceIndex } from "./lugaresOficiales";
import { geocode } from "./geocode";
import { RecentSearches, goPlace, rememberSearch } from "./recentSearch";

/** Lugares y direcciones que coinciden con lo escrito: un clic abre «Cómo llegar» con ese destino (buscador único). */
function PlacesSection({ query }: { query: string }) {
  const q = query.trim();
  const ix = usePlaceIndex();
  const me = useLocation((l) => l.me);
  const official = useMemo(() => (ix && q.length >= 3 ? ix.search(q, me, 3).map((pl) => placeToPlan(transit, pl)) : []), [ix, q, me]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [remote, setRemote] = useState<PlanPlace[]>([]);
  useEffect(() => {
    setRemote([]);
    if (q.length < 4) return;
    const ctl = new AbortController();
    const t = setTimeout(() => { void geocode(q, me, ctl.signal).then((r) => setRemote(r.slice(0, 3))).catch(() => undefined); }, 450);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);   // eslint-disable-line react-hooks/exhaustive-deps
  const places: PlanPlace[] = [...official];
  for (const r of remote) if (places.length < 4 && !places.some((o) => Math.abs(o.position.lat - r.position.lat) + Math.abs(o.position.lon - r.position.lon) < 0.0008 || sameSpot(o, r))) places.push(r);
  if (!places.length) return null;
  const go = (pl: PlanPlace) => goPlace(pl);
  return (
    <>
      <h3 className="sh-mini">Lugares · cómo llegar</h3>
      <div className="list">
        {places.map((pl, i) => (
          <button key={`${pl.name}${i}`} className="row" onClick={() => go(pl)} aria-label={`Cómo llegar a ${pl.name}`}>
            <span className="rb sm" style={{ ["--c" as string]: "var(--accent, #0a84ff)" }}>↗</span>
            <span className="rm"><span className="rt">{pl.name}</span>{pl.detail ? <span className="rs">{pl.detail}</span> : null}</span><span className="chev"><Chevron /></span>
          </button>
        ))}
      </div>
    </>
  );
}

export interface Actions {
  openRoute(id: string, busId?: string): void;
  openStop(id: string): void;
  openGroup(ids: string[]): void;
  followBus(id: string): void;
  focusBus(id: string, keepTarget?: boolean): void;
  focusStop(id: string): void;
  focusStation(i: number): void;
  focusAlert(i: number): void;
}
type Props = { th: MapTheme; act: Actions };
const sysColor = (th: MapTheme, s: SystemType) => th.system[s];

const Empty = ({ title, text }: { title: string; text: string }) =>
  <div className="empty"><Bus /><b>{title}</b>{text}</div>;

function Chips({ th }: { th: MapTheme }) {
  const { system, setSystem } = useUi();
  return (
    <div className="chips" role="group" aria-label="Filtrar por sistema">
      <button className="chip" aria-pressed={system === null} onClick={() => setSystem(null)}>Todos</button>
      {/* como se dice al viajar: TransMilenio (troncales y cable) o SITP (zonales, duales y alimentadores) */}
      {SERVICE_GROUPS.map((s) => (
        <button key={s} className="chip" style={{ ["--c" as string]: sysColor(th, s === "transmilenio" ? "troncal" : "zonal") }} aria-pressed={system === s} onClick={() => setSystem(system === s ? null : s)}>
          <i />{SERVICE_GROUP_LABEL[s]}
        </button>
      ))}
    </div>
  );
}

function More({ shown, total }: { shown: number; total: number }) {
  const more = useUi((s) => s.more);
  return total > shown ? <button className="more" onClick={more}>Ver más ({total - shown})</button> : null;
}

/** Cifras generales del servicio (buses, rutas activas y avisos). Viven en Ajustes: son más de información que de uso diario. */
export function ServiceStats() {
  useTransitVersion();
  const k = kpis(transit);
  const { setTab, setSettingsOpen, setSheet } = useUi();
  const go = (f: () => void) => () => { f(); setSettingsOpen(false); setSheet("half"); };
  return (
    <div className="stats">
      <div className="stat"><b>{k.vehicles.toLocaleString("es-CO")}</b><span>Buses en vivo</span></div>
      <div className="stat"><b>{k.routes}</b><span>Rutas activas</span></div>
      <button className="stat" onClick={go(() => setTab("avisos"))}><b>{k.alerts}</b><span>Avisos</span></button>
    </div>
  );
}

/** Cuando la fuente no publica buses, se explica en vez de dejar el mapa vacío sin motivo. */
export function NoDataNote() {
  useTransitVersion();
  const now = useNow();
  const st = connectionStatus(transit, now);
  if (st.connection === "live" || st.connection === "waiting" || st.connection === "connecting" || transit.fleet.size > 0) return null;
  return (
    <div className="card nodata" role="status">
      <div className="ct">{st.connection === "stale" ? "Sin señal con el servicio" : nowMode() === "schedule" ? downText().title : "Aún no hay buses en el mapa"}</div>
      <div className="cs">{st.connection === "stale" ? "No pudimos hablar con el servidor. Cuando vuelva la conexión se actualiza solo."
        : `TransMilenio no está publicando buses${st.ageSeconds != null ? ` desde hace ${agoShort(st.ageSeconds)}` : " por ahora"}. ${nowMode() === "schedule" ? "A esta hora debería haber servicio, así que el problema parece estar en la fuente de datos de TransMilenio, no en tu celular. Mientras vuelve, puedes consultar horarios y planear viajes según el horario programado." : "Es normal en la madrugada, antes de que empiece la operación; apenas reporten, aparecen aquí solos."}`}</div>
    </div>
  );
}

/** Segunda línea de una ruta: su tipo, los códigos con que la conoce la gente si vienen pareados (HK635 → K635 y H635) y su variante. */
export function routeSub(r: Route): string {
  const codes = routeCodes(r);
  return [systemFullLabel(r.system), codes.length > 1 ? codes.join(" y ") : "", routeVariant(r) ?? ""].filter(Boolean).join(" · ");
}

export function RoutesView({ th, act }: Props) {
  useTransitVersion();
  const { query, system, limit } = useUi();
  // una fila por ruta aunque TransMilenio publique cada sentido con otro código (como en la app); la ficha tiene el selector de sentido
  const list = searchRoutes(transit, { query, system, mergeDirections: true });
  const counts = useMemo(() => {
    const byId = new Map<string, number>(), m = new Map<string, number>();
    for (const v of transit.fleet.values()) byId.set(v.routeId, (byId.get(v.routeId) ?? 0) + 1);
    for (const r of transit.routes()) m.set(r.id, transit.routeFamily(r.id).reduce((n, id) => n + (byId.get(id) ?? 0), 0));      // los dos sentidos
    return m;
  }, [transit.version]); // eslint-disable-line react-hooks/exhaustive-deps
  const page = list.slice(0, limit);
  return (
    <>
      <NoDataNote />
      {!transit.network.routes.size && <div aria-label="Cargando rutas" role="status">{[0, 1, 2, 3, 4, 5].map((i) => <span key={i} className="skel" style={{ height: 58, marginBottom: 8, opacity: 1 - i * 0.12 }} />)}</div>}
      <FavoritesSection th={th} act={act} />
      {!query.trim() && !system && <RecentSearches th={th} act={act} only="routes" />}
      {!query.trim() && !system && <><QuickTrips /><NearbySection th={th} act={act} compact /></>}
      {!query.trim() && !system && <div className="sec" style={{ marginTop: 14 }}>Todas las rutas</div>}
      <Chips th={th} />
      {!list.length ? <Empty title="Sin resultados" text="Prueba con otro número de ruta o destino." /> : (
        <div className="list">
          {page.map((r) => (
            <button key={r.id} className="row" aria-label={`Ruta ${r.shortName}, ${SYSTEM_LABEL[r.system]}${r.longName ? `, ${routeTitle(r)}` : ""}, ${liveDown() ? "sin datos en vivo" : `${counts.get(r.id) ?? 0} buses en servicio`}`} onClick={() => { rememberSearch({ k: "route", id: r.id }); act.openRoute(r.id); }}>
              <span className="rb" style={{ ["--c" as string]: routeBadgeColor(th, r) }}>{r.shortName}</span>
              <span className="rm"><span className="rt" title={routeOfficialName(r)}>{r.longName ? routeTitle(r) : SYSTEM_LABEL[r.system]}</span><span className="rs">{routeSub(r)}</span></span>
              <span className="rr">{liveDown() ? "" : `${counts.get(r.id) ?? 0} `}<Bus /></span>
              <span className="chev"><Chevron /></span>
            </button>
          ))}
          <More shown={page.length} total={list.length} />
        </div>
      )}
    </>
  );
}

function BusRow({ v, th, act }: { v: Vehicle } & Props) {
  const r = transit.routeOf(v);
  return (
    <button className="row" onClick={() => act.focusBus(v.id)}>
      <span className="rb sm" style={{ ["--c" as string]: routeBadgeColor(th, r, v.system) }}>{r?.shortName ?? v.routeId}</span>
      <span className="rm"><span className="rt">{v.plate || v.label || v.id}</span><span className="rs">{r?.longName ? routeTitle(r) : SYSTEM_LABEL[v.system]}</span></span>
    </button>
  );
}

/** Sin buses en la calle: se explica y se muestran las rutas que, según su horario, deberían estar funcionando o van a empezar. */
function NoBusesNow({ th, act, system }: Props & { system: ServiceGroup | null }) {
  const nowMs = useNow();
  const { running, soon } = useMemo(() => {
    const run: Route[] = [], next: { r: Route; at: number }[] = [];
    const seen = new Set<string>();
    for (const r of transit.network.routes.values()) {
      if (!inServiceGroup(r.system, system) || seen.has(r.shortName)) continue;
      const st = transit.serviceEnds.routeStatus(r.id, nowMs, 0);
      if (!st) continue;
      if (st.state === "running") { run.push(r); seen.add(r.shortName); }
      else if (st.state === "before" && st.firstStart - serviceDay(nowMs).secs < 3 * 3600) { next.push({ r, at: st.firstStart }); seen.add(r.shortName); }
    }
    const byName = (a: Route, b: Route) => a.shortName.localeCompare(b.shortName, "es", { numeric: true });
    return { running: run.sort(byName), soon: next.sort((a, b) => a.at - b.at || byName(a.r, b.r)) };
  }, [Math.floor(nowMs / 60_000), system, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <NoDataNote />
      {nowMode() === "schedule" ? <Empty title={downText().title} text="Aquí aparecerán los buses en cuanto TransMilenio vuelva a enviar su ubicación. Mientras tanto, estas son las rutas que según el horario deberían estar funcionando." /> : <Empty title="Ningún bus en la calle ahora" text="Cuando TransMilenio vuelva a reportar, los buses aparecen aquí." />}
      {running.length > 0 && (
        <div className="endedrow" style={{ textAlign: "center" }}>
          <small>Rutas con servicio a esta hora, según su horario (en gris porque aún no reportan buses)</small>
          <div>{running.slice(0, 40).map((r) => <button key={r.id} className="rb idle" title="Según su horario debería estar en servicio, pero ahora no hay buses reportando" style={{ ["--c" as string]: routeBadgeColor(th, r) }} onClick={() => act.openRoute(r.id)}>{r.shortName}</button>)}{running.length > 40 && <span className="more">+{running.length - 40}</span>}</div>
        </div>
      )}
      {soon.length > 0 && (
        <div className="endedrow" style={{ textAlign: "center", marginTop: 16 }}>
          <small>Aún no empiezan · más tarde</small>
          <div>{soon.slice(0, 30).map(({ r, at }) => <button key={r.id} className="rb off" title={`Primer bus a las ${clockOfDay(at)}`} style={{ ["--c" as string]: routeBadgeColor(th, r) }} onClick={() => act.openRoute(r.id)}>{r.shortName} <small style={{ opacity: .8, fontWeight: 500 }}>{clockOfDay(at).replace(" a. m.", "").replace(" p. m.", "")}</small></button>)}{soon.length > 30 && <span className="more">+{soon.length - 30}</span>}</div>
        </div>
      )}
    </>
  );
}

export function BusesView({ th, act }: Props) {
  useTransitVersion();
  const { query, system, limit } = useUi();
  const list = listVehicles(transit, { query, system });
  const page = list.slice(0, limit);
  return (
    <>
      <Chips th={th} />
      {!list.length && !transit.fleet.size ? <NoBusesNow th={th} act={act} system={system} /> : !list.length ? <Empty title="Sin buses" text="Ningún bus coincide con el filtro." /> : (
        <div className="list">{page.map((v) => <BusRow key={v.id} v={v} th={th} act={act} />)}<More shown={page.length} total={list.length} /></div>
      )}
    </>
  );
}

export function StopsView({ th, act }: Props) {
  useTransitVersion();
  const { query, limit } = useUi();
  const q = normalize(query.trim());
  const stations = q
    ? (estaciones as [number, number, string, string, string][]).map((e, i) => ({ e, i })).filter(({ e }) => normalize(`${e[2]} ${e[3]} ${e[4]}`).includes(q))
    : [];
  const seen = new Set<string>();
  const uniq = stations.filter(({ e }) => !seen.has(e[2]) && !!seen.add(e[2]));
  const groups = useMemo(() => searchStopGroups(transit, query, limit), [query, limit, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!q) return <><RecentSearches th={th} act={act} only="stops" /><FavoritesSection th={th} act={act} /><NearbySection th={th} act={act} /><p className="hint" style={{ margin: "16px 2px" }}>O escribe arriba el nombre de una parada o estación, por ejemplo «Portal Norte».</p></>;
  if (!uniq.length && !groups.length) return <><PlacesSection query={query} /><Empty title="Sin resultados" text={transit.network.stops.size ? "No encontramos esa parada." : "Cargando las paradas de la ciudad…"} /></>;
  // las estaciones de la troncal que ya salen como grupo de vagones no se repiten
  const groupTitles = new Set(groups.map((g) => normalize(g.title)));
  return (
    <>
    <PlacesSection query={query} />
    <div className="list">
      {uniq.filter(({ e }) => !groupTitles.has(normalize(e[2]))).slice(0, 20).map(({ e, i }) => (
        <button key={`e${i}`} className="row" onClick={() => act.focusStation(i)}>
          <span className="rb sm" style={{ ["--c" as string]: th.troncal }}>TM</span>
          <span className="rm"><span className="rt">{e[2]}</span><span className="rs">{e[4]} · {e[3]}</span></span><span className="chev"><Chevron /></span>
        </button>
      ))}
      {groups.map((g) => {
        const wagons = g.stops.map((s) => transit.labelOf(s).wagon).filter((w): w is number => !!w);
        const plats = g.stops.filter((s) => transit.labelOf(s).platform).length;
        const kind = stopKind(g.stops[0]);
        const sub = g.stops.length === 1 ? (stopTag(g.stops[0]) ? `${kind} · ${stopTag(g.stops[0])}` : kind)
          : wagons.length >= 2 ? `${kind} · vagones ${[...new Set(wagons)].sort((a, b) => a - b).join(", ")}`
          : plats ? `${kind} · ${plats} plataformas` : `${kind} · ${g.stops.length} paradas`;
        return (
          <button key={g.stops[0]!.id} className="row" onClick={() => { const ids = g.stops.map((s) => s.id); rememberSearch(ids.length === 1 ? { k: "stop", id: ids[0]! } : { k: "stop", id: ids[0]!, ids }); if (ids.length === 1) act.openStop(ids[0]!); else act.openGroup(ids); }}>
            <span className="rb sm" style={{ ["--c" as string]: g.stops.length > 1 ? th.troncal : th.system.otro }}>{g.stops.length > 1 ? "TM" : (stopCode(g.stops[0]).slice(0, 5) || "·")}</span>
            <span className="rm"><span className="rt">{g.title}</span><span className="rs">{sub}</span></span><span className="chev"><Chevron /></span>
          </button>
        );
      })}
    </div>
    </>
  );
}

export function AlertsView({ th, act }: Props) {
  useTransitVersion();
  const { query, openAlert, setOpenAlert } = useUi();
  const [scope, setScope] = useState<"all" | "mine" | "near">("all");
  const favStops = useFavs((f) => f.stops), favRoutes = useFavs((f) => f.routes);
  const me = useLocation((l) => l.me);
  const all = searchAlerts(transit, query);
  const mine = useMemo(() => {
    if (!favStops.length && !favRoutes.length) return [];
    const routes = new Set([...favRoutes, ...routeIdsAtStops(transit, favStops)]);
    return alertsFor(transit, routes, new Set(favStops)).filter((x) => !x.alert.own);      // los propios ya salen arriba
  }, [favStops, favRoutes, transit.alerts, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const near = useMemo(() => {
    if (!me) return [];
    const ids = nearestStops(transit, me, 12, 800).map((n) => n.stop.id);
    return alertsFor(transit, routeIdsAtStops(transit, ids), new Set(ids)).filter((x) => !x.alert.own);      // los propios ya salen arriba
  }, [me, transit.alerts, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const hasMine = favStops.length + favRoutes.length > 0;
  const setTab = useUi((u) => u.setTab);
  const own = useActiveMessages();
  const base = scope === "mine" ? mine : scope === "near" ? near : all;
  const q = normalize(query.trim());
  const list = q ? base.filter((x) => all.some((y) => y.index === x.index)) : base;
  return (
    <>
      <div className="trip-top">
        <button className="back" onClick={() => setTab("rutas")}><Back /> Cerrar</button>
        <h2>Avisos del servicio</h2>
      </div>
      <div className="chips" role="group" aria-label="Qué avisos ver">
        <button className="chip" aria-pressed={scope === "all"} onClick={() => setScope("all")}>Todos ({all.length})</button>
        {hasMine && <button className="chip" aria-pressed={scope === "mine"} onClick={() => setScope("mine")}>De mis favoritos ({mine.length})</button>}
        {me && <button className="chip" aria-pressed={scope === "near"} onClick={() => setScope("near")}>Cerca de mí ({near.length})</button>}
      </div>
      {!hasMine && !me && <p className="hint" style={{ margin: "0 2px 10px" }}>Guarda paradas o rutas con ⭐, o activa tu ubicación, para ver solo los avisos que te afectan.</p>}
      {/* lo que escribe el dueño de la app va primero y se distingue de los avisos de TransMilenio */}
      {own.map((m) => (
        <div key={m.id} className="card" role="group">
          <span className={`pill ${m.important ? "bad" : "warn"}`}>Aviso de TransMi LIVE</span>
          <div className="ct">{m.text}</div>
          {ownerMessageUntil(m, Date.now() / 1000) && <div className="cs faint" style={{ fontSize: 12, marginTop: 4 }}>{ownerMessageUntil(m, Date.now() / 1000)}</div>}
        </div>
      ))}
      {!list.length ? (own.length ? null : <Empty title="Sin avisos" text={scope === "all" ? "No hay novedades del servicio en este momento." : "Nada que te afecte por ahora."} />) : null}
      {!list.length ? null : list.map(({ alert, index }) => (
        <div key={index} className="card" role="group">
          {(() => { const v = alertView(transit, alert); return (<>
          <span className={`pill ${alert.effect === "noService" ? "bad" : alert.effect === "additional" ? "ok" : "warn"}`}>{v.tag}</span>
          <div className="ct">{v.title}</div>
          <div className="cs">{v.body}</div>
          <div className="cs faint" style={{ fontSize: 12, marginTop: 4 }}>{[v.reason, v.when].filter(Boolean).join(" · ")}</div>
          {v.routes.length > 0 && (
            <div className="rbs">
              {v.routes.slice(0, openAlert === index ? 99 : 12).map((r) => <button key={r.id} className="rb sm" style={{ ["--c" as string]: routeBadgeColor(th, r) }} onClick={() => act.openRoute(r.id)}>{r.shortName}</button>)}
              {v.routes.length > 12 && openAlert !== index && <button className="chip" onClick={() => setOpenAlert(index)}>+{v.routes.length - 12}</button>}
            </div>
          )}
          </>); })()}
          {alert.stopIds.length > 0 && <button className="btn" onClick={() => act.focusAlert(index)}>Ver en el mapa</button>}
        </div>
      ))}
    </>
  );
}

export function RouteDetailView({ id, th, act }: { id: string } & Props) {
  useTransitVersion();
  const nowSec = useNow() / 1000;
  const { direction, setRouteDirection, setRoute, routeBusId } = useUi();
  const d = routeDetail(transit, id);
  // los sentidos de la ruta con todos sus códigos: una sola ficha; elegir el otro sentido cambia paradas, buses y mapa aquí mismo
  const hasEnds = transit.serviceEnds.runsToday(id, nowSec * 1000) !== undefined;      // al llegar el horario, el recorrido principal pasa a ser el que sale hoy
  const dirs = useMemo(() => routeDirections(transit, id, nowSec * 1000), [id, transit.network, hasEnds]);   // eslint-disable-line react-hooks/exhaustive-deps
  const family = transit.routeFamily(id);
  const vehicles = family.length > 1 ? family.flatMap((rid) => listVehicles(transit, { routeId: rid })) : d?.vehicles ?? [];
  const nextRef = useRef<HTMLLIElement>(null);
  const bus = routeBusId ? transit.fleet.get(routeBusId) : undefined;
  // si se abrió desde un bus, se muestra el sentido en el que va ese bus
  const busSeq = bus ? transit.sequenceForDisplay(bus) : undefined;      // por su última parada y, si no sirve, por dónde va sobre el recorrido
  const busShape = busSeq?.shape;
  const sel = pickDirection(dirs, { routeId: id, direction });
  const cur = busShape ?? sel?.shape;
  const curDir = cur ? dirs.find((x) => x.shapes.includes(cur)) : undefined;
  const k = busSeq && cur === busSeq.shape ? busSeq.index : -1;      // última parada que informó TransMilenio
  // la parada a la que va ahora (el reporte llega con ~1 min de atraso: las que ya debió pasar salen como pasadas) y sus horas
  const times = bus && cur && k >= 0 ? busStopTimes(transit, bus, cur, k, nowSec * 1000) : null;
  const next = times?.nextIndex ?? -1;
  // sin buses en vivo en este sentido, cada parada dice a qué hora pasa el próximo según el horario (rotulado como programado)
  const liveHere = !bus && cur ? vehicles.some((v) => { const q = transit.sequenceOf(v)?.shape; return q === cur || (!!q && !!curDir?.shapes.includes(q)); }) : true;
  const plan = !bus && cur && !liveHere ? shapeSchedule(transit, cur, nowSec * 1000) : null;
  useEffect(() => {
    const el = nextRef.current, box = el?.closest(".view") as HTMLElement | null;
    if (!el || !box) return;
    // la hoja es más alta que lo que se ve en pantalla: se cuenta solo la parte visible
    const hidden = window.matchMedia("(min-width:700px)").matches ? 0 : parseFloat(getComputedStyle(box.parentElement!).getPropertyValue("--sy")) || 0;
    const visible = box.clientHeight - hidden;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - visible * 0.3;
    box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [next, cur?.direction]);
  if (!d) return <Empty title="Ruta no encontrada" text="Ya no aparece en el servicio." />;
  const route: Route = d.route;
  const color = routeBadgeColor(th, route);
  return (
    <>
      <button className="back" onClick={() => setRoute(null)}><Back /> {bus ? "Atrás" : "Rutas"}</button>
      <div className="dcard">
        <span className="rb big" style={{ ["--c" as string]: color }}>{route.shortName}</span>
        <div style={{ flex: 1, minWidth: 0 }}><h2>{curDir?.toward ? curDir.label : route.longName ? routeTitle(route) : SYSTEM_LABEL[route.system]}</h2>
          {route.longName && <p className="official">Nombre oficial: {routeOfficialName(route)}</p>}
          <p>{routeSub(route)}{bus ? ` · bus ${bus.plate || bus.label || bus.id}` : ` · ${vehicles.length} ${vehicles.length === 1 ? "bus" : "buses"}${dirs.length > 1 ? " en los dos sentidos" : ""}`}</p></div>
        <ShareButton target={{ kind: "ruta", id, direction: cur?.direction }} title={`Ruta ${route.shortName}`} />
        <StarButton kind="route" id={id} />
      </div>
      {!bus && sel && dirs.length > 1 && (
        <div className="seg" role="group" aria-label="Sentido de la ruta">
          {dirs.map((x) => <button key={x.key} aria-pressed={sel.key === x.key} title={x.label} onClick={() => { if (sel.key !== x.key) { haptic(); setRouteDirection(x.routeId, x.direction); } }}>{x.label}</button>)}
        </div>
      )}
      <RouteStatusNote routeId={id} nowMs={nowSec * 1000} />
      {!bus && <RouteSchedule routeId={id} nowMs={nowSec * 1000} />}
      {/* avisos vigentes de la ruta (sus dos sentidos): se quitan solos al vencer */}
      {routeAlertViews(transit, id).map(({ alert, view: v }) => <div key={`${alert.id}-${alert.startsAt ?? 0}`} className="card"><span className="pill warn">{v.tag}{v.untilText ? ` · ${v.untilText}` : ""}</span><div className="ct" style={{ marginTop: 8 }}>{v.title}</div><div className="cs">{v.body}</div>{(v.reason || v.when) && <div className="cs" style={{ fontSize: 12, marginTop: 4, opacity: .7 }}>{[v.reason, v.when].filter(Boolean).join(" · ")}</div>}</div>)}
      {cur && cur.stopIds.length > 0 && (
        <>
          <div className="sec">{bus ? "Por dónde va este bus" : plan ? "Paradas · hora programada" : "Paradas"}</div>
          <ul className="tl" style={{ ["--rc" as string]: color }}>
            {cur.stopIds.map((sid, i) => {
              const s = transit.stopById(sid);
              const isNext = next >= 0 && i === next, passed = next >= 0 && i < next, at = times?.at.get(i);
              const prog = plan?.at.get(sid), progMin = prog != null && plan ? Math.round((prog - plan.secs) / 60) : 0;
              const tag = at != null ? `${isNext ? "Próxima parada · " : "aprox. "}${etaText(at, nowSec)}` : prog != null ? `programado ${clockOfDay(prog)}${progMin > 0 && progMin < 60 ? ` (en ${progMin} min)` : ""}` : null;
              // vista general de la ruta: buses que van hacia esta parada (es la siguiente de cada uno)
              const heading = !bus ? vehicles.filter((v) => { const q = transit.sequenceOf(v); return q?.shape === cur && q.index + 1 === i; }) : [];
              return (
                <li key={sid} ref={isNext ? nextRef : undefined} className={`${isNext ? "next" : ""}${passed ? " passed" : ""}${heading.length ? " here" : ""}`} onClick={() => act.openStop(sid)}>
                  {stopText(s, sid)}{tag && <span className={`bx${isNext ? "" : " soft"}`}>{tag}</span>}
                  {bus && next >= 0 && i >= next && <button className="tlink getoff" onClick={(e) => { e.stopPropagation(); haptic(); useRide.getState().start(bus.id, sid); }}>Bajo aquí</button>}
                  {heading.length > 0 && <span className="bx">{heading.length === 1 ? "1 bus va hacia aquí" : `${heading.length} buses van hacia aquí`}</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <details className="morebuses">
        <summary>Ver los {vehicles.length} {vehicles.length === 1 ? "bus" : "buses"} de esta ruta</summary>
        {vehicles.length ? <div className="list">{vehicles.slice(0, 40).map((v) => <BusRow key={v.id} v={v} th={th} act={act} />)}</div> : liveDown() ? <Empty title={downText().title} text="TransMilenio no está enviando la ubicación de los buses. Eso no significa que la ruta no tenga servicio: revisa su horario arriba." /> : <Empty title="Sin buses ahora" text="Ningún bus de esta ruta está reportando en este momento." />}
      </details>
    </>
  );
}

/** Contenido de los globos del mapa. */
export function BusPopup({ v, th, onFollow, onRoute, following }: { v: Vehicle; th: MapTheme; onFollow(): void; onRoute(): void; following: boolean }) {
  const nowSec = useNow() / 1000;
  useTransitVersion();
  const r = transit.routeOf(v), left = departureText(transit.departureOf(v)), ns = transit.nextStopOf(v, nowMs());
  const color = routeBadgeColor(th, r, v.system);
  const target = useUi((u) => u.targetStopId);
  const mark = transit.serviceOf(v);
  const toTarget = target ? upcomingAtStop(transit, target, nowSec, 40).flatMap((x) => x.buses).find((b) => b.vehicle.id === v.id) : undefined;
  return (
    <div className="pc">
      <div className="ph">
        <span className="rb big" style={{ ["--c" as string]: color }}>{r?.shortName ?? v.routeId}</span>
        <div><h4 title={r ? routeOfficialName(r) : undefined}>{r?.longName ? routeTitle(r) : SYSTEM_LABEL[v.system]}</h4><small>{systemFullLabel(v.system)} · <span className="plate-s">{v.plate || v.label || v.id}</span></small>{(mark?.isLast || mark?.isFirst) && <div style={{ marginTop: 6 }}><LastBadge mark={mark} long /><FirstBadge mark={mark} /></div>}</div>
      </div>
      {/* un cierre o novedad anunciada en su ruta (los desvíos sueltos ya se ven en «Ver ruta») */}
      {routeAlertViews(transit, v.routeId, nowSec).filter((x) => x.alert.title).slice(0, 1).map(({ alert, view }) => <button key={alert.id} className="pill warn" style={{ border: 0, font: "inherit", fontSize: 12, fontWeight: 600, textAlign: "left", whiteSpace: "normal", height: "auto", margin: "8px 0 2px" }} onClick={onRoute}>{view.title}</button>)}
      {target && toTarget && (
        <div className="tgt">Llega {toTarget.official ? "en" : "en aprox."} <b>{etaText(toTarget.etaAt, nowSec)}</b> a <b>{stopText(transit.stopById(target))}</b>
          <small>{toTarget.stopsAway <= 0 ? "está en la plataforma, por salir" : toTarget.stopsAway <= 1 ? "es su próxima parada" : `le faltan ${toTarget.stopsAway - 1} ${toTarget.stopsAway - 1 === 1 ? "parada" : "paradas"} antes`}</small></div>
      )}
      <dl>
        <dt>Próxima parada</dt><dd>{stopText(ns?.stop, "—")}</dd>
        <dt>Llega</dt><dd>{untilText(ns?.arrivalAt, nowSec)}</dd>
        {(mark?.isLast || mark?.isFirst) && <><dt>Salida programada</dt><dd>{clockOfDay(mark.startSeconds)}</dd></>}
        <dt>Último reporte</dt><dd>hace {Math.max(0, Math.round(nowSec - v.reportedAt))} s</dd>
      </dl>
      {/* con cuánto retraso salió: un detalle, no cómo va ahora (ver domain/transit/delay.ts) */}
      {left && <p className="hint">{left}</p>}
      <div className="acts"><button className="btn primary" onClick={onFollow}>{following ? "Dejar de seguir" : "Seguir"}</button><button className="btn" onClick={onRoute}>Ver ruta</button></div>
    </div>
  );
}


export function StationPopup({ index }: { index: number }) {
  const e = (estaciones as [number, number, string, string, string][])[index]!;
  return <div className="pc"><div className="ph"><div><h4>{e[2]}</h4><small>Estación TransMilenio</small></div></div>
    <dl><dt>Troncal</dt><dd>{e[4]}</dd><dt>Ubicación</dt><dd>{e[3]}</dd></dl></div>;
}
