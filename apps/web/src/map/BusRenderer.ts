import type { Feature, FeatureCollection, Point } from "geojson";
import { nowMs as clockNow } from "../clock";
import { BUS_3D_DETAIL_MAX, BUS_3D_MIN_ZOOM, MotionEngine, separateBuses, shiftBus, busVolumes, routeHasAlert, type TransitState } from "@transmi/application";
import { type GeoPoint, type ServiceGroup, inServiceGroup, type WorldPoint, METERS_PER_WORLD_UNIT, distanceMeters, toGeo, toWorld, isStaleReport } from "@transmi/domain";
import { type BusDraw, BusCanvas } from "./BusCanvas";
import type { MapController } from "./MapController";
import { type MapTheme, busColor, busRoof } from "./theme";

export type ColorMode = "system" | "delay";
export type Motion = "predict" | "reported";
export interface BusViewOptions {
  colorMode: ColorMode;
  motion: Motion;
  system: ServiceGroup | null;
  routeId: string | null;
  visible: boolean;
}

interface Shown { x: number; y: number; t: number }
const EMPTY: FeatureCollection<Point> = { type: "FeatureCollection", features: [] };
/** Constante de tiempo con que el bus dibujado alcanza su objetivo (suaviza correcciones y saltos). */
const TAU_PREDICT_MS = 3500;   // solo en vista lejana (puntos)
const TAU_REPORTED_MS = 12000;

/** Convierte la flota en los puntos que dibuja el mapa, con movimiento suave entre reportes. */
export class BusRenderer {
  private shown = new Map<string, Shown>();
  private raf = 0;
  private last = 0;
  private items: BusDraw[] = [];
  private readonly canvas: BusCanvas;
  private lastPrune = 0;
  private followId: string | null = null;
  /** Movimiento «inteligente» de cada bus visible: por su ruta, sin retroceder y corrigiendo con suavidad. */
  private readonly motion: MotionEngine;

  constructor(
    private readonly state: TransitState,
    private readonly mapc: MapController,
    private readonly options: () => BusViewOptions,
    private readonly theme: () => MapTheme,
  ) { this.canvas = new BusCanvas(mapc.map); this.motion = new MotionEngine(state); }

  start() {
    // un bus que solo conoce quien va en él (compartido, «comp:…») no tiene ficha: tocarlo no abre nada
    this.mapc.busHit = (pt) => { const id = this.canvas.hitTest(pt); return id?.startsWith("comp:") ? null : id; };
    // al mover o acercar el mapa se redibuja en el mismo cuadro, sin desfase
    this.mapc.map.on("move", () => { if (this.canvasOn) this.canvas.draw(this.items, this.solidOn, this.lift); });
    const loop = (t: number) => { this.raf = requestAnimationFrame(loop); this.frame(t); };
    this.raf = requestAnimationFrame(loop);
  }
  stop() { cancelAnimationFrame(this.raf); }
  /** Pide dibujar en el próximo cuadro (por ejemplo, tras cambiar un filtro). */
  refresh() { this.last = 0; this.lastDots = 0; }
  setFollow(id: string | null) { this.followId = id; this.followLast = 0; }
  setFollowPaused(v: boolean) { this.paused = v; }
  private paused = false;
  private hold = false;
  /** Mientras hay un dedo sobre el mapa no se mueve la cámara (si no, el gesto se corta). */
  setHold(v: boolean) { this.hold = v; }
  private followLast = 0;
  /** Mantiene el bus seguido en el centro, con un deslizamiento suave (independiente de los cuadros por segundo). */
  private applyFollow(nowMs: number) {
    if (!this.followId || this.paused || this.hold) return;
    const p = this.position(this.followId); if (!p) return;
    const dt = this.followLast ? Math.min(250, nowMs - this.followLast) : 1000;
    this.followLast = nowMs;
    this.mapc.follow(p, 1 - Math.exp(-dt / 220));
  }

  position(id: string): GeoPoint | null {
    const s = this.shown.get(id);
    return s ? toGeo(s) : null;
  }

  private step(id: string, target: WorldPoint, now: number, tau: number): WorldPoint {
    const s = this.shown.get(id);
    if (!s) { this.shown.set(id, { x: target.x, y: target.y, t: now }); return target; }
    const dt = now - s.t;
    s.t = now;
    if (dt > 0) {
      if (distanceMeters(s, target) > 800) { s.x = target.x; s.y = target.y; }
      else { const a = 1 - Math.exp(-dt / tau); s.x += (target.x - s.x) * a; s.y += (target.y - s.y) * a; }
    }
    return s;
  }

  /** Con los buses modelados: punto de la pantalla a cierta altura sobre el bus (el nombre va sobre el techo y el toque cubre el cuerpo). */
  private readonly lift = (b: BusDraw, alt: number) => (this.modelsOn ? this.mapc.busScreenAt(b, alt) : null);
  private lastDots = 0;
  private canvasOn = false;
  /** Buses con volumen (vista 3D de cerca) y cuándo se mandaron por última vez al mapa. */
  private solidOn = false;
  private lastSolid = 0;
  /** Vista 3D de cerca: los buses se dibujan modelados (three.js, en cada cuadro, con la misma posición suavizada de aquí). Mientras el
   *  modelo carga, o si el navegador no puede dibujarlo, van como volúmenes simples ~8 veces por segundo (a este zoom el salto es de
   *  menos de un píxel). */
  private modelsOn = false;
  private lastModels = 0;
  private readonly reduceMotion = typeof matchMedia !== "undefined" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
  private clearSolid() {
    if (this.solidOn) { this.solidOn = false; this.mapc.setBusVolumes(null); }
    if (this.modelsOn) { this.modelsOn = false; this.mapc.setBusModels(null); }
  }
  private updateSolid(items: readonly BusDraw[], t: number) {
    const want = this.mapc.is3D && this.mapc.zoom >= BUS_3D_MIN_ZOOM;
    if (!want) { this.clearSolid(); return; }
    if (this.mapc.busModelsReady()) {
      if (this.solidOn) { this.mapc.setBusVolumes(null); }
      this.solidOn = true; this.modelsOn = true;
      // «Reducir movimiento»: los buses se mueven a saltos de un segundo en vez de deslizarse
      if (this.reduceMotion?.matches && t - this.lastModels < 1000) return;
      this.lastModels = t;
      this.mapc.setBusModels(items);
      return;
    }
    if (this.modelsOn) { this.modelsOn = false; this.mapc.setBusModels(null); }
    this.solidOn = true;
    if (t - this.lastSolid < 120) return;
    this.lastSolid = t;
    const b = this.mapc.map.getBounds(), padLon = (b.getEast() - b.getWest()) * 0.1, padLat = (b.getNorth() - b.getSouth()) * 0.1;
    const on = items.filter((x) => x.lon > b.getWest() - padLon && x.lon < b.getEast() + padLon && x.lat > b.getSouth() - padLat && x.lat < b.getNorth() + padLat);
    this.mapc.setBusVolumes(busVolumes(on.map((x) => ({ id: x.id, lon: x.lon, lat: x.lat, heading: x.angle ?? null, left: x.left, color: x.color, roof: x.roof, long: x.long, stale: x.stale })), { dark: this.mapc.dark, detail: on.length <= BUS_3D_DETAIL_MAX }));
  }

  private frame(t: number) {
    const o = this.options(), th = this.theme();
    const family = o.routeId ? new Set(this.state.routeFamily(o.routeId)) : null;
    const zoom = this.mapc.zoom, nowMs = clockNow(), nowSec = nowMs / 1000;
    if (!o.visible) { if (this.canvasOn) { this.canvas.clear(); this.canvasOn = false; } this.mapc.setBuses(EMPTY); this.clearSolid(); this.lastDots = t; return; }
    const tau = o.motion === "predict" ? TAU_PREDICT_MS : TAU_REPORTED_MS;

    if (zoom < 13) {
      // vista lejana: puntos simples, pocas veces por segundo
      if (this.canvasOn) { this.canvas.clear(); this.canvasOn = false; this.lastDots = 0; }
      this.clearSolid();
      if (t - this.lastDots < 1500 && this.last) return;
      this.last = 1; this.lastDots = t;
      const features: Feature<Point>[] = [];
      for (const v of this.state.fleet.values()) {
        if (!inServiceGroup(v.system, o.system)) continue;
        if (family && !family.has(v.routeId)) continue;      // la ruta elegida y su sentido contrario
        const w = this.step(v.id, v.world, nowMs, tau);   // vista lejana: sin adelantar (en línea recta se saldrían de la calle)
        const g = toGeo(w);
        features.push({ type: "Feature", properties: { id: v.id, o: isStaleReport(v, nowMs / 1000) ? 0.38 : 1, m: v.system === "troncal" || v.system === "dual" ? 1 : 0, color: o.colorMode === "system" ? busColor(th, v) : this.delayColor(v, th) }, geometry: { type: "Point", coordinates: [g.lon, g.lat] } });
      }
      this.mapc.setBuses({ type: "FeatureCollection", features });
      this.applyFollow(nowMs);
      return;
    }

    // vista cercana: canvas, un cuadro tras otro
    if (!this.canvasOn) { this.mapc.setBuses(EMPTY); this.canvasOn = true; }
    const b = this.mapc.map.getBounds();
    const sw = toWorld({ lat: b.getSouth(), lon: b.getWest() }), ne = toWorld({ lat: b.getNorth(), lon: b.getEast() });
    const pad = 1800 / METERS_PER_WORLD_UNIT;   // un bus fuera de pantalla puede entrar en lo que dura la estimación
    const x0 = sw.x - pad, x1 = ne.x + pad, y0 = ne.y - pad, y1 = sw.y + pad;
    const items: BusDraw[] = [];
    const shared = this.state.sharedRides.size > 0;
    for (const v of this.state.fleet.values()) {
      if (v.world.x < x0 || v.world.x > x1 || v.world.y < y0 || v.world.y > y1) continue;
      if (!inServiceGroup(v.system, o.system)) continue;
      if (family && !family.has(v.routeId)) continue;      // la ruta elegida y su sentido contrario
      const w = o.motion === "predict" ? this.motion.step(v, nowSec) : this.step(v.id, v.world, nowMs, TAU_REPORTED_MS);
      if (o.motion === "predict") this.shown.set(v.id, { x: w.x, y: w.y, t: nowMs });
      // si alguien que va en este bus comparte su posición (opcional y anónimo), se dibuja donde va según esa persona
      const sh = shared ? this.state.sharedRides.positionOf(this.state, v.id, nowSec) : null;
      const g = sh ?? toGeo(w);
      items.push({ id: v.id, lon: g.lon, lat: g.lat, color: o.colorMode === "system" ? busColor(th, v) : this.delayColor(v, th), roof: o.colorMode === "system" ? busRoof(th, v) : undefined,
        left: v.bearing != null && v.bearing > 180, angle: o.motion === "predict" ? this.motion.heading(v.id) ?? v.bearing : v.bearing, long: v.system === "troncal", label: this.state.routeOf(v)?.shortName ?? v.routeId, stale: isStaleReport(v, nowSec), last: this.state.serviceOf(v)?.isLast, alert: this.alertRoutes().has(v.routeId) });
    }
    // buses que TransMilenio no reporta pero alguien que va en ellos comparte su posición (≤60 s)
    if (shared) for (const x of this.state.sharedRides.extras(this.state, nowSec)) {
      const r = this.state.routeById(x.routeId);
      if (!r || !inServiceGroup(r.system, o.system) || (family && !family.has(x.routeId))) continue;
      items.push({ id: x.id, lon: x.lon, lat: x.lat, color: busColor(th, r), roof: busRoof(th, r), left: x.heading > 180, angle: x.heading, long: r.system === "troncal", label: r.shortName });
    }
    // de cerca, dos buses del mismo carril y sentido no se dibujan uno dentro del otro: el que viene alcanzando se cambia de carril y lo
    // adelanta (ver bus-spacing.ts), con el cambio de carril suave; su avance no cambia
    if (zoom >= 15) this.applySpacing(items, nowMs);
    this.canvas.haloColor = th.halo; this.canvas.textColor = th.labelStrong;
    this.items = items;
    this.updateSolid(items, t);
    this.canvas.draw(items, this.solidOn, this.lift);
    this.applyFollow(nowMs);
    if (nowMs - this.lastPrune > 30_000) {
      this.lastPrune = nowMs;
      this.motion.prune();
      for (const id of this.shown.keys()) if (!this.state.fleet.get(id)) this.shown.delete(id);
    }
  }

  /** Cuánto se ve corrido de lado cada bus (metros a la derecha de su marcha) para adelantar a otro que se le pisa. */
  private readonly spacing = new Map<string, { side: number; t: number; want: number; until: number }>();
  private applySpacing(items: BusDraw[], nowMs: number) {
    // solo los de la pantalla (con 1.500 buses en la lista costaba ~9 ms por cuadro; con los de la pantalla, ~1 ms)
    const b = this.mapc.map.getBounds(), w0 = b.getWest(), w1 = b.getEast(), s0 = b.getSouth(), s1 = b.getNorth();
    const want = separateBuses(items.filter((x) => x.lon > w0 && x.lon < w1 && x.lat > s0 && x.lat < s1).map((x) => ({ ...x, trunk: x.long })));
    for (const it of items) {
      const w = want.get(it.id)?.side ?? 0;
      let sp = this.spacing.get(it.id);
      if (!sp) { if (!w) continue; sp = { side: 0, t: nowMs, want: w, until: 0 }; }
      // una vez se cambia de carril, se queda ahí al menos 2,5 s (si no, cuando los dos buses quedan justo al límite, iría y vendría)
      if (w) { sp.want = w; sp.until = nowMs + 2500; } else if (nowMs > sp.until) sp.want = 0;
      const target = sp.want;
      // el cambio de carril dura ~1 s y el bus gira un poco hacia donde se mueve (como al adelantar de verdad)
      const k = 1 - Math.exp(-Math.max(0, nowMs - sp.t) / 450), before = sp.side;
      sp.side += (target - sp.side) * k; sp.t = nowMs;
      if (!target && Math.abs(sp.side) < 0.03) { this.spacing.delete(it.id); continue; }
      this.spacing.set(it.id, sp);
      const ang = it.angle ?? (it.left ? 270 : 90), turn = Math.max(-14, Math.min(14, (target - sp.side) * 5)) * (Math.abs(sp.side - before) > 0.002 ? 1 : 0);
      const p = shiftBus(it.lon, it.lat, ang, sp.side, 0);
      it.lon = p.lon; it.lat = p.lat;
      if (it.angle != null) it.angle = ang + turn;
    }
    if (this.spacing.size > 3000) this.spacing.clear();
  }

  /** Rutas con algún aviso vigente (se recalcula solo cuando cambian los avisos: se pregunta por cada bus en cada cuadro). */
  private alertCache: { alerts: unknown; set: Set<string> } | null = null;
  private alertRoutes(): Set<string> {
    if (this.alertCache?.alerts === this.state.alerts) return this.alertCache.set;
    const set = new Set<string>();
    for (const id of this.state.alertsByRoute.keys()) for (const f of this.state.routeFamily(id)) if (routeHasAlert(this.state, f)) set.add(f);
    this.alertCache = { alerts: this.state.alerts, set };
    return set;
  }

  private delayColor(v: Parameters<TransitState["delayOf"]>[0], th: MapTheme): string {
    const d = this.state.delayOf(v);
    switch (d.kind) {
      case "onTime": return th.delay.ok;
      case "early": return th.delay.early;
      case "late": return d.severe ? th.delay.bad : th.delay.warn;
      default: return th.delay.none;
    }
  }
}
