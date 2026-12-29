import { SharedRides } from "./shared-rides";
import { SignalWaits } from "./signal-eta";
import { EtaHold } from "./eta-hold";
import { type OwnerMessage,
  Fleet, type DepartureDelay, type Route, type ServiceAlert, type Stop, type SystemType, type TripUpdate, type Vehicle, type RouteShape,
  type VehicleReport, type StopLabel, TransitNetwork, departureDelay, inferSystemFromReport, isAlertActive, parseStopName, MAX_REPORT_AGE_S,
} from "@transmi/domain";
import { AT_ORIGIN_M, arrivalAtIndex, displayNextIndex, hav, shapeStops, shownArrival } from "./eta";
import { type RouteDayStatus, ServiceEnds, type ServiceMark } from "./service-ends";
import { Departures } from "./departures";
import { TravelTimes } from "./travel-times";
import { HopProfile } from "./hop-profile";
import { alertRouteCode, alertRouteName } from "./alert-route";
import type { FeedSource } from "./ports";

interface SeqMemo { routeId: string; stopId: string; tripId: string | undefined; hit: { shape: RouteShape; index: number } | null }

/** Estado vivo de todo lo que sabe la aplicación: flota, red, retrasos y avisos. */
/** Antigüedad máxima (s) del dato de retraso de un viaje frente al reporte de posición de su bus para mostrar con cuánto salió. */
const DELAY_MAX_AGE_S = 600;

export class TransitState {
  readonly fleet = new Fleet();
  network = new TransitNetwork();
  tripUpdates = new Map<string, TripUpdate>();
  alerts: ServiceAlert[] = [];
  /** Los últimos avisos recibidos de TransMilenio (sin los de la red), para volver a armar la lista si cambia la red. */
  private feedAlerts: readonly ServiceAlert[] = [];
  /** Mensajes del dueño de la app que afectan a rutas o paradas concretas: salen en sus fichas mientras estén vigentes. */
  private ownMessages: readonly OwnerMessage[] = [];
  alertsByRoute = new Map<string, number[]>();
  alertsByStop = new Map<string, number[]>();
  /** Hora del último lote de posiciones (segundos desde 1970). */
  lastBatchAt: number | null = null;
  /** Última vez (ms) que la fuente respondió bien, haya traído datos nuevos o no. */
  lastPollOkAt: number | null = null;
  /** Última vez (ms) que la consulta falló (sin red o sin respuesta) y cuántas van seguidas. */
  lastPollFailAt: number | null = null;
  pollFailures = 0;
  source: FeedSource | null = null;
  version = 0;
  /** Lo que se ha aprendido de cuánto tarda cada ruta por parada. */
  readonly travelTimes = new TravelTimes();
  /** Tiempos reales por tramo y hora (rama `hop-stats`); vacío hasta que la app los descarga. */
  readonly hopProfile = new HopProfile();
  /** Semáforos medidos que los buses confirman: su espera se suma a las llegadas (ver `signal-eta.ts`). */
  readonly signalWaits = new SignalWaits();
  /** Lo que se mostró de cada llegada: la cuenta regresiva se detiene en vez de subir de golpe (ver `eta-hold.ts`). */
  readonly etaHold = new EtaHold();
  /** Posiciones que comparte la gente que va en un bus (opcional y anónimo; ver `shared-rides.ts`). Vacío si el servidor está apagado. */
  readonly sharedRides = new SharedRides();
  // festivos: los tiempos aprendidos se eligen por el tipo de día de servicio, no solo por el día de la semana
  private readonly hopDayWired = (this.hopProfile.dayOf = (t: number) => this.serviceEnds.dayAt(t).type);
  /** Primer y último viaje de cada ruta, para marcar «último servicio». */
  readonly serviceEnds = new ServiceEnds();
  readonly departures = new Departures();
  private provisional = new Map<string, Route>();
  private trunk: Set<string> | null = null;
  private served: Set<string> | null = null;
  private labels = new Map<string, StopLabel>();
  /** Ruta → parada → ruta del viaje → dónde queda en el recorrido (mapas anidados: una clave de texto armada en cada llamada costaba más que la búsqueda). */
  private seq = new Map<string, Map<string, Map<string, { shape: RouteShape; index: number } | null>>>();
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  private touch(): void { this.version++; for (const l of this.listeners) l(); }

  /** Rutas conocidas: las del GTFS o, mientras no cargan, las deducidas de los buses. */
  routes(): Route[] { return this.network.routes.size ? [...this.network.routes.values()] : [...this.provisional.values()]; }
  routeById(id: string): Route | undefined { return this.network.routes.get(id) ?? this.provisional.get(id); }

  private families: Map<string, string[]> | null = null;
  /** Las rutas que para la gente son «la misma»: mismo nombre y mismo sistema. TransMilenio publica cada sentido como una ruta aparte
   *  (el 7 hacia Polo y el 7 hacia Portal Suba tienen códigos distintos; pasa con 261 de 668 nombres). Al elegir «el 7» hay que mostrar
   *  los buses de los dos sentidos: antes salían solo los de uno y parecía que faltaban buses en el mapa. Incluye siempre la propia ruta. */
  routeFamily(routeId: string): readonly string[] {
    const r = this.routeById(routeId);
    if (!r) return [routeId];
    if (!this.families) {
      this.families = new Map();
      for (const x of this.network.routes.values()) { const k = `${x.system}|${x.shortName}`; (this.families.get(k) ?? this.families.set(k, []).get(k)!).push(x.id); }
    }
    return this.families.get(`${r.system}|${r.shortName}`) ?? [routeId];
  }
  routeOf(v: Vehicle): Route | undefined { return this.routeById(v.routeId); }
  stopById(id: string | undefined): Stop | undefined { return id ? this.network.stops.get(id) : undefined; }

  setDepartures(data: Parameters<Departures["load"]>[0]): void { this.departures.load(data); this.touch(); }
  setServiceEnds(data: Parameters<ServiceEnds["load"]>[0]): void { this.serviceEnds.load(data); this.touch(); }
  /** ¿Este bus hace el último (o el primer) viaje programado de su ruta? */
  serviceOf(v: Vehicle): ServiceMark | undefined { return this.serviceEnds.markOf(v.tripId); }

  /** Estado de la ruta hoy (antes del primer servicio, en servicio o terminada). Sin datos en vivo no se afirma nada. */
  routeStatus(routeId: string, nowMs: number): RouteDayStatus | undefined {
    if (this.fleet.size < 50) return undefined;
    return this.serviceEnds.routeStatus(routeId, nowMs, this.busesOnRoute(routeId));
  }
  /** Cuántos buses hay de cada ruta, contados una vez por cambio de la flota: «Cómo llegar» pregunta por ~700 rutas y recorrer los ~5.000 buses
   *  en cada pregunta costaba ~90 ms por búsqueda. */
  private routeCounts: { version: number; counts: Map<string, number> } | null = null;
  busesOnRoute(routeId: string): number {
    if (this.routeCounts?.version !== this.fleet.version) {
      const counts = new Map<string, number>();
      for (const v of this.fleet.values()) counts.set(v.routeId, (counts.get(v.routeId) ?? 0) + 1);
      this.routeCounts = { version: this.fleet.version, counts };
    }
    return this.routeCounts.counts.get(routeId) ?? 0;
  }

  /** Con cuánto retraso SALIÓ el bus según TransMilenio, o «sin dato». No dice cómo va ahora ni cuándo llega (ver domain/transit/delay.ts):
   *  no usarlo para ordenar, colorear, promediar ni calcular llegadas. Sin dato si:
   *  - es de hace más de 10 minutos frente al reporte de posición (en nov. 2026 el archivo traía datos de hace horas), o
   *  - el bus sigue en su primera parada: aún no ha salido. */
  departureOf(v: Vehicle): DepartureDelay {
    const tu = v.tripId ? this.tripUpdates.get(v.tripId) : undefined;
    if (tu?.delaySeconds == null || tu.reportedAt == null || v.reportedAt - tu.reportedAt > DELAY_MAX_AGE_S || !this.hasDeparted(v)) return departureDelay(null);
    return departureDelay(tu.delaySeconds);
  }
  /** ¿Ya dejó la primera parada de su recorrido? Si no se puede ubicar en él, no se da por hecho. */
  private hasDeparted(v: Vehicle): boolean {
    const seq = this.sequenceForDisplay(v);
    if (!seq) return false;
    if (seq.index > 0) return true;
    const first = this.stopById(seq.shape.stopIds[0]);
    return !!first && hav(v.position, first.position) > AT_ORIGIN_M;
  }
  /** La parada tiene al menos una ruta que se detiene en ella (hay paradas del archivo sin servicio). */
  isServed(id: string): boolean {
    if (!this.served) { this.served = new Set(); for (const shapes of this.network.shapes.values()) for (const sh of shapes) for (const sid of sh.stopIds) this.served.add(sid); }
    return this.served.has(id);
  }
  /** Paradas por las que pasan rutas troncales o duales (donde el nombre trae vagón o plataforma). */
  isTrunkStop(id: string): boolean {
    if (!this.trunk) {
      this.trunk = new Set();
      for (const [rid, shapes] of this.network.shapes) {
        const sys = this.network.routes.get(rid)?.system;
        if (sys === "troncal" || sys === "dual") for (const sh of shapes) for (const sid of sh.stopIds) this.trunk.add(sid);
      }
    }
    return this.trunk.has(id);
  }
  /** Nombre limpio de la parada y su vagón (estaciones) o plataforma (portales). */
  labelOf(stop: Stop): StopLabel {
    let l = this.labels.get(stop.id);
    if (!l) { l = parseStopName(stop.name, this.isTrunkStop(stop.id)); this.labels.set(stop.id, l); }
    return l;
  }

  /** La «última parada» que informa TransMilenio suele estar mal (hoy, ~9 de cada 10 buses van a más de 1 km de ella, a veces a más de 10 km: es la de otro tramo del día).
   *  Si no concuerda con dónde está el bus sobre el recorrido, se reemplaza por la última parada que de verdad pasó, calculada con su posición; así todo lo que se apoya en ella
   *  (próxima parada, llegadas, tiempos aprendidos) parte de un dato verdadero. */
  private fixedStops = new Map<string, { reportedAt: number; stopId?: string; clear?: boolean }>();
  private reconcileLastStops(): void {
    if (!this.network.shapes.size) return;
    for (const v of this.fleet.values()) {
      if (!v.lastStopId) continue;      // sin parada informada no se inventa una: solo se corrige la que viene mal
      const memo = this.fixedStops.get(v.id);
      if (memo && memo.reportedAt === v.reportedAt) { if (memo.stopId) v.lastStopId = memo.stopId; else if (memo.clear) v.lastStopId = undefined; continue; }      // mismo reporte: ya se revisó
      let fix: string | undefined;
      const reported = this.sequenceByStop(v);
      const info = reported ? shapeStops(this, reported.shape) : null;
      const hit = info ? info.path.project(v.world, 0, 0, 300) : null;
      // concuerda si el bus va por el tramo que sigue a esa parada. Si el recorrido existe pero el bus anda a más de 300 m de él (va a un patio, cambió de ruta), la parada informada no es creíble.
      const agrees = reported && info ? !!hit && hit.s >= info.s[reported.index]! - 150 && hit.s <= (info.s[reported.index + 1] ?? Infinity) + 150 : !!reported;     // sin recorrido con qué comprobarlo, se deja la informada
      if (!agrees) { const pos = this.sequenceByPosition(v); if (pos) fix = pos.shape.stopIds[pos.index]; }
      // si no concuerda y tampoco se pudo ubicar por su posición, el dato está mal y no hay con qué reemplazarlo: se quita (mejor «sin próxima parada» que anunciar una a kilómetros)
      const clear = !agrees && !fix;
      if (fix) v.lastStopId = fix; else if (clear) v.lastStopId = undefined;
      if (memo) { memo.reportedAt = v.reportedAt; memo.stopId = fix; memo.clear = clear; } else this.fixedStops.set(v.id, { reportedAt: v.reportedAt, stopId: fix, clear });
    }
    if (this.fixedStops.size > this.fleet.size * 2) for (const id of this.fixedStops.keys()) if (!this.fleet.get(id)) this.fixedStops.delete(id);
  }

  /** Dónde va el bus dentro del recorrido de su ruta: su última parada, la lista de paradas y su posición en ella. */
  sequenceOf(v: Vehicle): { shape: RouteShape; index: number } | undefined {
    return this.sequenceByStop(v);
  }
  /** Dónde va el bus para mostrárselo al usuario: por su última parada y, si esa no sirve, por su posición sobre el recorrido. */
  sequenceForDisplay(v: Vehicle): { shape: RouteShape; index: number } | undefined { return this.sequenceOf(v) ?? this.sequenceByPosition(v); }
  /** Si la última parada informada no sirve (no está en el trazado de su ruta), se ubica al bus por dónde va: el recorrido más cercano a él y la última parada que ya pasó. */
  private sequenceByPosition(v: Vehicle): { shape: RouteShape; index: number } | undefined {
    const tripRoute = v.tripId?.split(".").pop();
    const ux = v.bearing != null ? Math.sin((v.bearing * Math.PI) / 180) : 0, uy = v.bearing != null ? -Math.cos((v.bearing * Math.PI) / 180) : 0;
    let best: { shape: RouteShape; index: number; dist: number } | undefined;
    for (const rid of tripRoute && tripRoute !== v.routeId ? [v.routeId, tripRoute] : [v.routeId]) {
      for (const shape of this.network.shapes.get(rid) ?? []) {
        const info = shapeStops(this, shape);
        const hit = info?.path.projectAlong(v.world, ux, uy, 40);      // la pasada que va en el sentido del bus (ida y vuelta por la misma calle)
        if (!info || !hit || (v.bearing != null && !hit.forward)) continue;      // sin rumbo conocido se acepta el sentido que sea; con rumbo, solo el que coincide
        let index = -1;
        for (let i = 0; i < info.s.length; i++) if (info.s[i]! <= hit.s + 10) index = i; else break;
        if (index < 0 || index >= shape.stopIds.length - 1) continue;
        if (!best || hit.dist < best.dist) best = { shape, index, dist: hit.dist };
      }
      if (best) break;
    }
    return best ? { shape: best.shape, index: best.index } : undefined;
  }
  /** Lo último que resolvió `sequenceByStop` para cada bus: se llama miles de veces por lote (corregir paradas, llegadas, «Cómo llegar») y armar
   *  la clave de texto en cada llamada pesaba más que la búsqueda misma. Vale mientras no cambien su ruta, viaje ni última parada, ni la red.
   *  Guarda dos: la parada que informa TransMilenio y la corregida (`reconcileLastStops`), que se alternan en cada lote. */
  private seqByBus = new WeakMap<Vehicle, SeqMemo[]>();
  private sequenceByStop(v: Vehicle): { shape: RouteShape; index: number } | undefined {
    const stopId = v.lastStopId;
    if (!stopId) return undefined;
    let memo = this.seqByBus.get(v);
    if (!memo) this.seqByBus.set(v, (memo = []));
    for (const m of memo) if (m.stopId === stopId && m.routeId === v.routeId && m.tripId === v.tripId) return m.hit ?? undefined;
    const hit = this.sequenceByStopKey(v, stopId);
    if (memo.length >= 2) memo.shift();
    memo.push({ routeId: v.routeId, stopId, tripId: v.tripId, hit: hit ?? null });
    return hit;
  }
  private sequenceByStopKey(v: Vehicle, stopId: string): { shape: RouteShape; index: number } | undefined {
    const tripId = v.tripId, tripKey = tripId ? tripId.slice(tripId.lastIndexOf(".") + 1) : "";      // = último tramo del código del viaje
    const byRoute = this.seq.get(v.routeId) ?? this.seq.set(v.routeId, new Map()).get(v.routeId)!;
    const byStop = byRoute.get(stopId) ?? byRoute.set(stopId, new Map()).get(stopId)!;
    let hit = byStop.get(tripKey);
    if (hit === undefined) {
      hit = null;
      // la ruta que informa TransMilenio a veces no es la del viaje: si la parada no está en su trazado, se prueba con la ruta que nombra el viaje (último tramo de su código)
      const tripRoute = tripId != null ? tripKey : undefined;
      for (const rid of tripRoute && tripRoute !== v.routeId ? [v.routeId, tripRoute] : [v.routeId]) {
        for (const shape of this.network.shapes.get(rid) ?? []) {
          const index = shape.stopIds.indexOf(stopId);
          if (index >= 0) { hit = { shape, index }; break; }
        }
        if (hit) break;
      }
      byStop.set(tripKey, hit);
    }
    return hit ?? undefined;
  }
  /** La parada que sigue (la última que informa TransMilenio ya la pasó) y la hora estimada de llegada, en segundos desde 1970. */
  nextStopOf(v: Vehicle, nowMs = Date.now(), byPosition = true): { stopId: string; stop?: Stop; arrivalAt?: number } | undefined {
    const seq = byPosition ? this.sequenceForDisplay(v) : this.sequenceOf(v);   // por posición solo para mostrar; el movimiento de los buses pide solo la parada informada
    if (!seq) return undefined;
    // para mostrar se salta la parada que el bus ya debió pasar; el motor de movimiento pide la que sigue a la informada, sin saltos
    const j = byPosition ? displayNextIndex(this, v, seq.shape, seq.index, nowMs) : seq.index + 1;
    const stopId = seq.shape.stopIds[j];
    if (!stopId) return undefined;
    // para mostrar, la cuenta no sube de golpe (se detiene; ver eta-hold.ts); el motor de movimiento quiere la hora tal cual
    return { stopId, stop: this.stopById(stopId), arrivalAt: byPosition ? shownArrival(this, v, seq.shape, seq.index, j, nowMs) : arrivalAtIndex(this, v, seq.shape, seq.index, j, nowMs) };
  }

  /** Saca de la flota los buses que llevan mucho sin reportar. Hay que llamarlo aunque no lleguen datos nuevos. */
  dropStale(nowMs: number): void {
    if (this.fleet.dropReportedBefore(nowMs / 1000 - MAX_REPORT_AGE_S)) { this.resolveSystems(); this.touch(); }
  }

  applyPositions(reports: readonly VehicleReport[], nowMs: number): void {
    // un bus que espera en una plataforma corregida de sitio llega con el punto viejo del GTFS: se pone en la plataforma de verdad
    const moved = this.network.movedStops;
    if (moved.size) reports = reports.map((r) => {
      const old = r.lastStopId ? moved.get(r.lastStopId) : undefined, st = old ? this.network.stops.get(r.lastStopId!) : undefined;
      return st && old && Math.abs(r.position.lat - old.lat) < 1.5e-4 && Math.abs(r.position.lon - old.lon) < 1.5e-4 ? { ...r, position: st.position } : r;
    });
    this.fleet.ingest(reports.filter((r) => r.reportedAt >= nowMs / 1000 - MAX_REPORT_AGE_S), nowMs);
    this.reconcileLastStops();
    let latest = this.lastBatchAt ?? 0;
    // un reporte con la hora muy adelantada (dato malo de la fuente) no puede hacer pasar por reciente todo el lote: se ignoran los que
    // van más de 10 min por delante de la mitad del lote (no se compara con el reloj del teléfono, que puede estar mal puesto)
    const times = reports.map((r) => r.reportedAt).sort((a, b) => a - b), mid = times[times.length >> 1] ?? 0;
    for (const t of times) if (t > latest && t <= mid + 600) latest = t;
    if (latest) this.lastBatchAt = latest;
    this.refreshAlerts(nowMs);
    this.resolveSystems();
    this.travelTimes.observe(this);
    this.touch();
  }

  applyTripUpdates(updates: readonly TripUpdate[]): void {
    this.tripUpdates = new Map(updates.map((u) => [u.tripId, u]));
    this.touch();
  }

  private alertsCheckedAt = 0;
  /** Los avisos se filtran por vigencia al llegar; si TransMilenio no vuelve a mandar su archivo, uno vencido seguía saliendo (y uno que
   *  empezaba más tarde no salía). Con cada lote de buses, como mucho una vez por minuto, se vuelve a mirar cuáles valen ahora. */
  refreshAlerts(nowMs: number = Date.now()): void {
    if (nowMs - this.alertsCheckedAt < 60_000) return;
    this.alertsCheckedAt = nowMs;
    const t = nowMs / 1000;
    if (this.activeAlerts(t).length !== this.alerts.length || this.alerts.some((a) => !isAlertActive(a, t))) this.applyAlerts(this.feedAlerts, nowMs);
  }

  /** Los mensajes de `mensajes.json` con rutas o paradas. Se llama en cada lectura: si no cambiaron, no repinta nada. */
  setOwnMessages(all: readonly OwnerMessage[], nowMs: number = Date.now()): void {
    const list = all.filter((m) => m.routes.length || m.stops.length), key = (l: readonly OwnerMessage[]) => JSON.stringify(l);
    if (key(list) === key(this.ownMessages)) return;
    this.ownMessages = list;
    this.applyAlerts(this.feedAlerts, nowMs);
  }

  /** Las rutas del mensaje. Hay nombres repetidos (la «7» del portal y otra «7» zonal): con paradas escritas, solo las que paran en alguna. */
  private ownRouteIds(m: OwnerMessage): string[] {
    const all = [...this.network.routes.values()].filter((r) => m.routes.includes(r.shortName)), at = new Set(m.stops);
    const touch = all.filter((r) => this.network.shapesOf(r.id).some((s) => s.stopIds.some((id) => at.has(id))));
    return (touch.length ? touch : all).map((r) => r.id);
  }

  private activeAlerts(t: number): ServiceAlert[] {
    const own = this.ownMessages.filter((m) => m.startsAt == null || m.startsAt <= t).map((m): ServiceAlert => ({
      id: -1000 - parseInt(m.id, 36), own: true, headline: m.title ?? m.text, description: "", effect: "modified", title: m.title ?? "Novedad en el servicio", text: m.text,
      routeIds: this.ownRouteIds(m), stopIds: m.stops,
      startsAt: m.startsAt, endsAt: m.endsAt,
    }));
    return [...own, ...this.network.notices, ...this.feedAlerts].filter((a) => isAlertActive(a, t));
  }

  applyAlerts(alerts: readonly ServiceAlert[], nowMs: number = Date.now()): void {
    // solo los avisos vigentes: los vencidos (o que aún no empiezan) no le sirven a nadie
    this.feedAlerts = alerts;
    this.alertsCheckedAt = nowMs;
    this.alerts = this.activeAlerts(nowMs / 1000);
    this.alertsByRoute = new Map();
    this.alertsByStop = new Map();
    this.alerts.forEach((a, i) => {
      for (const r of a.routeIds) (this.alertsByRoute.get(r) ?? this.alertsByRoute.set(r, []).get(r)!).push(i);
      // casi todos traen un número de ruta que no está en el GTFS: se cuelga de la ruta que se deduce (ver `alertRouteName`)
      if (!a.routeIds.some((r) => this.network.routes.has(r))) {
        const name = alertRouteName(this, alertRouteCode(a), a);
        if (name) for (const r of this.network.routes.values()) if (r.shortName === name) (this.alertsByRoute.get(r.id) ?? this.alertsByRoute.set(r.id, []).get(r.id)!).push(i);
      }
      for (const s of a.stopIds) (this.alertsByStop.get(s) ?? this.alertsByStop.set(s, []).get(s)!).push(i);
    });
    this.touch();
  }

  setNetwork(network: TransitNetwork): void {
    this.network = network;
    this.seq.clear(); this.seqByBus = new WeakMap(); this.trunk = null; this.served = null; this.labels.clear(); this.fixedStops.clear(); this.families = null;
    this.resolveSystems();
    this.reconcileLastStops();
    this.applyAlerts(this.feedAlerts);       // los cierres que trae la red y las rutas deducidas de los avisos dependen de la red
  }

  /** Asigna el sistema a cada bus: por la ruta del GTFS o, sin GTFS, por votación de sus reportes. */
  private resolveSystems(): void {
    const votes = new Map<string, Map<SystemType, number>>();
    for (const v of this.fleet.values()) {
      const route = this.network.routes.get(v.routeId);
      if (route) { v.system = route.system; v.yellow = !!route.yellow; continue; }
      const sys = inferSystemFromReport({ tripId: v.tripId, label: v.label, id: v.id });
      const m = votes.get(v.routeId) ?? votes.set(v.routeId, new Map()).get(v.routeId)!;
      m.set(sys, (m.get(sys) ?? 0) + 1);
    }
    for (const [routeId, m] of votes) {
      const system = [...m.entries()].sort((a, b) => b[1] - a[1])[0]![0];
      this.provisional.set(routeId, { id: routeId, shortName: routeId, longName: "", system, provisional: true });
    }
    for (const v of this.fleet.values()) {
      if (!this.network.routes.has(v.routeId)) { v.system = this.provisional.get(v.routeId)?.system ?? "otro"; v.yellow = false; }
    }
  }
}
