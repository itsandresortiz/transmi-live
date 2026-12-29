import { routeTitle, type Stop, systemFullLabel } from "@transmi/domain";
import { alertView, alertsFor, arrivalNote, boardEta, boardNext, boardPlace, boardRoutes, type BoardPlace, cableInfo, quietNote, quietRoutesAt, soonestByRoute, staleBus, stationDoors, stationPlaces, upcomingAtStop, type UpcomingBus, type UpcomingRoute } from "@transmi/application";
import { stopSignCanvas } from "../map/stopSign";
import { transit } from "../composition-root";
import type { MapTheme } from "../map/theme";
import { routeBadgeColor } from "../map/theme";
import { Back, Bus, Chevron } from "./icons";
import { StarButton, useUpcoming } from "./mine";
import { ShareButton } from "./share";
import { Directions } from "./icons";
import { openPlannerTo } from "./planner";
import { nowMs, nowSec as serverNowSec } from "../clock";
import { FirstBadge, LastBadge, clockOfDay } from "./lastService";
import { downText, liveDown, noBusSay } from "./liveStatus";
import { labelOf, stopKind, stopText } from "./stopname";
import { routesAtStop, siblingStops, frequencyText } from "@transmi/application";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTransitVersion } from "./hooks";
import { etaText, stopsAwayText } from "./format";
import { Rolling } from "./Rolling";
import { useUi } from "./store";
import type { Actions } from "./views";

const Empty = ({ title, text }: { title: string; text: string }) => <div className="empty"><Bus /><b>{title}</b>{text}</div>;

/** Parada, estación o portal. Una estación es un tablero: cada vagón (o plataforma) con sus rutas y en cuánto llega cada una, y el que se toca se
 *  abre ahí mismo (como en la app). Antes las fichas de arriba y la lista de vagones eran dos pantallas y se decía lo mismo dos veces. */
export function StopView({ th, act }: { th: MapTheme; act: Actions }) {
  const { stopId, groupIds, openStop, openGroup, setStopRoute } = useUi();
  const version = useTransitVersion();
  const { rows, nowSec } = useUpcoming(stopId, 3);
  const [entry] = useState(stopId);
  const anchor = stopId ?? groupIds?.[0];
  // el vagón por el que se entró (tocado en el mapa) va de primero; el orden no cambia al abrir otros
  const stops = useMemo(() => {
    const all = groupIds?.length && (!stopId || groupIds.includes(stopId)) ? groupIds.map((id) => transit.stopById(id)).filter((x): x is Stop => !!x) : (() => { const st = transit.stopById(anchor); return st ? siblingStops(transit, st) : []; })();
    return all.filter((x) => x.id === stopId || routesAtStop(transit, x.id).length).sort((a, b) => Number(b.id === entry) - Number(a.id === entry));
  }, [anchor, stopId, groupIds, entry, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const many = stops.length > 1, stop = transit.stopById(anchor), label = labelOf(stop), title = label?.title ?? "Parada", down = liveDown();
  const places = useMemo(() => stationPlaces(transit, stops), [stops]), doors = useMemo(() => stationDoors(transit, stops), [stops]);
  const beat = Math.floor(nowSec / 10);
  const board = useMemo(() => new Map(many ? stops.map((x) => [x.id, soonestByRoute(upcomingAtStop(transit, x.id, serverNowSec(), 1))] as const) : []), [stops, many, beat, version]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [shut, setShut] = useState(false);
  const touched = useRef(false), openEl = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!touched.current) return; touched.current = false; openEl.current?.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); }, [stopId, shut]);
  // estación de TransMiCable (todas sus rutas son del cable)
  const cable = useMemo(() => { const rs = anchor ? routesAtStop(transit, anchor) : []; return rs.length && rs.every((r) => r.system === "cable") ? rs : []; }, [anchor, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const skip = rows.map((r) => `${r.route.id}|${r.direction}`).join(",");
  const arrivals = stopId && (
    <>
      {rows.map((r) => <ArrivalRow key={r.route.id + r.direction} r={r} th={th} nowSec={nowSec} onClick={() => setStopRoute({ routeId: r.route.id, direction: r.direction })} />)}
      {many && !rows.length && <p className="wnote">{noBusSay([stopId]).title}</p>}
      <QuietRows stopId={stopId} skipKeys={skip} th={th} act={act} head={!many} />
    </>
  );
  return (
    <>
      <button className="back" onClick={() => { openStop(null); openGroup(null); }}><Back /> Atrás</button>
      <div className="dcard"><div style={{ flex: 1, minWidth: 0 }}><small className="kick">{stop ? stopKind(stop) : "Parada"}</small><h2>{title}</h2>
        <p>{cable.length ? "Estación de TransMiCable" : many ? (down ? downText().short : places.count) : rows.length ? `${rows.length} ${rows.length === 1 ? "ruta con bus en camino" : "rutas con bus en camino"}` : down ? downText().short : "Sin buses acercándose"}</p></div>
        {stop && <button className="star" aria-label={many ? "Cómo llegar a esta estación" : "Cómo llegar a esta parada"} onClick={() => openPlannerTo({ name: title, position: stop.position })}><Directions /></button>}
        {stopId ? <ShareButton target={{ kind: "parada", id: stopId }} title={title} /> : <ShareButton target={{ kind: "estacion", ids: stops.map((x) => x.id) }} title={title} />}
        {stopId && <StarButton kind="stop" id={stopId} />}</div>
      {/* cierres y novedades de esta parada o estación (no los desvíos de cada ruta, que salen en la ruta) */}
      {alertsFor(transit, new Set(), new Set(stops.map((x) => x.id))).filter(({ alert }) => alert.title).slice(0, 2).map(({ alert }) => { const v = alertView(transit, alert); return (
        <div key={alert.id} className="card"><span className="pill warn">{v.tag}{v.untilText ? ` · ${v.untilText}` : ""}</span><div className="ct" style={{ marginTop: 8 }}>{v.title}</div><div className="cs">{v.body}</div></div>
      ); })}
      {cable.length ? (
        // TransMiCable: sus cabinas no reportan posición, así que se dice lo del horario oficial (nunca «en vivo»)
        <div className="card">
          <span className="rb" style={{ ["--c" as string]: routeBadgeColor(th, cable[0]!) }}>TransMiCable</span>
          <div className="ct">{cableInfo(transit, cable[0]!.id, nowSec * 1000)?.text ?? "Horario no disponible"}</div>
          <div className="cs">{/tunal/i.test(cable[0]!.longName) ? "Recorrido: Portal Tunal · Juan Pablo II · Manitas · Mirador del Paraíso. " : ""}Las cabinas no envían su ubicación: esto sale del horario oficial de TransMilenio.</div>
        </div>
      ) : many ? (
        <>
          <div className="sec">{places.pick}</div>
          <div className="board">
            {stops.map((x) => {
              const open = x.id === stopId && !shut;
              return (
                <div key={x.id} className={`wagon${open ? " open" : ""}`} ref={open ? openEl : undefined}>
                  <WagonRow th={th} stopId={x.id} place={boardPlace(transit, x, doors.get(x.id))} open={open} next={board.get(x.id)} nowSec={nowSec} down={down}
                    onClick={() => { touched.current = true; if (x.id === stopId) setShut((v) => !v); else { setShut(false); act.openStop(x.id); } }} />
                  {open && <div className="wbody">{arrivals}</div>}
                </div>
              );
            })}
          </div>
        </>
      ) : rows.length === 0 ? (stopId ? <NoBuses th={th} stopId={stopId} nowMs={nowSec * 1000} act={act} /> : null) : (
        <>
          <div className="sec">Toca una ruta para ver de dónde viene</div>
          <div className="list">{arrivals}</div>
        </>
      )}
    </>
  );
}

/** Una ruta que viene hacia la parada: destino, en cuánto llega y el que sigue. A cuántas paradas viene se ve al tocarla. */
function ArrivalRow({ r, th, nowSec, onClick }: { r: UpcomingRoute; th: MapTheme; nowSec: number; onClick(): void }) {
  const first = r.buses[0]!, next = r.buses[1], old = staleBus(first, nowSec), note = arrivalNote(r, nowSec);
  const last = [first, next].map((b) => (b?.vehicle ? transit.serviceOf(b.vehicle) : undefined)).find((m) => m?.isLast);
  return (
    <button className="row stoprow" onClick={onClick}>
      <span className="rb" style={{ ["--c" as string]: routeBadgeColor(th, r.route) }}>{r.route.shortName}</span>
      <span className="rm">
        <span className="rt">{r.headsign ? `Hacia ${r.headsign}` : routeTitle(r.route)}</span>
        {(note || last) && <span className="rs">{note}{last && <>{note ? " · " : ""}<LastBadge mark={last} /></>}</span>}
      </span>
      <span className={`etabig${first.etaAt - nowSec <= 60 ? " soon" : ""}${old ? " old" : ""}`} title={old ? `El bus reportó hace ${Math.round(nowSec - first.vehicle.reportedAt)} s: la hora puede variar` : undefined}>{first.stopsAway === 0 ? "Por salir" : <Rolling text={`${old ? "≈ " : ""}${etaText(first.etaAt, nowSec)}`} />}</span>
    </button>
  );
}

/** El mismo letrero azul de los paraderos en el mapa (se dibuja una vez). */
let signUrl = "";
const stopSignUrl = () => (signUrl ||= stopSignCanvas().toDataURL());

/** Un vagón, plataforma o paradero del tablero, en su propia tarjeta. Cerrado: sus rutas y los minutos de cada una (en un paradero de la calle,
 *  solo las que llegan primero). Abierto: solo su nombre; los buses van debajo. */
function WagonRow({ th, stopId, place: { sign, title, note }, open, next, nowSec, down, onClick }: { th: MapTheme; stopId: string; place: BoardPlace; open: boolean; next?: ReadonlyMap<string, UpcomingBus>; nowSec: number; down: boolean; onClick(): void }) {
  const street = sign == null, all = boardRoutes(routesAtStop(transit, stopId)), rs = street ? boardNext(all, down ? undefined : next) : all.slice(0, 12);
  const say = rs.map((r) => { const b = next?.get(r.shortName); return b && !down ? `${r.shortName} ${b.stopsAway === 0 ? "por salir" : `en ${etaText(b.etaAt, nowSec)}`}` : r.shortName; }).join(", ");
  const minis = !open && (
    <span className={street ? "wcols" : "wroutes"}>
      {rs.map((r) => {
        const b = down ? undefined : next?.get(r.shortName);
        return <span key={r.id} className={`wmini${b || down ? "" : " quiet"}`}><i className="rb" style={{ ["--c" as string]: routeBadgeColor(th, r) }}>{r.shortName}</i>{b && <em className={`${b.etaAt - nowSec < 60 ? "soon" : ""}${staleBus(b, nowSec) ? " old" : ""}`}>{staleBus(b, nowSec) ? "≈" : ""}{boardEta(b, nowSec)}</em>}</span>;
      })}
      {!street && all.length > 12 && <small>+{all.length - 12}</small>}
    </span>
  );
  return (
    <button className="whead" aria-expanded={open} aria-label={`${title}${note ? `, ${note}` : ""}. ${street ? "Llegan primero" : "Rutas"} ${say}`} onClick={onClick}>
      {street ? <img className="wstop" src={stopSignUrl()} alt="" /> : <span className={`wsign${sign.length > 3 ? " s4" : sign.length > 2 ? " s3" : ""}`}>{sign}</span>}
      <span className="wmain">
        {(street || open) && <b>{title}</b>}
        {note && <small>{note}</small>}
        {!street && minis}
      </span>
      <span className="wchev"><Chevron /></span>
      {street && minis}
    </button>
  );
}

/** Las demás rutas que paran aquí sin bus en camino, con su hora según el horario si la hay. */
function QuietRows({ stopId, skipKeys, th, act, head }: { stopId: string; skipKeys: string; th: MapTheme; act: Actions; head: boolean }) {
  const version = useTransitVersion(), down = liveDown();
  const items = useMemo(() => quietRoutesAt(transit, stopId, new Set(skipKeys.split(",")), nowMs()), [stopId, skipKeys, version]);
  if (!items.length) return null;
  return (
    <>
      {head && <div className="sec">También paran aquí</div>}
      {items.map((x) => (
        <button key={x.key} className={`row stoprow${x.state === "ended" || x.state === "before" ? " offrow" : ""}`} onClick={() => act.openRoute(x.route.id)}>
          <span className="rb" style={{ ["--c" as string]: routeBadgeColor(th, x.route) }}>{x.route.shortName}</span>
          <span className="rm"><span className="rt">{x.headsign ? `Hacia ${x.headsign}` : routeTitle(x.route)}</span><span className="rs">{quietNote(x, down)}</span></span>
        </button>
      ))}
    </>
  );
}

/** Una ruta de la parada: de dónde viene el próximo bus y los siguientes. */
export function StopRouteView({ th, act }: { th: MapTheme; act: Actions }) {
  const { stopId, stopRoute, setStopRoute } = useUi();
  const { rows: all, nowSec } = useUpcoming(stopId, 6);
  if (!stopId || !stopRoute) return null;
  const stop = transit.stopById(stopId);
  const row = all.find((r) => r.route.id === stopRoute.routeId && r.direction === stopRoute.direction);
  const route = transit.routeById(stopRoute.routeId);
  const color = routeBadgeColor(th, route);
  const shape = transit.network.shapes.get(stopRoute.routeId)?.find((s) => s.direction === stopRoute.direction);
  const j = shape ? shape.stopIds.indexOf(stopId) : -1;
  const hero = row?.buses[0];
  const heroNext = hero ? transit.nextStopOf(hero.vehicle, nowMs())?.stop : undefined;
  // paradas por las que vienen los buses, de la más lejana a la elegida
  const nextIdx = (b: { vehicle: { lastStopId?: string } }) => (shape ? shape.stopIds.indexOf(b.vehicle.lastStopId ?? "") + 1 : -1);   // la parada que sigue a la última
  const ks = row && shape ? row.buses.map(nextIdx).filter((k) => k > 0) : [];
  const kmin = ks.length ? Math.min(...ks) : j;
  const path = shape && j >= 0 ? shape.stopIds.slice(Math.max(0, kmin), j + 1) : [];
  return (
    <>
      <button className="back" onClick={() => setStopRoute(null)}><Back /> {stopText(stop, "Parada")}</button>
      <div className="dcard">
        <span className="rb big" style={{ ["--c" as string]: color }}>{route?.shortName}</span>
        <div><h2>{shape?.headsign ? `Hacia ${shape.headsign}` : route ? routeTitle(route) : ""}</h2><p>{route ? systemFullLabel(route.system) : ""} · llega a {stopText(stop)}</p></div>
      </div>
      {!row || !hero ? <RouteEmpty routeId={stopRoute.routeId} stopId={stopId} /> : (
        <>
          {transit.serviceOf(hero.vehicle)?.isFirst && !transit.serviceOf(hero.vehicle)?.isLast && <div className="lastnote"><FirstBadge mark={transit.serviceOf(hero.vehicle)} /><br />Es el primer viaje programado de hoy en esta ruta.</div>}
          {transit.serviceOf(hero.vehicle)?.isLast && <div className="lastnote"><LastBadge mark={transit.serviceOf(hero.vehicle)} long /><br />Es el último viaje programado de hoy en esta ruta: después de este no hay más buses.</div>}
          <div className="hero" style={{ ["--rc" as string]: color }}>
            <small>Próximo bus</small>
            <b>{hero.stopsAway === 0 ? "Por salir" : <><Rolling text={etaText(hero.etaAt, nowSec)} />{!hero.official && <i>aprox.</i>}</>}{hero.vehicle && nowSec - hero.vehicle.reportedAt > 90 && <i> · dato de hace {Math.round((nowSec - hero.vehicle.reportedAt) / 60)} min</i>}</b>
            <span>
              {hero.stopsAway <= 0 ? `Está en la plataforma, a punto de salir.` : hero.stopsAway <= 1 ? `Ya va hacia esta parada.` : `Ahora va hacia ${stopText(heroNext, "su próxima parada")}, ${stopsAwayText(hero.stopsAway)} de aquí.`}
            </span>
            {frequencyText(row.buses.map((b) => b.etaAt), nowSec) && <span className="rs">{frequencyText(row.buses.map((b) => b.etaAt), nowSec)}</span>}
            <div className="acts">
              <button className="btn primary" onClick={() => act.followBus(hero.vehicle.id)}>Seguir este bus</button>
              <button className="btn" onClick={() => act.focusBus(hero.vehicle.id, true)}>Ver en el mapa</button>
            </div>
          </div>
          {row.buses.length > 1 && (
            <>
              <div className="sec">Los siguientes</div>
              <div className="list">
                {row.buses.slice(1).map((b, i) => (
                  <button key={b.vehicle.id} className="row" onClick={() => act.focusBus(b.vehicle.id, true)}>
                    <span className="rm"><span className="rt">{etaText(b.etaAt, nowSec)}{!b.official && <i className="apx"> aprox.</i>}{transit.serviceOf(b.vehicle)?.isLast && <> <LastBadge mark={transit.serviceOf(b.vehicle)} /></>}</span><span className="rs">Bus {i + 2} · {stopsAwayText(b.stopsAway)}</span></span>
                    <span className="chev"><Chevron /></span>
                  </button>
                ))}
              </div>
            </>
          )}
          {path.length > 1 && (
            <>
              <div className="sec">Recorrido hasta tu parada</div>
              <ul className="tl" style={{ ["--rc" as string]: color }}>
                {path.map((sid, i) => {
                  const at = row.buses.filter((b) => shape?.stopIds[nextIdx(b)] === sid);
                  const last = i === path.length - 1;
                  return (
                    <li key={sid} className={`${at.length ? "here" : ""}${last ? " goal" : ""}`} onClick={() => act.focusStop(sid)}>
                      {stopText(transit.stopById(sid), sid)}
                      {last && <span className="bx">tu parada</span>}
                      {at.map((b) => <span key={b.vehicle.id} className="bx bus">bus va hacia aquí</span>)}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </>
      )}
    </>
  );
}

/** Horas de paso según el horario programado (no son buses en vivo). */
function ScheduledAtStop({ stopId, th, act, nowMs }: { stopId: string | null; th: MapTheme; act: Actions; nowMs: number }) {
  useTransitVersion();
  if (!stopId || !transit.departures.size) return null;
  const { type, secs } = transit.serviceEnds.dayAt(nowMs);
  const rows = transit.departures.nextAt(stopId, type, secs, 3).slice(0, 8);
  if (!rows.length) return null;
  return (
    <div className="sched-stop">
      <div className="sec">Próximos según el horario</div>
      <p className="hint" style={{ margin: "0 2px 8px" }}>Son horas programadas, no buses en vivo: la hora real puede variar.</p>
      {rows.map(({ routeId, direction, times }) => {
        const r = transit.routeById(routeId);
        const end = transit.departures.terminusOf(routeId, direction), head = end ? stopText(transit.stopById(end), end) : undefined;
        return (
          <button key={routeId + direction} className="row" onClick={() => act.openRoute(routeId)}>
            <span className="rb sm" style={{ ["--c" as string]: routeBadgeColor(th, r) }}>{r?.shortName ?? routeId}</span>
            <span className="rm"><span className="rt">{head ? `Hacia ${head}` : r ? routeTitle(r) : routeId}</span><span className="rs">{times.map((t) => clockOfDay(t)).join(" · ")}</span></span>
          </button>
        );
      })}
    </div>
  );
}

/** Parada sin buses acercándose: se explica y, aun así, se muestran las rutas que normalmente pasan por aquí (las que ya terminaron, atenuadas). */
function NoBuses({ th, stopId, nowMs, act }: { th: MapTheme; stopId: string | null; nowMs: number; act: Actions }) {
  const all = stopId ? routesAtStop(transit, stopId) : [];
  const byName = new Map<string, (typeof all)[number]>();
  for (const r of all) if (!byName.has(r.shortName)) byName.set(r.shortName, r);
  const state = (r: (typeof all)[number]) => transit.routeStatus(r.id, nowMs)?.state;
  const routes = [...byName.values()].sort((a, b) => Number(state(a) === "ended") - Number(state(b) === "ended") || a.shortName.localeCompare(b.shortName, "es", { numeric: true }));
  const off = routes.filter((r) => state(r) === "ended" || state(r) === "before").length;
  const say = noBusSay(stopId ? [stopId] : []);
  const shown = routes.slice(0, 24);
  return (
    <>
    <div className="empty">
      <Bus />
      <b>{say.title}</b>
      {say.detail}
    </div>
    <ScheduledAtStop stopId={stopId} th={th} act={act} nowMs={nowMs} />
    <div className="empty" style={{ paddingTop: 8 }}>
      {routes.length > 0 && (
        <div className="endedrow" aria-label="Rutas que pasan por esta parada">
          <small>Rutas que pasan por aquí</small>
          <div>
            {shown.map((r) => {
              const st = state(r);
              return <button key={r.id} className={`rb${st === "ended" || st === "before" ? " off" : " idle"}`} style={{ ["--c" as string]: routeBadgeColor(th, r) }} onClick={() => act.openRoute(r.id)}
                title={st === "ended" ? "Ya terminó por hoy" : st === "before" ? "Aún no empieza hoy" : "Ahora no tiene buses cerca de esta parada"}>{r.shortName}</button>;
            })}
            {routes.length > shown.length && <span className="more">+{routes.length - shown.length}</span>}
          </div>
          {off > 0 && <small style={{ marginTop: 8 }}>Más tenues: ya terminaron o aún no empiezan hoy. En gris suave: sin buses cerca ahora.</small>}
        </div>
      )}
    </div>
    </>
  );
}

function RouteEmpty({ routeId, stopId }: { routeId: string; stopId: string }) {
  const say = noBusSay([stopId], [routeId]);
  return <Empty title={say.title} text={say.detail} />;
}
