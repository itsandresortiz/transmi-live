import { routeTitle, SYSTEM_LABEL, systemFullLabel } from "@transmi/domain";
import { cableInfo } from "@transmi/application";
import { transit } from "../composition-root";
import type { MapTheme } from "../map/theme";
import { routeBadgeColor } from "../map/theme";
import { Back, Bus, Chevron } from "./icons";
import { StarButton, useUpcoming } from "./mine";
import { ShareButton } from "./share";
import { Directions } from "./icons";
import { openPlannerTo } from "./planner";
import { nowMs } from "../clock";
import { FirstBadge, LastBadge, clockOfDay } from "./lastService";
import { LIVE_DOWN_TEXT, LIVE_DOWN_TITLE, downText, liveDown } from "./liveStatus";
import { labelOf, stopCode, stopKind, stopTag, stopText } from "./stopname";
import { routesAtStop, siblingStops, frequencyText } from "@transmi/application";
import { useMemo } from "react";
import { useTransitVersion } from "./hooks";
import { etaText, stopsAwayText } from "./format";
import { Rolling } from "./Rolling";
import { useUi } from "./store";
import type { Actions } from "./views";

const Empty = ({ title, text }: { title: string; text: string }) => <div className="empty"><Bus /><b>{title}</b>{text}</div>;

/** Parada abierta: las rutas que vienen hacia ella y en cuánto llega el próximo bus de cada una. */
export function StopView({ th, act }: { th: MapTheme; act: Actions }) {
  const { stopId, openStop, setStopRoute } = useUi();
  const stop = transit.stopById(stopId ?? undefined);
  const { rows, nowSec } = useUpcoming(stopId, 3);
  const label = labelOf(stop), tag = stopTag(stop);
  // estación de TransMiCable (todas sus rutas son del cable)
  const cable = useMemo(() => { const rs = stopId ? routesAtStop(transit, stopId) : []; return rs.length && rs.every((r) => r.system === "cable") ? rs : []; }, [stopId, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const siblings = useMemo(() => (stop ? siblingStops(transit, stop).map((x) => ({ x, names: [...new Set(routesAtStop(transit, x.id).map((r) => r.shortName))].slice(0, 2).join(" ") })) : []), [stop, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <button className="back" onClick={() => openStop(null)}><Back /> Atrás</button>
      <div className="dcard"><div style={{ flex: 1, minWidth: 0 }}><small className="kick">{stopKind(stop)}</small><h2>{label?.title ?? "Parada"}</h2>
        <p>{tag && <b className="vtag">{tag}</b>}{tag ? " · " : ""}{cable.length ? "Estación de TransMiCable" : rows.length ? `${rows.length} ${rows.length === 1 ? "ruta viene" : "rutas vienen"} hacia aquí · en vivo` : liveDown() ? "Sin datos en vivo por ahora" : "Sin buses acercándose"}</p></div>{stop && <button className="star" aria-label="Cómo llegar a esta parada" onClick={() => openPlannerTo({ name: label?.title ?? "Parada", position: stop.position })}><Directions /></button>}{stopId && <ShareButton target={{ kind: "parada", id: stopId }} title={label?.title ?? "Parada"} />}{stopId && <StarButton kind="stop" id={stopId} />}</div>
      {siblings.length > 1 && (
        <div className="chips" role="group" aria-label="Otros vagones de esta estación">
          {siblings.map(({ x, names }) => {
            const t = stopTag(x) || stopCode(x) || "Parada";
            const dup = siblings.filter((y) => (stopTag(y.x) || stopCode(y.x)) === t).length > 1;      // varias paradas del mismo vagón (una por sentido): se distinguen por sus rutas
            return <button key={x.id} className="chip" aria-pressed={x.id === stopId} onClick={() => act.openStop(x.id)}>{dup && names ? `${t} · ${names}` : t}</button>;
          })}
        </div>
      )}
      {cable.length ? (
        // TransMiCable: sus cabinas no reportan posición, así que se dice lo del horario oficial (nunca «en vivo»)
        <div className="card">
          <span className="rb" style={{ ["--c" as string]: routeBadgeColor(th, cable[0]!) }}>TransMiCable</span>
          <div className="ct">{cableInfo(transit, cable[0]!.id, nowSec * 1000)?.text ?? "Horario no disponible"}</div>
          <div className="cs">Recorrido: Portal Tunal · Juan Pablo II · Manitas · Mirador del Paraíso. Las cabinas no envían su ubicación: esto sale del horario oficial de TransMilenio.</div>
        </div>
      ) : rows.length === 0 ? <NoBuses th={th} stopId={stopId} nowMs={nowSec * 1000} act={act} /> : (
        <>
          <div className="sec">Toca una ruta para ver de dónde viene</div>
          <div className="list">
            {rows.map((r) => {
              const first = r.buses[0]!, next = r.buses[1];
              return (
                <button key={r.route.id + r.direction} className="row stoprow" onClick={() => setStopRoute({ routeId: r.route.id, direction: r.direction })}>
                  <span className="rb" style={{ ["--c" as string]: routeBadgeColor(th, r.route) }}>{r.route.shortName}</span>
                  <span className="rm">
                    <span className="rt">{r.headsign ? `Hacia ${r.headsign}` : routeTitle(r.route)}</span>
                    <span className="rs">{first.official || first.stopsAway === 0 ? "" : "aprox. "}{stopsAwayText(first.stopsAway)}{next ? ` · luego ${etaText(next.etaAt, nowSec)}` : ""}{(first.vehicle && transit.serviceOf(first.vehicle)?.isLast) || (next && transit.serviceOf(next.vehicle)?.isLast) ? " · " : ""}{first.vehicle && transit.serviceOf(first.vehicle)?.isLast ? <LastBadge mark={transit.serviceOf(first.vehicle)} /> : next && transit.serviceOf(next.vehicle)?.isLast ? <><LastBadge mark={transit.serviceOf(next.vehicle)} /></> : null}</span>
                  </span>
                  <span className={`etabig${first.etaAt - nowSec <= 60 ? " soon" : ""}${first.vehicle && nowSec - first.vehicle.reportedAt > 90 ? " old" : ""}`} title={first.vehicle && nowSec - first.vehicle.reportedAt > 90 ? `El bus reportó hace ${Math.round(nowSec - first.vehicle.reportedAt)} s: la hora puede variar` : undefined}>{first.stopsAway === 0 ? "Por salir" : <Rolling text={`${first.vehicle && nowSec - first.vehicle.reportedAt > 90 ? "≈ " : ""}${etaText(first.etaAt, nowSec)}`} />}</span>
                  <span className="chev"><Chevron /></span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}

/** Una estación o portal con todos sus vagones o plataformas, cada uno con las rutas que se detienen ahí. */
export function StationView({ th, act }: { th: MapTheme; act: Actions }) {
  const { groupIds, openGroup } = useUi();
  useTransitVersion();
  const stops = (groupIds ?? []).map((id) => transit.stopById(id)).filter((s): s is NonNullable<typeof s> => !!s);
  const rows = useMemo(() => stops.map((s) => {
    const rs = routesAtStop(transit, s.id);
    const seen = new Set<string>();
    const names = rs.filter((r) => !seen.has(r.shortName) && !!seen.add(r.shortName)).sort((a, b) => a.shortName.localeCompare(b.shortName, "es", { numeric: true }));
    // hacia dónde van las rutas que paran en este vagón (destino de la primera)
    const shape = rs.length ? (transit.network.shapes.get(rs[0]!.id) ?? []).find((sh) => sh.stopIds.includes(s.id)) : undefined;
    return { s, names, towards: shape?.headsign || rs[0] ? routeTitle(rs[0]) : "" };
  }), [groupIds, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const title = stops[0] ? labelOf(stops[0])?.title : "Estación";
  const wagons = stops.some((s) => labelOf(s)?.wagon);
  return (
    <>
      <button className="back" onClick={() => openGroup(null)}><Back /> Atrás</button>
      <div className="dcard"><div><small className="kick">{stops[0] ? stopKind(stops[0]) : "Estación"}</small><h2>{title}</h2><p>{wagons ? `${stops.length} paradas en ${new Set(stops.map((s) => labelOf(s)?.wagon)).size} vagones` : `${stops.length} paradas`} · toca una para ver sus buses</p></div>{stops[0] && <button className="star" aria-label="Cómo llegar a esta estación" onClick={() => openPlannerTo({ name: title ?? "Estación", position: stops[0]!.position })}><Directions /></button>}<ShareButton target={{ kind: "estacion", ids: stops.map((s) => s.id) }} title={title ?? "Estación"} /></div>
      <div className="list">
        {rows.map(({ s, names, towards }) => {
          const tag = stopTag(s);
          return (
            <button key={s.id} className="row stoprow" onClick={() => act.openStop(s.id)}>
              <span className="rb" style={{ ["--c" as string]: th.troncal }}>{labelOf(s)?.wagon ? `V${labelOf(s)!.wagon}` : labelOf(s)?.platform ?? "·"}</span>
              <span className="rm">
                <span className="rt">{tag || s.name}{towards && <i className="apx"> · hacia {towards}</i>}</span>
                <span className="rs rbadges">
                  {names.slice(0, 10).map((r) => <span key={r.id} className="rb xs" style={{ ["--c" as string]: routeBadgeColor(th, r) }}>{r.shortName}</span>)}
                  {names.length > 10 && <span className="more-n">+{names.length - 10}</span>}
                </span>
              </span>
              <span className="chev"><Chevron /></span>
            </button>
          );
        })}
      </div>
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
      {!row || !hero ? <RouteEmpty routeId={stopRoute.routeId} nowMs={nowSec * 1000} /> : (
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
  const every = routes.length > 0 && off >= routes.length && routes.every((r) => state(r) === "ended");
  const shown = routes.slice(0, 24);
  return (
    <>
    <div className="empty">
      <Bus />
      <b>{every ? "Ya no hay más buses hoy" : liveDown() ? downText().title : "Ningún bus viene ahora"}</b>
      {every ? `${liveDown() ? "Según el horario, el" : "El"} servicio de las rutas de esta parada ya terminó por hoy.` : liveDown() ? LIVE_DOWN_TEXT : "Cuando un bus se acerque a esta parada aparecerá aquí."}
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

function RouteEmpty({ routeId, nowMs }: { routeId: string; nowMs: number }) {
  const st = transit.routeStatus(routeId, nowMs);
  if (st?.state === "ended") return <Empty title="Ya no hay más buses hoy" text={(liveDown() ? `Según el horario, el último salió a las ${clockOfDay(st.lastStart)}.` : `El último salió a las ${clockOfDay(st.lastStart)} y ya no queda ninguno en la calle.`) + (st.nextFirstStart != null ? ` El próximo sale a las ${clockOfDay(st.nextFirstStart)}.` : "")} />;
  if (st?.state === "before") return <Empty title="Aún no empieza el servicio" text={`El primer bus sale a las ${clockOfDay(st.firstStart)}.`} />;
  if (liveDown()) return <Empty title={downText().title} text="TransMilenio no está enviando la ubicación de los buses, así que no podemos decir cuándo llega el próximo. Eso no significa que no haya servicio." />;
  return <Empty title="Ningún bus viene ahora" text="Esta ruta no tiene buses acercándose a la parada en este momento." />;
}
