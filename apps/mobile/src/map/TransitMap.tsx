import { type ComponentProps, forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Platform, StyleSheet } from "react-native";
import * as Location from "expo-location";
import { Camera, GeoJSONSource, Images, Layer, Map, UserLocation, type CameraRef, type MapRef } from "@maplibre/maplibre-react-native";
import type { Feature, FeatureCollection, LineString, Point } from "geojson";
import type { ServiceGroup, SystemType } from "@transmi/domain";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useTransitVersion } from "@/hooks";
import { useColors } from "@/ui/theme";
import { useAccessibility } from "@/accessibility";
import { litColorAt, SIGNAL_LIGHT_COLOR, signalGlowGeo, signalHeadings, signalRot, BUILDINGS_3D_FILTER, BUILDINGS_IDECA_MIN_ZOOM, buildingColorExpression, TREE_3D_MIN_ZOOM, BUS_3D_DETAIL_MAX, BUS_FLAT_SCALE, BUS_3D_MIN_ZOOM, SIGNAL_3D_MIN_ZOOM, deep3d, zoomKeepingTilt, STATION_3D_MIN_ZOOM, busVolumes, platformTag, BADGE_SLOTS, SIGN, SIGN_DETAIL_ZOOM, STATION_TAG, STATION_TAG_ZOOM, badgeSlot, screenFrom, signsThatFit, stopSign, type StopSign, type SignalArm, signalArms, signalVolumes, stationVolumes, plazaTrees, CORRIDORS, fireworksDay, PORTALS, type TripGeo, simulatedCabins, upcomingCablesGeo, alertStretch, buildStationGeometry, routeAlertViews, flowDashAt, hav, trafficBand, trafficSegments, trunkStations } from "@transmi/application";
import { TRUNK_LINES } from "@transmi/domain";
import { useSemaforos } from "./semaforos";
import { useTestsMode } from "@/tests";
import { useLiveSignals } from "./liveSignals";
import lightStyle from "./style-light.json";
import darkStyle from "./style-dark.json";
import { BUS_SPRITES } from "./sprites";
import { sp } from "./styleProps";
import { useBusFeatures, type Viewport } from "./useBuses";
import { useTrees3d } from "./trees3d";
import { useBuildings3d } from "./buildings3d";
import { SYSTEM_COLOR } from "@/ui/theme";
import { router } from "expo-router";
import { useRide } from "@/ride";
import { virtualRideId } from "@/virtualRide";

/** Píxeles por unidad del dibujo en las imágenes de los buses (`RATIO` en tools/bus-sprites.ts). */
const SPRITE_RATIO = 6;

/** Base de OpenStreetMap servida por OpenFreeMap (gratis, sin llave). */
/** Mapa base claro u oscuro, según la apariencia de la app. Son los estilos de OpenFreeMap con colores propios (más contraste entre calles, parques y agua);
 *  los genera `tools/map-styles.py`: no editar los .json a mano. */
const MAP_STYLE = { light: lightStyle as never, dark: darkStyle as never };
/** Dónde quedó el mapa la última vez: al cambiar de apariencia el mapa se vuelve a montar (no se cambia el estilo en caliente) y retoma desde ahí. */
const lastView: { center: [number, number]; zoom: number; pitch: number } = { center: BOGOTA_LL(), zoom: 11.6, pitch: 0 };
function BOGOTA_LL(): [number, number] { return [-74.08, 4.65]; }
const BOGOTA: [number, number] = [-74.075, 4.65];
const STOP_ZOOM = 15.2;
/** Vista 3D: inclinación al encenderla y zoom desde el que salen los edificios con volumen (como en la web). */
const PITCH_3D = 58, BUILD_MIN_Z = 15;
/** Sin sombra de los cerros en la app: en MapLibre iPhone 6.31 los colores del sombreado pasaron a ser una lista y la librería de
 *  React Native aún manda un solo color: la app se cerraba al abrir el mapa (1.1.0, 2026-11-27). En Android pasa lo mismo al revés. */

export interface TransitMapHandle { flyTo(lat: number, lon: number, zoom?: number): void; /** Desliza la cámara sin el «salto» de flyTo (seguir un bus). */ glideTo(lat: number, lon: number, zoom: number, ms: number): void; resetNorth(): void; fit(points: { lat: number; lon: number }[], padding?: number, bottomExtra?: number): void; /** Qué punto del mapa queda bajo ese punto de la pantalla (medido desde la esquina del mapa). */ pointAt(x: number, y: number): Promise<{ lat: number; lon: number } | null>; /** En qué punto de la pantalla queda ese sitio (medido desde la esquina del mapa). */ screenOf(lat: number, lon: number): Promise<{ x: number; y: number } | null>; /** Una parada de cada estación y portal de la troncal. */ stationStops(): { stop: string; portal: boolean }[] }
interface Props {
  /** Filtro del mapa: solo TransMilenio o solo SITP. */
  system?: ServiceGroup | null;
  /** Si se da, solo se ven los buses de esa ruta y se dibuja su trazado. */
  routeId?: string | null;
  /** Parada destacada y buses que se acercan a ella (con un aro). */
  focusStopId?: string | null;
  highlightIds?: string[];
  /** Un viaje de «Cómo llegar» dibujado completo: caminatas punteadas, cada bus con su recorrido y los puntos donde se sube y se baja. */
  trip?: TripGeo | null;
  /** Solo se ven los buses de estas rutas (las del viaje). */
  onlyRoutes?: readonly string[] | null;
  /** Si es falso (otra pestaña al frente), los buses dejan de recalcularse para no gastar batería. */
  active?: boolean;
  /** Capas extra: semáforos y estaciones dibujadas con sus vagones. */
  showSignals?: boolean;
  showStations?: boolean;
  /** Velocidad de los buses en las calles (capa de tráfico). */
  showTraffic?: boolean;
  /** Avisa dónde quedó el centro del mapa y su zoom cada vez que termina de moverse. */
  onView?(v: { lat: number; lon: number; zoom: number; bearing: number; pitch: number; deep: boolean }): void;
  /** Estaciones con burbuja: se marcan con un letrero rojo bajo su punta. Si se da, los nombres de cerca los pone quien usa el mapa (con las burbujas). */
  marks?: readonly { id: string; lat: number; lon: number; /** Ancho y alto de su burbuja. */ w: number; h: number }[];
  onMark?(stopId: string): void;
  /** La cámara en cada momento mientras el mapa se mueve. */
  onCamera?(v: { lat: number; lon: number; zoom: number; bearing: number; pitch: number }): void;
  /** Un toque en el mapa que no cayó en nada. */
  onEmpty?(): void;
  /** Avisa cuando el mapa empieza a moverse. */
  onMoveStart?(): void;
  /** Vista 3D: cámara inclinada, se puede inclinar con dos dedos, edificios con volumen y sombra de los cerros. */
  view3d?: boolean;
  /** Mapa pequeño dentro de otra pantalla: sin brújula. */
  compact?: boolean;
  attributionPosition?: ComponentProps<typeof Map>["attributionPosition"];
  /** Mientras una hoja se abre encima, los buses se recalculan más despacio para que la hoja salga al instante. */
  calm?: boolean;
  onBus?(id: string): void;
  onStop?(id: string): void;
  children?: ReactNode;
}

/** El mapa de buses en vivo: base, trazado de la ruta, paradas (al acercarse), buses y tu ubicación. */

export const TransitMap = forwardRef<TransitMapHandle, Props>(function TransitMap({ system = null, routeId = null, focusStopId = null, highlightIds = [], trip = null, onlyRoutes = null, active = true, showSignals = true, showStations = true, showTraffic = false, view3d: want3d = false, onView, onMoveStart, onCamera, onEmpty, marks, onMark, compact = false, calm = false, attributionPosition = { bottom: 100, right: 8 }, onBus, onStop, children }, ref) {
  const c = useColors();
  const { reduceMotion } = useAccessibility();
  const camera = useRef<CameraRef>(null);
  const mapRef = useRef<MapRef>(null);
  const stationStops = useRef<{ stop: string; portal: boolean }[]>([]);
  const tagged = !!marks;
  const lastCenter = useRef<[number, number]>(BOGOTA);      // el centro actual, para girar a norte sin moverse
  const [view, setView] = useState<Viewport | null>(null);
  // con el 3D encendido, el mapa solo se inclina y levanta edificios desde el acercamiento en que los buses ya tienen volumen; al alejarse
  // vuelve a plano y al acercarse otra vez, a 3D (antes quedaba todo en 3D con buses planos y se veía raro de lejos)
  const [deep, setDeep] = useState(() => deep3d(false, lastView.zoom));
  const view3d = want3d && deep;
  const deepZoom = useRef(lastView.zoom), deepLock = useRef(0), deepNow = useRef(deep);
  // el acercamiento y la inclinación de este momento, y hasta cuándo se está inclinando la cámara
  const zoomRef = useRef(lastView.zoom), pitchRef = useRef(view3d ? lastView.pitch || PITCH_3D : 0), tiltUntil = useRef(0), flyUntil = useRef(0);
  useTransitVersion();

  useImperativeHandle(ref, () => ({
    resetNorth: () => camera.current?.easeTo({ center: lastCenter.current, bearing: 0, duration: 350, easing: "ease" }),      // sin «easing», Android salta en vez de girar
    flyTo: (lat, lon, zoom = 15.5) => { if (Number.isFinite(lat) && Number.isFinite(lon)) { flyUntil.current = Date.now() + 1000; camera.current?.flyTo({ center: [lon, lat], zoom, duration: 900 }); } },
    // a velocidad pareja (sin acelerar ni frenar en cada paso): pasos seguidos se ven como un solo movimiento
    glideTo: (lat, lon, zoom, ms) => { if (Date.now() < tiltUntil.current) return;      // siguiendo un bus: un paso a mitad de la inclinación la dejaba a medias
      if (Number.isFinite(lat) && Number.isFinite(lon)) camera.current?.easeTo({ center: [lon, lat], zoom, duration: ms, easing: "linear" }); },
    // se pregunta al mapa por ese punto de la pantalla, no por «su centro»: tras encuadrar un viaje el centro puede contar con márgenes
    pointAt: async (x, y) => {
      try { const p = await mapRef.current?.unproject([x, y]); return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? { lat: p[1], lon: p[0] } : null; } catch { return null; }
    },
    stationStops: () => stationStops.current,
    screenOf: async (lat, lon) => {
      try { const p = await mapRef.current?.project([lon, lat]); return p && Number.isFinite(p[0]) && Number.isFinite(p[1]) ? { x: p[0], y: p[1] } : null; } catch { return null; }
    },
    fit: (pts, padding = 60, bottomExtra = 220) => {
      const ok = pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
      if (!ok.length) return;
      const lons = ok.map((p) => p.lon), lats = ok.map((p) => p.lat);
      const w = Math.min(...lons), s = Math.min(...lats), e = Math.max(...lons), n = Math.max(...lats);
      // un solo punto (o varios casi juntos) no es un recuadro válido: iOS rechaza el encuadre y la app se cae; se acerca a ese punto en su lugar
      flyUntil.current = Date.now() + 1000;
      if (e - w < 0.0006 && n - s < 0.0006) { camera.current?.flyTo({ center: [(w + e) / 2, (s + n) / 2], zoom: 16.3, duration: 900 }); return; }
      camera.current?.fitBounds([w, s, e, n], { padding: { top: padding, right: padding, bottom: padding + bottomExtra, left: padding }, duration: 900 });
    },
  }), []);


  const stops = useMemo<FeatureCollection<Point>>(() => {
    const features: Feature<Point>[] = [];
    if (view && view.zoom >= STOP_ZOOM) {
      for (const s of transit.network.stops.values()) {
        const { lat, lon } = s.position;
        if (lon < view.west || lon > view.east || lat < view.south || lat > view.north) continue;
        if (!transit.isServed(s.id)) continue;      // registros «de la estación» sin rutas (uno en medio de cada estación o portal): no son paradas reales
        // plataformas de portal: punto más grande y su número con las rutas que salen de ahí («T4 · F19»)
        const tag = platformTag(transit, s.id);
        // `p`: 1 = plataforma de portal, 2 = paradero de la calle (letrero azul), 0 = vagón de estación
        features.push({ type: "Feature", id: s.id, geometry: { type: "Point", coordinates: [lon, lat] }, properties: tag ? { id: s.id, tag, p: 1 } : { id: s.id, p: stopSign(transit, s.id) ? 2 : 0 } });
        if (features.length >= 700) break;
      }
    }
    return { type: "FeatureCollection", features };
  }, [view, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps

  // de cerca, el nombre del paradero y las rutas que paran ahí, en los que caben sin montarse unos sobre otros. Se reparte aquí y no lo
  // decide el mapa: cada ruta es una pieza aparte y el mapa podría esconder unas sí y otras no
  const signs = useMemo<FeatureCollection<Point>>(() => {
    const features: Feature<Point>[] = [];
    if (view && view.zoom >= SIGN_DETAIL_ZOOM) {
      const center = { lat: (view.south + view.north) / 2, lon: (view.west + view.east) / 2 }, at = screenFrom(center, view.zoom, view.bearing ?? 0, view.pitch ?? 0);
      const pts = stops.features.flatMap((f) => { const sign: StopSign | null = f.properties?.p === 2 ? stopSign(transit, String(f.properties.id)) : null, [lon, lat] = f.geometry.coordinates as [number, number]; return sign ? [{ id: String(f.properties!.id), lon, lat, sign, ...at({ lat, lon }) }] : []; });
      const open = signsThatFit(pts, { x: 0, y: 0 }, (marks ?? []).map((m) => { const q = at(m); return { l: q.x - m.w / 2, r: q.x + m.w / 2, t: q.y - STATION_TAG.gap - m.h, b: q.y + SIGN.icon / 2 }; }));
      for (const p of pts) if (open.has(p.id)) {
        const geometry = { type: "Point" as const, coordinates: [p.lon, p.lat] };
        features.push({ type: "Feature", geometry, properties: { id: p.id, name: p.sign.name } });
        p.sign.badges.forEach((b, i) => features.push({ type: "Feature", geometry, properties: { id: p.id, k: badgeSlot(i, p.sign.badges.length), t: b.text, img: `ruta-${b.system}` } }));
      }
    }
    return { type: "FeatureCollection", features };
  }, [stops, view, marks]);
  const signsJson = useMemo(() => JSON.stringify(signs), [signs]);

  const line = useMemo<FeatureCollection<LineString>>(() => ({
    type: "FeatureCollection",
    features: routeId ? (transit.network.shapes.get(routeId) ?? []).filter((sh) => sh.points.length > 1).map((sh) => ({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: sh.points.map((p) => [p.lon, p.lat]) } })) : [],
  }), [routeId, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps

  // el tramo de la ruta que toca cada aviso vigente (desvío, cierre), pintado encima del recorrido en ámbar; se quita solo cuando el aviso vence
  const alertsKey = transit.alerts;
  const alertLinesJson = useMemo(() => {
    const features: Feature<LineString>[] = [];
    if (routeId) {
      const shapes = transit.routeFamily(routeId).flatMap((id) => transit.network.shapes.get(id) ?? []);
      for (const { alert, view } of routeAlertViews(transit, routeId, nowMs() / 1000)) for (const sh of shapes) {
        const pts = alertStretch(transit, alert, sh);
        if (pts) features.push({ type: "Feature", properties: { tag: view.tag }, geometry: { type: "LineString", coordinates: pts.map((p) => [p.lon, p.lat]) } });
      }
    }
    return JSON.stringify({ type: "FeatureCollection", features });
  }, [routeId, transit.network, alertsKey]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Las troncales, cada una con el color de su línea (Suba amarillo, Norte verde, Caracas azul…), como en la web y en el plano oficial.
   *  Se dibuja el eje de cada avenida (una sola línea limpia), no el recorrido de cada ruta. No dependen de los datos en vivo. */
  const network = useMemo<FeatureCollection<LineString>>(() => ({
    type: "FeatureCollection",
    features: CORRIDORS.map((k) => ({ type: "Feature", properties: { l: k.l }, geometry: { type: "LineString", coordinates: k.p.map(([la, lo]) => [lo, la]) } })),
  }), []);

  /** TransMiCable: su línea y sus 4 estaciones (cabina roja con negro). Las cabinas no envían su ubicación: no hay nada en vivo que mover. */
  const cable = useMemo(() => {
    const lines: Feature<LineString>[] = [], stops = new globalThis.Map<string, Feature<Point>>();
    for (const [rid, shapes] of transit.network.shapes) {
      if (transit.network.routes.get(rid)?.system !== "cable") continue;
      const sh = shapes[0];
      if (sh && sh.points.length > 1) lines.push({ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: sh.points.map((p) => [p.lon, p.lat]) } });
      // la cabina se gira como va el cable (como en la web)
      const a = sh?.points[0], b = sh?.points[Math.floor((sh?.points.length ?? 1) / 2)];
      const rot = a && b ? (Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI : 0;
      for (const s2 of shapes) for (const id of s2.stopIds) { const st = transit.network.stops.get(id); if (st && !stops.has(id)) stops.set(id, { type: "Feature", properties: { id, name: st.name, rot }, geometry: { type: "Point", coordinates: [st.position.lon, st.position.lat] } }); }
    }
    return { lines: { type: "FeatureCollection", features: lines } as FeatureCollection<LineString>, stops: { type: "FeatureCollection", features: [...stops.values()] } as FeatureCollection<Point> };
  }, [transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** El cable que aún no viene en los datos oficiales (San Cristóbal): cambia solo el día en que abre, también con la app abierta. */
  const [today, setToday] = useState(() => fireworksDay(nowMs()));
  useEffect(() => { const id = setInterval(() => setToday(fireworksDay(nowMs())), 60_000); return () => clearInterval(id); }, []);
  const upcoming = useMemo(() => upcomingCablesGeo(transit, nowMs()), [transit.network, today]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Cabinas del cable SIMULADAS según el horario oficial (TransMilenio no envía su ubicación): solo con el cable en pantalla, una vez por
   *  segundo, más suaves que los buses. Al tocar una se puede empezar «Voy en esta cabina». */
  const cableId = useMemo(() => [...transit.network.routes.values()].find((r) => r.system === "cable")?.id ?? null, [transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [cabins, setCabins] = useState<FeatureCollection<Point>>({ type: "FeatureCollection", features: [] });
  const cableOnScreen = !!view && view.zoom >= 12.5 && view.west < -74.135 && view.east > -74.165 && view.south < 4.572 && view.north > 4.547;
  useEffect(() => {
    if (!cableId || !active || !cableOnScreen) { setCabins((x) => (x.features.length ? { type: "FeatureCollection", features: [] } : x)); return; }
    const tick = () => setCabins({ type: "FeatureCollection", features: simulatedCabins(transit, cableId, nowMs()).map((cb) => ({ type: "Feature", properties: { from: cb.lastIndex, rot: cb.bearing }, geometry: { type: "Point", coordinates: [cb.lon, cb.lat] } })) });
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [cableId, active, cableOnScreen]);
  const onCabin = (from: number) => {
    if (!cableId) return;
    Alert.alert("Cabina de TransMiCable", "Es una cabina aproximada según el horario oficial: TransMilenio no envía la ubicación de las cabinas.", [
      { text: "Cerrar", style: "cancel" },
      { text: "Voy en esta cabina", onPress: () => { const id = virtualRideId(cableId, 0, from); useRide.getState().set(id, null); router.push({ pathname: "/ride/[id]", params: { id } }); } },
    ]);
  };

  /** Las estaciones de la troncal dibujadas como en la web: base, pasillo, vagones con puertas y su número. */
  const geo = useMemo(() => (transit.network.stops.size && transit.network.shapes.size ? buildStationGeometry(transit, trunkStations(transit), CORRIDORS) : null), [transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  const stationGeo = useMemo(() => {
    const j = (x: unknown) => JSON.stringify(x ?? { type: "FeatureCollection", features: [] });
    // siempre con datos (vacíos mientras cargan las rutas): las capas quedan montadas desde el principio, porque agregarlas con el mapa ya abierto puede cerrar la app
    const g: Partial<NonNullable<typeof geo>> = geo ?? {};
    return { bases: j(g.bases), links: j(g.links), capsules: j(g.capsules), doors: j(g.doors), labels: j(g.labels), chips: j(g.chips) };
  }, [geo]);

  /** Vista 3D: las mismas estaciones levantadas (plataforma, vagones de vidrio con el techo del color de su línea). Se arman una vez al encender el 3D. */
  // Se arman DESPUÉS de la animación de inclinar (son ~1.500 piezas y ~2 MB de texto: armarlas en el mismo toque trababa el botón) y se
  // conservan al apagar el 3D (la capa solo se oculta), así volver a encenderlo es inmediato.
  const [stations3dJson, setStations3d] = useState(EMPTY_FC);
  const stations3dFor = useRef<unknown>(null), stations3dKey = useRef("");
  useEffect(() => {
    if (!view3d || !geo) return;
    const key = `${c.dark}`;
    if (stations3dFor.current === geo && stations3dKey.current === key) return;
    const id = setTimeout(() => {
      stations3dFor.current = geo; stations3dKey.current = key;
      setStations3d(JSON.stringify(stationVolumes(geo, (l) => (TRUNK_LINES as Record<string, { light: string; dark: string } | undefined>)[l]?.[c.dark ? "dark" : "light"] ?? "#e11d2e", { dark: c.dark })));
    }, reduceMotion ? 80 : 760);
    return () => clearTimeout(id);
  }, [view3d, geo, c.dark]);   // eslint-disable-line react-hooks/exhaustive-deps

  /** Estaciones y portales de la troncal: un punto en el centro de sus vagones, su nombre y la letra de su línea (A, B, C…), que le da el color. */
  const stations = useMemo<FeatureCollection<Point>>(() => {
    const features: Feature<Point>[] = [];
    const lineOfStop: Record<string, string> = {};
    for (const f of geo?.chips.features ?? []) for (const id of String(f.properties?.all ?? "").split(",")) lineOfStop[id] = String(f.properties?.l ?? "X");
    if (transit.network.stops.size) for (const st of trunkStations(transit)) {
      if (!st.stops.length) continue;
      const lat = st.stops.reduce((a, s) => a + s.position.lat, 0) / st.stops.length, lon = st.stops.reduce((a, s) => a + s.position.lon, 0) / st.stops.length;
      const portal = st.stops.some((s) => !!transit.labelOf(s).platform) || /^(portal|terminal)\b/i.test(st.title);
      const l = st.stops.map((s) => lineOfStop[s.id]).find((x) => !!x) ?? "X";
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: [lon, lat] }, properties: { title: st.title, portal, l, letter: l === "X" ? "" : l, stop: st.stops[0]!.id } });
    }
    // los portales no tienen vagones (tienen plataformas): se agregan con su nombre y su línea, sin repetir los que ya estén
    for (const p of PORTALS) {
      if (features.some((f) => f.properties?.portal && hav({ lat: f.geometry.coordinates[1]!, lon: f.geometry.coordinates[0]! }, p) < 400)) continue;
      // al tocarlo se abre el portal: su plataforma más cercana (la ficha muestra todo el portal)
      let stop = "", best = 400;
      for (const sp2 of transit.network.stops.values()) {
        if (Math.abs(sp2.position.lat - p.lat) > 0.004 || Math.abs(sp2.position.lon - p.lon) > 0.004 || !transit.isServed(sp2.id)) continue;
        const d = hav(sp2.position, p) - (transit.labelOf(sp2).platform ? 150 : 0);      // mejor una plataforma del portal que un paradero de la calle
        if (d < best) { best = d; stop = sp2.id; }
      }
      features.push({ type: "Feature", geometry: { type: "Point", coordinates: [p.lon, p.lat] }, properties: { title: p.name.replace(/\s+[–-]\s+.*$/, ""), portal: true, l: p.l, letter: p.l === "X" ? "" : p.l, stop } });
    }
    stationStops.current = features.flatMap((f) => (f.properties?.stop ? [{ stop: String(f.properties.stop), portal: !!f.properties.portal }] : []));
    return { type: "FeatureCollection", features };
  }, [geo]);   // eslint-disable-line react-hooks/exhaustive-deps

  const signalsJson = useSemaforos(showSignals);
  // solo en modo de pruebas: la luz que deberían tener ahora los semáforos medidos a mano (vacío para los demás)
  const testsOn = useTestsMode((t) => t.on);
  const lit = useLiveSignals(testsOn && showSignals && active);
  const headings = useMemo(() => new globalThis.Map(signalHeadings(transit.network, lit).map((h, i) => [`${lit[i]!.lon},${lit[i]!.lat}`, h])), [transit.network, lit.length]);   // eslint-disable-line react-hooks/exhaustive-deps
  const liveSignalsJson = useMemo(() => JSON.stringify(signalGlowGeo(lit, (x) => headings.get(`${x.lon},${x.lat}`) ?? null)), [lit, headings]);
  const litColors = lit.map((x) => x.lights.reduce((a, b) => (b.o > a.o ? b : a)).c).join("");      // cambia una vez por cambio de luz, no en cada paso del fundido
  const armsRef = useRef<{ net: unknown; map: globalThis.Map<string, SignalArm | null> }>({ net: null, map: new globalThis.Map() });
  // de cerca, solo los semáforos de la pantalla, cada uno con la calle que controla: el ícono va atravesado a ella y en 3D lleva el poste
  // en «L» con el brazo encima (se calcula una vez por semáforo, todos los nuevos de una vez)
  const signalFeatures = useMemo(() => { try { return (JSON.parse(signalsJson) as FeatureCollection<Point>).features; } catch { return []; } }, [signalsJson]);
  const nearSignals = useMemo(() => {
    if (!showSignals || !view || view.zoom < 15) return [];
    const padX = (view.east - view.west) * 0.3, padY = (view.north - view.south) * 0.3;
    const list = signalFeatures.flatMap((f) => {
      const lon = f.geometry.coordinates[0]!, lat = f.geometry.coordinates[1]!;
      return lon > view.west - padX && lon < view.east + padX && lat > view.south - padY && lat < view.north + padY ? [{ lon, lat, f }] : [];
    }).slice(0, 600);
    const net = transit.network;
    if (armsRef.current.net !== net) armsRef.current = { net, map: new globalThis.Map() };
    const arms = armsRef.current.map, miss = list.filter((p) => !arms.has(`${p.lon},${p.lat}`));
    signalArms(net, miss).forEach((a, i) => arms.set(`${miss[i]!.lon},${miss[i]!.lat}`, a));
    return list.map((p) => ({ ...p, arm: arms.get(`${p.lon},${p.lat}`) ?? null }));
  }, [signalFeatures, showSignals, view, transit.network]);
  const nearSignalsJson = useMemo(() => JSON.stringify({ type: "FeatureCollection", features: nearSignals.map((p) => ({ ...p.f, properties: { ...p.f.properties, rot: signalRot(p.arm) } })) }), [nearSignals]);
  // vista 3D: poste y caja, sin luces de color para el público
  const signals3dJson = useMemo(() => JSON.stringify(signalVolumes(!view3d || !view || view.zoom < SIGNAL_3D_MIN_ZOOM - 0.3 ? [] : nearSignals.slice(0, 400).map((p) => ({ lon: p.lon, lat: p.lat, color: lit.length ? litColorAt(lit, p.lon, p.lat) : null, arm: p.arm })))), [nearSignals, view3d, view, litColors]);   // eslint-disable-line react-hooks/exhaustive-deps
  /** Vista 3D de cerca: árboles con volumen en los parques (y los de verdad, si ya están publicados). */
  // vista 3D: la estación plana se vuelve invisible desde el zoom de la de volumen (las capas planas se pintaban encima de los edificios y
  // árboles); sigue ahí para poder tocarla
  const flat3d = (normal: number) => (view3d ? ["step", ["zoom"], normal, STATION_3D_MIN_ZOOM, 0] : normal);
  const stationPolys = useMemo(() => geo?.bases.features.map((f) => f.geometry) ?? [], [geo]);
  const stationTrees = useMemo(() => (geo ? plazaTrees(geo.plazas) : []), [geo]);
  const ideca = useBuildings3d(view3d, view, lastCenter, c.dark), idecaReady = ideca.ready;
  const trees3dJson = useTrees3d(mapRef, view3d, view, lastCenter, c.dark, stationPolys, stationTrees);
  /** El viaje que se está siguiendo, como líneas y puntos. Las capas están siempre montadas: sin viaje, los datos van vacíos. */
  const tripLines = useMemo(() => JSON.stringify({
    type: "FeatureCollection",
    features: (trip?.legs ?? []).map((l) => ({ type: "Feature", properties: { kind: l.kind, color: l.kind === "ride" && l.system ? SYSTEM_COLOR[l.system] : "#8a8f98" }, geometry: { type: "LineString", coordinates: l.line.map((g) => [g.lon, g.lat]) } })),
  }), [trip]);
  const tripPoints = useMemo(() => JSON.stringify({
    type: "FeatureCollection",
    features: (trip?.points ?? []).map((pt) => ({ type: "Feature", properties: { kind: pt.kind, name: pt.name }, geometry: { type: "Point", coordinates: [pt.position.lon, pt.position.lat] } })),
  }), [trip]);
  /** Tráfico: el último tramo que recorrió cada bus, con su velocidad. Solo se calcula con la capa encendida y cuando llega un lote nuevo. */
  const version = transit.version;
  const trafficJson = useMemo(() => JSON.stringify({
    type: "FeatureCollection",
    features: showTraffic && active ? trafficSegments(transit, nowMs() / 1000).map((x) => ({ type: "Feature", properties: { b: trafficBand(x.speed) }, geometry: { type: "LineString", coordinates: (x.line ?? [x.a, x.b]).map((g) => [g.lon, g.lat]) } })) : [],
  }), [showTraffic, active, version]);
  /** Color de cada línea de la troncal (A, B, C…) para los bordes de las estaciones. */
  const lineColor = (fallback: string): unknown => ["match", ["get", "l"], ...Object.entries(TRUNK_LINES).flatMap(([k, v]) => [k, c.dark ? v.dark : v.light]), fallback];
  /** Sobre los colores claros (amarillo de Suba, beige de la 26, rosado del Eje Ambiental) la letra va oscura para que se lea. */
  const letterColor: unknown = ["match", ["get", "l"], ["C", "K", "J"], "#1c1c1e", c.dark ? "#0b0b0d" : "#ffffff"];
  const nameColor = c.dark ? "#f4f4f5" : "#1c1c1e", nameHalo = c.dark ? "#0b0b0d" : "#ffffff";
  const isPortal: unknown = ["==", ["get", "portal"], true];

  // el mapa recibe texto ya serializado: las capas fijas no se vuelven a convertir en cada actualización de los buses
  const networkJson = useMemo(() => JSON.stringify(network), [network]);
  const stationsJson = useMemo(() => JSON.stringify(stations), [stations]);
  const lineJson = useMemo(() => JSON.stringify(line), [line]);
  const stopsJson = useMemo(() => JSON.stringify(stops), [stops]);

  const markJson = useMemo(() => JSON.stringify({ type: "FeatureCollection", features: (marks ?? []).map((m) => ({ type: "Feature", geometry: { type: "Point", coordinates: [m.lon, m.lat] }, properties: { id: m.id } })) }), [marks]);
  const focusJson = useMemo(() => {
    const at = focusStopId ? transit.stopById(focusStopId)?.position : undefined;
    return JSON.stringify({ type: "FeatureCollection", features: at ? [{ type: "Feature", geometry: { type: "Point", coordinates: [at.lon, at.lat] }, properties: {} }] : [] });
  }, [focusStopId, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps

  // mientras se acerca o se aleja con los dedos (no solo al soltar): si no, al alejar se veía el mapa inclinado con los buses ya planos.
  // `user`: lo movió la persona (no la cámara al inclinarse): eso decide siempre; lo demás no, justo después de inclinar o enderezar
  const decideDeep = (zoom: number, user: boolean) => {
    if (Math.abs(zoom - deepZoom.current) >= 0.05 && (user || Date.now() >= deepLock.current)) { deepZoom.current = zoom; deepNow.current = deep3d(deepNow.current, zoom); setDeep(deepNow.current); }
  };
  /** Inclina o endereza la cámara sin moverla ni acercarla o alejarla (en iPhone hay que compensar: ver `zoomKeepingTilt`). */
  const tiltTo = (pitch: number, ms: number) => {
    const duration = reduceMotion ? 0 : ms;
    tiltUntil.current = Date.now() + duration;
    const zoom = Platform.OS === "ios" ? zoomKeepingTilt(zoomRef.current, pitchRef.current, pitch) : zoomRef.current;
    camera.current?.easeTo({ center: lastCenter.current, zoom, pitch, duration, easing: "ease" });      // sin «easing», Android salta
  };
  const onRegionMoving = useCallback((e: { nativeEvent: { zoom: number; pitch?: number; center?: [number, number]; userInteraction?: boolean; bearing?: number } }) => {
    const { zoom, pitch, center, userInteraction, bearing } = e.nativeEvent;
    zoomRef.current = zoom; pitchRef.current = pitch ?? pitchRef.current;
    if (center && Number.isFinite(center[0]) && Number.isFinite(center[1])) lastCenter.current = [center[0], center[1]];
    onCamera?.({ lat: lastCenter.current[1], lon: lastCenter.current[0], zoom, bearing: bearing ?? 0, pitch: pitchRef.current });
    if (!want3d) return;
    // volando a un sitio (tu ubicación, una parada) se decide al llegar: enderezar el mapa a mitad del vuelo lo cancelaba y no llegaba
    if (userInteraction !== true && Date.now() < flyUntil.current) return;
    decideDeep(zoom, userInteraction !== false);
  }, [onCamera, want3d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const view3dNow = useRef(view3d);
  view3dNow.current = view3d;
  const onRegion = useCallback((e: { nativeEvent: { bounds: [number, number, number, number]; zoom: number; bearing?: number; center?: [number, number]; pitch?: number; userInteraction?: boolean } }) => {
    const { bounds, zoom, bearing, center, pitch, userInteraction } = e.nativeEvent;
    setView({ west: bounds[0], south: bounds[1], east: bounds[2], north: bounds[3], zoom, bearing: bearing ?? 0, pitch: pitch ?? 0 });
    // 3D o plano según el acercamiento, pero solo cuando el acercamiento cambió de verdad y no justo después de inclinar o enderezar:
    // el movimiento de la propia cámara al cambiar de 3D a plano no debe volver a decidir (se quedaba cambiando de 3D a 2D sin parar)
    decideDeep(zoom, !!userInteraction);
    // con el mapa inclinado el recuadro visible se alarga hacia el horizonte: el centro de verdad es el de la cámara
    lastCenter.current = center && Number.isFinite(center[0]) && Number.isFinite(center[1]) ? [center[0], center[1]] : [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
    zoomRef.current = zoom; pitchRef.current = pitch ?? 0;
    // la orden de enderezar (o inclinar) que llega a mitad de un pellizco la cancela el propio gesto, y el mapa se quedaba inclinado con
    // los buses planos (captura del dueño, 2026-12-22): al soltar, si la inclinación no cuadra con lo que toca, se corrige
    const tilt = pitch ?? 0;
    if (!view3dNow.current && tilt > 1) tiltTo(0, 450);
    else if (view3dNow.current && tilt < 1 && !userInteraction) tiltTo(PITCH_3D, 450);
    if (!compact) { lastView.center = lastCenter.current; lastView.zoom = zoom; lastView.pitch = pitch ?? 0; }
    onView?.({ lat: lastCenter.current[1], lon: lastCenter.current[0], zoom, bearing: bearing ?? 0, pitch: tilt, deep: deepNow.current });
  }, [onView, reduceMotion]);   // eslint-disable-line react-hooks/exhaustive-deps

  // 3D: se inclina o se endereza la cámara sin moverla de sitio (el primer render ya sale con la inclinación guardada)
  const was3d = useRef(view3d);
  useEffect(() => {
    if (was3d.current === view3d) return;
    was3d.current = view3d;
    deepLock.current = Date.now() + 1500;
    tiltTo(view3d ? PITCH_3D : 0, 650);
  }, [view3d]);   // eslint-disable-line react-hooks/exhaustive-deps

  const startPitch = view3d ? (lastView.pitch > 1 ? lastView.pitch : PITCH_3D) : 0;
  return (
    <Map ref={mapRef} key={c.dark ? "oscuro" : "claro"} style={StyleSheet.absoluteFill} mapStyle={c.dark ? MAP_STYLE.dark : MAP_STYLE.light} logo={false} attribution attributionPosition={attributionPosition} compass={false} touchPitch={view3d} onRegionWillChange={onMoveStart} onRegionDidChange={onRegion} onRegionIsChanging={want3d || onCamera ? onRegionMoving : undefined} onPress={onEmpty ? (e) => { if (!("features" in e.nativeEvent)) onEmpty(); } : undefined} onDidFinishLoadingMap={() => undefined}>
      <Camera ref={camera} initialViewState={compact ? { center: BOGOTA, zoom: 11.6 } : { center: lastView.center, zoom: Platform.OS === "ios" ? zoomKeepingTilt(lastView.zoom, 0, startPitch) : lastView.zoom, pitch: startPitch }} minZoom={9} maxZoom={19} />
      {/* vista 3D: edificios con volumen. Siempre montadas (no se agregan ni quitan capas en caliente): se
          muestran u ocultan con `visibility`. Van debajo de los nombres de calles del mapa base y de todo lo de TransMi LIVE. */}
      <Layer id="edificios-3d" type="fill-extrusion" source="openmaptiles" source-layer="building" minzoom={BUILD_MIN_Z} beforeId={c.dark ? "highway_name_other" : "highway-name-path"} filter={BUILDINGS_3D_FILTER as never}
        {...sp({ visibility: view3d && !idecaReady ? "visible" : "none", fillExtrusionColor: c.dark ? "#353943" : "#dcd7cc",
          fillExtrusionHeight: ["interpolate", ["linear"], ["zoom"], BUILD_MIN_Z, 0, BUILD_MIN_Z + 0.6, ["coalesce", ["get", "render_height"], 6]],
          fillExtrusionBase: ["interpolate", ["linear"], ["zoom"], BUILD_MIN_Z, 0, BUILD_MIN_Z + 0.6, ["coalesce", ["get", "render_min_height"], 0]],
          fillExtrusionOpacity: c.dark ? 0.8 : 0.72, fillExtrusionVerticalGradient: true })} />
      {/* edificios de Catastro (Bogotá), con su altura real: reemplazan a los del mapa base cuando están publicados */}
      <GeoJSONSource id="edificios-bogota" data={ideca.json}>
        <Layer id="edificios-bogota" type="fill-extrusion" minzoom={BUILDINGS_IDECA_MIN_ZOOM} beforeId={c.dark ? "highway_name_other" : "highway-name-path"}
          {...sp({ visibility: view3d ? "visible" : "none", fillExtrusionColor: buildingColorExpression(c.dark) as never, fillExtrusionBase: ["get", "b"], fillExtrusionHeight: ["get", "h"], fillExtrusionOpacity: 0.85, fillExtrusionVerticalGradient: true })} />
      </GeoJSONSource>
      {/* árboles (tronco y copa de nube con rebanadas de esferas), con los edificios: debajo de los nombres de calles y de todo lo de TransMi LIVE */}
      <GeoJSONSource id="arboles-3d" data={trees3dJson}>
        <Layer id="arboles-3d" type="fill-extrusion" minzoom={TREE_3D_MIN_ZOOM} beforeId={c.dark ? "highway_name_other" : "highway-name-path"}
          {...sp({ visibility: view3d ? "visible" : "none", fillExtrusionColor: ["get", "c"], fillExtrusionBase: ["get", "b"], fillExtrusionHeight: ["get", "h"], fillExtrusionOpacity: 1, fillExtrusionVerticalGradient: true })} />
      </GeoJSONSource>
      <Images images={BUS_SPRITES} />
      {/* debajo de tu punto, el haz que muestra hacia dónde apunta el teléfono (como en la web) */}
      <HeadingCone active={active} />
      <UserLocation />

      <GeoJSONSource id="network" data={networkJson}>
        <Layer id="network-line" type="line" beforeId={UNDER_3D} {...sp({ lineColor: lineColor(c.dark ? "#ff5a5e" : "#e30613") as never, lineOpacity: showTraffic ? 0.25 : 0.7, lineWidth: ["interpolate", ["linear"], ["zoom"], 10, 1.2, 14, 3, 17, 6], lineCap: "round", lineJoin: "round" })} />
      </GeoJSONSource>
      <TrafficLayer json={trafficJson} show={showTraffic} moving={showTraffic && active && !calm && (view?.zoom ?? 0) >= 12.5} dark={c.dark} />
      <GeoJSONSource id="stations" data={stationsJson} onPress={(e) => { const id = e.nativeEvent.features[0]?.properties?.stop as string | undefined; if (id) onStop?.(id); }}>
        {/* cada estación es una ficha del color de su línea con su letra; los portales, más grandes y visibles desde más lejos */}
        <Layer id="portal-dot" type="circle" minzoom={10.5} maxzoom={14.5} filter={isPortal as never} {...sp({ circleRadius: ["interpolate", ["linear"], ["zoom"], 10.5, 6, 14.5, 11], circleColor: lineColor("#e11d2e") as never, circleStrokeColor: nameHalo, circleStrokeWidth: 2 })} />
        <Layer id="station-dot" type="circle" minzoom={11.8} maxzoom={14.5} filter={["!", isPortal] as never} {...sp({ circleRadius: ["interpolate", ["linear"], ["zoom"], 11.8, 4, 14.5, 8], circleColor: lineColor("#e11d2e") as never, circleStrokeColor: nameHalo, circleStrokeWidth: 1.8 })} />
        <Layer id="station-letter" type="symbol" minzoom={12.6} maxzoom={14.5} {...sp({ textField: ["get", "letter"], textFont: ["Noto Sans Bold"], textSize: ["case", ["get", "portal"], 12, 10], textAllowOverlap: true, textIgnorePlacement: true, textColor: letterColor as never })} />
        <Layer id="portal-label" type="symbol" minzoom={10.5} filter={isPortal as never} {...sp({ textOpacity: tagged ? ["step", ["zoom"], 1, STATION_TAG_ZOOM, 0] : 1, textAllowOverlap: true, textField: ["get", "title"], textFont: ["Noto Sans Bold"], textSize: ["interpolate", ["linear"], ["zoom"], 10.5, 11.5, 14.5, 15], textVariableAnchor: ["top", "bottom", "left", "right"], textRadialOffset: 1.15, textJustify: "auto", textMaxWidth: 8, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 2.2 })} />
        <Layer id="station-label" type="symbol" minzoom={12.6} maxzoom={14.5} filter={["!", isPortal] as never} {...sp({ textField: ["get", "title"], textFont: ["Noto Sans Bold"], textSize: ["interpolate", ["linear"], ["zoom"], 12.6, 11, 14.5, 13.5], textVariableAnchor: ["top", "bottom", "left", "right"], textRadialOffset: 1.05, textJustify: "auto", textMaxWidth: 8, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 2 })} />
      </GeoJSONSource>
      {/* TransMiCable: siempre montado (agregar capas en caliente cierra la app) */}
      <GeoJSONSource id="cable-line" data={cable.lines}>
        <Layer id="cable-line" type="line" beforeId={UNDER_3D} {...sp({ lineColor: c.dark ? "#e8e8ed" : "#1c1c1e", lineOpacity: 0.9, lineWidth: ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 3, 17, 5], lineDasharray: [2, 1.2], lineCap: "butt", lineJoin: "round" })} />
      </GeoJSONSource>
      {/* TransMiCable que aún no viene en los datos oficiales (San Cristóbal): tenue hasta que abre; siempre montado */}
      <GeoJSONSource id="cable-upcoming-line" data={upcoming.lines as never}>
        <Layer id="cable-upcoming-line" type="line" beforeId={UNDER_3D} {...sp({ lineColor: c.dark ? "#e8e8ed" : "#1c1c1e", lineOpacity: ["get", "op"], lineWidth: ["interpolate", ["linear"], ["zoom"], 10, 1.5, 14, 3, 17, 5], lineDasharray: [2, 1.2], lineCap: "butt", lineJoin: "round" })} />
      </GeoJSONSource>
      <GeoJSONSource id="cable-upcoming-stations" data={upcoming.stations as never} onPress={(e) => { const p = e.nativeEvent.features[0]?.properties; if (p?.name) Alert.alert(`${String(p.line)}: ${String(p.name)}`, String(p.note)); }}>
        <Layer id="cable-upcoming-station" type="symbol" minzoom={11} {...sp({ iconImage: "cabina", iconSize: ["interpolate", ["linear"], ["zoom"], 11, 0.18, 15, 0.3], iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true, iconOpacity: ["get", "op"], textField: ["step", ["zoom"], "", 12.5, ["concat", ["get", "name"], "\n", ["get", "tag"]]], textFont: ["Noto Sans Regular"], textSize: 11.5, textOffset: [0, 1.6], textAnchor: "top", textOptional: true, textColor: c.dark ? "#b4b4bb" : "#6c6c70", textHaloColor: nameHalo, textHaloWidth: 2 })} />
      </GeoJSONSource>
      <GeoJSONSource id="cable-cabins" data={cabins} onPress={(e) => { const f = e.nativeEvent.features[0]?.properties?.from; if (typeof f === "number") onCabin(f); }}>
        <Layer id="cable-cabin" type="symbol" minzoom={12.5} {...sp({ iconImage: "cabina", iconSize: ["interpolate", ["linear"], ["zoom"], 12.5, 0.14, 15, 0.22, 18, 0.34], iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true, iconOpacity: 0.72 })} />
      </GeoJSONSource>
      <GeoJSONSource id="cable-stations" data={cable.stops} onPress={(e) => { const id = e.nativeEvent.features[0]?.properties?.id as string | undefined; if (id) onStop?.(id); }}>
        <Layer id="cable-station" type="symbol" minzoom={11} {...sp({ iconImage: "cabina", iconSize: ["interpolate", ["linear"], ["zoom"], 11, 0.2, 14, 0.25, 16, 0.32, 18, 0.45], iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true, textField: ["step", ["zoom"], "", 13, ["get", "name"]], textFont: ["Noto Sans Regular"], textSize: 12, textOffset: [0, 1.8], textAnchor: "top", textOptional: true, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 2 })} />
      </GeoJSONSource>
      {(
        <GeoJSONSource id="route-line" data={lineJson}>
          <Layer id="route-line-casing" type="line" beforeId={UNDER_3D} {...sp({ lineColor: "#ffffff", lineWidth: 9, lineCap: "round", lineJoin: "round" })} />
          <Layer id="route-line-fill" type="line" beforeId={UNDER_3D} {...sp({ lineColor: "#e11d2e", lineWidth: 5, lineCap: "round", lineJoin: "round" })} />
        </GeoJSONSource>
      )}
      {/* siempre montada (agregar capas en caliente cierra la app): vacía si la ruta no tiene avisos */}
      <GeoJSONSource id="alert-lines" data={alertLinesJson}>
        <Layer id="alert-line-casing" type="line" beforeId={UNDER_3D} {...sp({ lineColor: "#ffffff", lineWidth: 10, lineCap: "round", lineJoin: "round" })} />
        <Layer id="alert-line" type="line" beforeId={UNDER_3D} {...sp({ lineColor: "#f59e0b", lineWidth: 6, lineDasharray: [1.4, 1], lineCap: "butt", lineJoin: "round" })} />
        <Layer id="alert-line-label" type="symbol" minzoom={12} {...sp({ symbolPlacement: "line", textField: ["get", "tag"], textFont: ["Noto Sans Bold"], textSize: 12, textColor: "#92400e", textHaloColor: "#ffffff", textHaloWidth: 2, textOffset: [0, -1.1] })} />
      </GeoJSONSource>


      {(
        <>
          <GeoJSONSource id="station-bases" data={stationGeo.bases} onPress={(e) => { const ids = (e.nativeEvent.features[0]?.properties?.all as string | undefined)?.split(",")[0]; if (ids) onStop?.(ids); }}>
            <Layer id="station-base-fill" type="fill" minzoom={14.5} {...sp({ visibility: showStations ? "visible" : "none", fillColor: c.dark ? "#2b2e36" : "#dde2ea", fillOpacity: view3d ? flat3d(0.9) : ["interpolate", ["linear"], ["zoom"], 14.5, 0.9, 17, 0.8] })} />
            <Layer id="station-base-line" type="line" minzoom={14.5} {...sp({ visibility: showStations ? "visible" : "none", lineColor: lineColor("#a9b2c1") as never, lineWidth: ["interpolate", ["linear"], ["zoom"], 14.5, 1.4, 18, 2.6], lineOpacity: flat3d(1) })} />
          </GeoJSONSource>
          <GeoJSONSource id="station-links" data={stationGeo.links}>
            <Layer id="station-links-fill" type="fill" minzoom={15.6} {...sp({ visibility: showStations ? "visible" : "none", fillColor: c.dark ? "#3a3e48" : "#c4ccd9", fillOpacity: flat3d(1) })} />
            <Layer id="station-links-line" type="line" minzoom={15.6} {...sp({ visibility: showStations ? "visible" : "none", lineColor: lineColor("#6f7a8d") as never, lineWidth: 1, lineOpacity: flat3d(0.75) })} />
          </GeoJSONSource>
          <GeoJSONSource id="station-capsules" data={stationGeo.capsules} onPress={(e) => { const ids = (e.nativeEvent.features[0]?.properties?.ids as string | undefined)?.split(",")[0]; if (ids) onStop?.(ids); }}>
            <Layer id="station-capsule-fill" type="fill" minzoom={15.6} {...sp({ visibility: showStations ? "visible" : "none", fillColor: c.dark ? "#4a4f5a" : "#ffffff", fillOpacity: flat3d(0.98) })} />
            <Layer id="station-capsule-line" type="line" minzoom={15.6} {...sp({ visibility: showStations ? "visible" : "none", lineColor: lineColor("#6f7a8d") as never, lineWidth: 1.8, lineOpacity: flat3d(1) })} />
          </GeoJSONSource>
          <GeoJSONSource id="station-doors" data={stationGeo.doors}>
            <Layer id="station-doors-line" type="line" minzoom={17} {...sp({ visibility: showStations ? "visible" : "none", lineColor: "#6f7a8d", lineWidth: 1, lineOpacity: flat3d(0.55) })} />
          </GeoJSONSource>
          {/* vista 3D: vidrio translúcido (capa aparte, porque la opacidad no cambia por pieza) y plataforma y techos opacos */}
          <GeoJSONSource id="stations-3d" data={stations3dJson}>
            <Layer id="stations-3d" type="fill-extrusion" minzoom={STATION_3D_MIN_ZOOM} filter={["!", ["has", "g"]] as never} {...sp({ visibility: view3d && showStations ? "visible" : "none", fillExtrusionColor: ["get", "c"], fillExtrusionBase: ["get", "b"], fillExtrusionHeight: ["get", "h"], fillExtrusionOpacity: 0.95 })} />
            <Layer id="stations-3d-glass" type="fill-extrusion" minzoom={STATION_3D_MIN_ZOOM} filter={["has", "g"] as never} {...sp({ visibility: view3d && showStations ? "visible" : "none", fillExtrusionColor: ["get", "c"], fillExtrusionBase: ["get", "b"], fillExtrusionHeight: ["get", "h"], fillExtrusionOpacity: 0.45, fillExtrusionVerticalGradient: false })} />
          </GeoJSONSource>
          <GeoJSONSource id="station-labels" data={stationGeo.labels}>
            <Layer id="station-wagon-labels" type="symbol" minzoom={16.3} {...sp({ visibility: showStations ? "visible" : "none", textField: ["step", ["zoom"], ["get", "text"], 17.3, ["concat", "Vagón ", ["get", "text"]]], textFont: ["Noto Sans Regular"], textSize: ["interpolate", ["linear"], ["zoom"], 16.3, 10, 18.5, 13], textAllowOverlap: true, textIgnorePlacement: true, textColor: c.dark ? "#f4f4f5" : "#1c1c1e" })} />
          </GeoJSONSource>
          <GeoJSONSource id="station-chips" data={stationGeo.chips}>
            <Layer id="station-chip-labels" type="symbol" minzoom={14.5} filter={["!=", ["get", "terminal"], true] as never} {...sp({ visibility: showStations && !tagged ? "visible" : "none", textField: ["get", "title"], textFont: ["Noto Sans Bold"], textSize: ["interpolate", ["linear"], ["zoom"], 14.5, 13, 18, 17], textAnchor: "bottom", textOffset: [0, -0.5], textMaxWidth: 12, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 2.4 })} />
          </GeoJSONSource>
        </>
      )}
      {(
        <GeoJSONSource id="semaforos" data={signalsJson} onPress={(e) => { if (!useTestsMode.getState().on) return; const pr = e.nativeEvent.features[0]?.properties; if (pr?.title) Alert.alert(String(pr.title), String(pr.text ?? "")); }}>
          <Layer id="semaforos-dots" type="circle" minzoom={13.2} maxzoom={15.4} {...sp({ visibility: showSignals ? "visible" : "none", circleRadius: ["interpolate", ["linear"], ["zoom"], 13.2, 1.6, 15.4, 3.2], circleColor: "#e8503f", circleStrokeColor: "#ffffff", circleStrokeWidth: 1 })} />
          <Layer id="semaforos-labels" type="symbol" minzoom={17.2} {...sp({ visibility: showSignals ? "visible" : "none", textField: ["get", "dir"], textFont: ["Noto Sans Regular"], textSize: 10.5, textOffset: [0, 1.35], textAnchor: "top", textOptional: true, textColor: c.dark ? "#b4b4bb" : "#6c6c70", textHaloColor: c.dark ? "#0b0b0d" : "#eef0f3", textHaloWidth: 1.2 })} />
        </GeoJSONSource>
      )}
      <GeoJSONSource id="semaforos-cerca" data={nearSignalsJson} onPress={(e) => { if (!useTestsMode.getState().on) return; const pr = e.nativeEvent.features[0]?.properties; if (pr?.title) Alert.alert(String(pr.title), String(pr.text ?? "")); }}>
        <Layer id="semaforos-icons" type="symbol" minzoom={15.4} {...sp({ visibility: showSignals ? "visible" : "none", iconImage: "semaforo", iconSize: ["interpolate", ["linear"], ["zoom"], 15.4, 0.2, 18, 0.36], iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true, iconOpacity: view3d ? ["step", ["zoom"], 1, SIGNAL_3D_MIN_ZOOM, 0] : 1 })} />
      </GeoJSONSource>
      <GeoJSONSource id="semaforos-3d" data={signals3dJson}>
        <Layer id="semaforos-3d" type="fill-extrusion" minzoom={SIGNAL_3D_MIN_ZOOM} {...sp({ visibility: view3d && showSignals ? "visible" : "none", fillExtrusionColor: ["get", "c"], fillExtrusionBase: ["get", "b"], fillExtrusionHeight: ["get", "h"], fillExtrusionOpacity: 0.95 })} />
      </GeoJSONSource>
      {/* solo en modo de pruebas: la luz de los semáforos medidos (siempre montada, vacía si no). El reflejo mide ~44 m en la calzada, sea cual sea el acercamiento */}
      <GeoJSONSource id="signal-live" data={liveSignalsJson}>
        <Layer id="signal-ground" type="symbol" beforeId={UNDER_3D} minzoom={15} filter={["==", ["get", "k"], "calzada"] as never} {...sp({ iconImage: ["concat", "calzada-", ["get", "c"]], iconSize: ["interpolate", ["exponential", 2], ["zoom"], 15, 0.117, 16.5, 0.19, 21, 3.72], iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconPitchAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true, iconOpacity: ["get", "o"] })} />
        <Layer id="signal-live-dot" type="circle" minzoom={13.2} maxzoom={15.4} filter={["!=", ["get", "k"], "calzada"] as never} {...sp({ circleRadius: ["interpolate", ["linear"], ["zoom"], 13.2, 3, 15.4, 5], circleColor: ["match", ["get", "c"], "g", SIGNAL_LIGHT_COLOR.g, "y", SIGNAL_LIGHT_COLOR.y, SIGNAL_LIGHT_COLOR.r], circleOpacity: ["get", "o"], circleStrokeColor: "#ffffff", circleStrokeWidth: 1.5, circleStrokeOpacity: ["get", "o"] })} />
        <Layer id="signal-lamp" type="symbol" minzoom={15.4} filter={["!=", ["get", "k"], "calzada"] as never} {...sp({ iconImage: ["concat", ["get", "k"], "-", ["get", "c"]], iconSize: ["interpolate", ["linear"], ["zoom"], 15.4, 0.2, 18, 0.36], iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true, iconOpacity: view3d ? ["step", ["zoom"], ["get", "o"], SIGNAL_3D_MIN_ZOOM, 0] : ["get", "o"] })} />
      </GeoJSONSource>
      <GeoJSONSource id="focus-stop" data={focusJson}>
        <Layer id="focus-stop-halo" type="circle" {...sp({ circleRadius: 20, circleColor: "#e11d2e", circleOpacity: 0.18 })} />
        <Layer id="focus-stop-dot" type="circle" {...sp({ circleRadius: 8, circleColor: "#e11d2e", circleStrokeColor: "#ffffff", circleStrokeWidth: 3 })} />
      </GeoJSONSource>
      <GeoJSONSource id="stops" data={stopsJson} onPress={(e) => { const id = nearestPressed(e.nativeEvent); if (id) onStop?.(id); }}>
        <Layer id="stops-hit" type="circle" {...sp({ circleRadius: ["match", ["get", "p"], 1, 22, 16], circleColor: "#000000", circleOpacity: 0.01 })} />
        <Layer id="stops-sign" type="symbol" filter={["==", ["get", "p"], 2] as never} {...sp({ iconImage: "paradero", iconSize: ["interpolate", ["linear"], ["zoom"], STOP_ZOOM, 0.13, SIGN_DETAIL_ZOOM, 0.2, 17.5, 0.25], iconAllowOverlap: true, iconIgnorePlacement: true })} />
        <Layer id="stops-dot" type="circle" filter={["!=", ["get", "p"], 2] as never} {...sp({ circleRadius: ["match", ["get", "p"], 1, 7.5, 5.5], circleColor: "#ffffff", circleStrokeColor: c.dark ? "#d4d4d8" : "#3f3f46", circleStrokeWidth: ["match", ["get", "p"], 1, 3, 2] })} />
        <Layer id="stops-tag" type="symbol" filter={["==", ["get", "p"], 1] as never} {...sp({ textField: ["get", "tag"], textFont: ["Noto Sans Bold"], textSize: 12, textVariableAnchor: ["left", "right", "top", "bottom"], textRadialOffset: 1.1, textJustify: "auto", textMaxWidth: 12, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 2 })} />
      </GeoJSONSource>

      {/* nombre y rutas de los paraderos: una capa por puesto en la fila, corrida con un valor fijo (así no hay que mandarle al mapa nativo
          desplazamientos calculados, que no se pueden comprobar aquí). El corrimiento va anclado a la pantalla («viewport»): por defecto gira con
          el mapa y los letreros se desarmaban (captura del dueño, 2026-12-29). Siempre montadas; vacías de lejos */}
      <GeoJSONSource id="stop-signs" data={signsJson} onPress={(e) => { const id = nearestPressed(e.nativeEvent); if (id) onStop?.(id); }}>
        <Layer id="stop-sign-name" type="symbol" filter={["has", "name"] as never} {...sp({ textField: ["get", "name"], textFont: ["Noto Sans Bold"], textSize: 12, textMaxWidth: 40, textTranslate: [0, SIGN.nameY], textTranslateAnchor: "viewport", textAllowOverlap: true, textIgnorePlacement: true, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 1.8 })} />
        {BADGE_SLOTS.map((k) => (
          <Layer key={k} id={`stop-sign-route-${k + 3}`} type="symbol" filter={["==", ["get", "k"], k] as never}
            {...sp({ iconImage: ["get", "img"], iconSize: 0.25, iconTranslate: [(k * SIGN.pitch) / 2, SIGN.badgeY], iconTranslateAnchor: "viewport", iconAllowOverlap: true, iconIgnorePlacement: true,
              textField: ["get", "t"], textFont: ["Noto Sans Bold"], textSize: 10.5, textMaxWidth: 40, textTranslate: [(k * SIGN.pitch) / 2, SIGN.badgeY], textTranslateAnchor: "viewport", textAllowOverlap: true, textIgnorePlacement: true, textColor: "#ffffff" })} />
        ))}
      </GeoJSONSource>

      {/* las estaciones y portales con burbuja, bajo su punta (siempre montada, vacía si no hay) */}
      <GeoJSONSource id="station-mark" data={markJson} onPress={(e) => { const id = nearestPressed(e.nativeEvent); if (id) onMark?.(id); }}>
        <Layer id="station-mark" type="symbol" {...sp({ iconImage: "estacion", iconSize: 0.25, iconAllowOverlap: true, iconIgnorePlacement: true })} />
      </GeoJSONSource>

      <GeoJSONSource id="trip-lines" data={tripLines}>
        <Layer id="trip-casing" type="line" beforeId={UNDER_3D} filter={["==", ["get", "kind"], "ride"] as never} {...sp({ lineColor: c.dark ? "#0b0b0d" : "#ffffff", lineWidth: 9, lineCap: "round", lineJoin: "round" })} />
        <Layer id="trip-ride" type="line" beforeId={UNDER_3D} filter={["==", ["get", "kind"], "ride"] as never} {...sp({ lineColor: ["get", "color"], lineWidth: 5.5, lineCap: "round", lineJoin: "round" })} />
        <Layer id="trip-walk" type="line" beforeId={UNDER_3D} filter={["==", ["get", "kind"], "walk"] as never} {...sp({ lineColor: c.dark ? "#c3c8d2" : "#4a4e57", lineWidth: 3.5, lineDasharray: [0.2, 1.8], lineCap: "round", lineJoin: "round" })} />
      </GeoJSONSource>
      <GeoJSONSource id="trip-points" data={tripPoints}>
        <Layer id="trip-dot" type="circle" {...sp({ circleRadius: ["match", ["get", "kind"], "dest", 8, "origin", 6, 6.5], circleColor: ["match", ["get", "kind"], "dest", "#e11d2e", "origin", "#3b82f6", "#ffffff"], circleStrokeColor: ["match", ["get", "kind"], "dest", "#ffffff", "origin", "#ffffff", "#1c1c1e"], circleStrokeWidth: 2.5 })} />
        <Layer id="trip-label" type="symbol" minzoom={12.5} {...sp({ textField: ["get", "name"], textFont: ["Noto Sans Bold"], textSize: 12, textVariableAnchor: ["top", "bottom", "left", "right"], textRadialOffset: 1.1, textJustify: "auto", textMaxWidth: 10, textColor: nameColor, textHaloColor: nameHalo, textHaloWidth: 2 })} />
      </GeoJSONSource>
      <BusLayer view={view} system={system} routeId={routeId} routeIds={onlyRoutes} active={active} calm={calm} highlightIds={highlightIds} dark={c.dark} view3d={view3d} onBus={onBus} />
      {children}
    </Map>
  );
});

/** De lo que quedó bajo el dedo, la parada más cercana al toque (no la primera de la lista: en un portal hay varias plataformas juntas y
 *  se abría cualquiera de ellas). */
function nearestPressed(ev: { features: { geometry: unknown; properties?: Record<string, unknown> | null }[]; lngLat?: readonly number[] }): string | undefined {
  const [lon, lat] = ev.lngLat ?? [];
  let best: string | undefined, bd = Infinity;
  for (const f of ev.features) {
    const id = f.properties?.id;
    if (typeof id !== "string") continue;
    const c = (f.geometry as { type?: string; coordinates?: number[] } | null)?.coordinates;
    const d = c && lon != null && lat != null ? Math.hypot((c[0]! - lon) * Math.cos((lat * Math.PI) / 180), c[1]! - lat) : Infinity;
    if (best === undefined || d < bd) { best = id; bd = d; }
  }
  return best;
}

/** Las líneas planas (red, cable, ruta, avisos, viaje, tráfico) van justo debajo de los edificios: en 3D los edificios, árboles y estaciones
 *  las tapan (antes se pintaban encima de los árboles) y los nombres de calles quedan arriba. Orden fijo: en la app no se mueven capas
 *  con el mapa abierto (puede cerrarla). */
const UNDER_3D = "edificios-3d";
const EMPTY_FC = JSON.stringify({ type: "FeatureCollection", features: [] });
/** Los buses, aparte del resto del mapa: se recalculan muchas veces por segundo y así solo se repinta esta capa (no las estaciones, la red ni los semáforos).
 *  Los estilos de las capas se crean una sola vez: en cada tanda lo único que cambia son los datos. */
const BusLayer = memo(function BusLayer({ view, system, routeId, routeIds = null, active, calm, highlightIds, dark, view3d = false, onBus }: { view: Viewport | null; system: ServiceGroup | null; routeId: string | null; routeIds?: readonly string[] | null; active: boolean; calm: boolean; highlightIds: string[]; dark: boolean; view3d?: boolean; onBus?: (id: string) => void }) {
  const { reduceMotion } = useAccessibility();
  const solid = view3d && !!view && view.zoom >= BUS_3D_MIN_ZOOM - 0.5;
  // con volumen cada tanda pesa mucho más que plana: ~8 veces por segundo se sigue viendo fluido y no ahoga a un teléfono modesto
  const buses = useBusFeatures(view, { system, routeId, routeIds, enabled: active, everyMs: calm ? 2000 : reduceMotion ? 250 : solid ? 125 : 0, keepIds: highlightIds });
  const rideBusId = useRide((r) => r.busId);
  // vista 3D de cerca: cada bus con volumen (carrocería, vidrios, techo; la troncal con fuelle), armado con la misma cuenta que la web.
  // Solo los de la pantalla y solo desde un poco antes del zoom en que se ven; la capa está siempre montada.
  const vol = useMemo((): { json: string; ids: Set<string> } => {
    const none = { json: EMPTY_FC, ids: new Set<string>() };
    if (!view3d || !view) return none;
    // el bus en el que vas o que sigues siempre lleva su volumen: con la cámara siguiéndolo, `view` (que llega cuando el mapa termina de
    // moverse) se queda atrás y a veces decía un zoom más lejano que el real; el bus plano ya se había ocultado y el de volumen no salía
    const keep = new Set(highlightIds);
    if (rideBusId) keep.add(rideBusId);      // también sin parada de bajada marcada
    const px = (view.east - view.west) * 0.15, py = (view.north - view.south) * 0.15;      // margen: buses que entran a la pantalla entre un movimiento y otro
    const inView = buses.features.filter((f) => {
      if (f.properties?.sprite === "cabina") return false;      // la cabina del cable se queda plana (no es un bus de 12 m)
      if (keep.has(String(f.properties?.id))) return true;
      if (!solid) return false;
      const [lon, lat] = f.geometry.coordinates as [number, number]; return lon > view.west - px && lon < view.east + px && lat > view.south - py && lat < view.north + py;
    });
    if (!inView.length) return none;
    return { ids: new Set(inView.map((f) => String(f.properties?.id))), json: JSON.stringify(busVolumes(inView.map((f) => {
      const p = f.properties ?? {}, [lon, lat] = f.geometry.coordinates as [number, number];
      return { id: String(p.id), lon, lat, heading: typeof p.rot === "number" ? p.rot : null, color: String(p.color), roof: typeof p.roof === "string" && p.roof ? p.roof : undefined, long: String(p.sprite).endsWith("-l"), stale: typeof p.o === "number" && p.o < 1 };
    }), { dark, detail: inView.length <= BUS_3D_DETAIL_MAX })) };
  }, [solid, view3d, buses, dark, highlightIds.join(","), rideBusId]);   // eslint-disable-line react-hooks/exhaustive-deps
  const volumesJson = vol.json;
  // `v` = 1: este bus ya tiene su volumen. El bus plano se oculta de cerca en 3D solo si lo tiene: al acercar con los dedos el zoom cambia
  // en vivo pero los volúmenes se arman al soltar, y antes en ese rato los buses desaparecían
  const json = useMemo(() => JSON.stringify(vol.ids.size ? { ...buses, features: buses.features.map((f) => (vol.ids.has(String(f.properties?.id)) ? { ...f, properties: { ...f.properties, v: 1 } } : f)) } : buses), [buses, vol]);
  const ringKey = highlightIds.join(",");
  const st = useMemo(() => ({
    // el bus que sigues o en el que vas: un halo de su propio color en el piso (resplandor suave + aro con filo blanco), no un círculo
    // rojo fijo. Acostado sobre el mapa: en 3D queda en el suelo, bajo el bus
    glow: sp({ circleRadius: ["interpolate", ["exponential", 2], ["zoom"], 12, 12, 16, 26, 18, 52], circleColor: ["get", "color"], circleBlur: 1, circleOpacity: 0.32, circlePitchAlignment: "map" }),
    ring: sp({ circleRadius: ["interpolate", ["exponential", 2], ["zoom"], 12, 9, 16, 17, 18, 34], circleColor: ["get", "color"], circleOpacity: 0.05, circleStrokeColor: ["get", "color"], circleStrokeWidth: 3, circleStrokeOpacity: 0.95, circlePitchAlignment: "map" }),
    ringEdge: sp({ circleRadius: ["interpolate", ["exponential", 2], ["zoom"], 12, 10.5, 16, 18.5, 18, 35.5], circleOpacity: 0, circleStrokeColor: "#ffffff", circleStrokeWidth: 1.2, circleStrokeOpacity: dark ? 0.55 : 0.9, circlePitchAlignment: "map" }),
    ringFilter: ["in", ["get", "id"], ["literal", highlightIds.length ? highlightIds : ["__ninguno__"]]] as never,
    hit: sp({ circleRadius: 20, circleColor: "#000000", circleOpacity: 0.01 }),
    alert: sp({ circleRadius: ["interpolate", ["linear"], ["zoom"], 13, 4.5, 17, 7], circleColor: "#f59e0b", circleStrokeColor: "#ffffff", circleStrokeWidth: 1.5, circleTranslate: [9, -9], circleTranslateAnchor: "viewport", circleOpacity: ["get", "o"], circleStrokeOpacity: ["get", "o"] }),
    alertMark: sp({ textField: "!", textFont: ["Noto Sans Bold"], textSize: ["interpolate", ["linear"], ["zoom"], 13, 8, 17, 11], textColor: "#ffffff", textTranslate: [9, -9], textTranslateAnchor: "viewport", textAllowOverlap: true, textIgnorePlacement: true, textOpacity: ["get", "o"] }),
    dot: sp({ circleRadius: ["interpolate", ["linear"], ["zoom"], 9, 2.6, 11.8, 4], circleColor: ["get", "color"], circleStrokeColor: "#ffffff", circleStrokeWidth: 1, circleOpacity: ["get", "o"], circleStrokeOpacity: ["get", "o"] }),
    sprite: sp({
      // un bus que dejó de reportar hace rato se ve atenuado: sigue ahí, pero su dato es viejo. En 3D de cerca lo reemplaza el bus con volumen
      iconOpacity: view3d ? ["step", ["zoom"], ["get", "o"], BUS_3D_MIN_ZOOM, ["case", ["==", ["get", "v"], 1], 0, ["get", "o"]]] : ["get", "o"],
      iconImage: ["get", "sprite"], iconSize: ["interpolate", ["linear"], ["zoom"], ...BUS_FLAT_SCALE.flatMap(([z, k]) => [z, k / SPRITE_RATIO])],
      iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconPitchAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true,
    }),
    label: sp({
      textField: ["get", "route"], textFont: ["Noto Sans Regular"], textSize: 11, textOffset: [0, -1.5], textColor: dark ? "#f4f4f5" : "#111827",
      // siempre puesto, como el bus: si compite por espacio con otros textos, MapLibre lo vuelve a ubicar en cada actualización de los
      // buses (varias por segundo) y, como el bus se movió, lo trata como uno nuevo y lo hace aparecer desde cero: el número parpadeaba
      textHaloColor: dark ? "#18181b" : "#ffffff", textHaloWidth: 1.6, textAllowOverlap: true, textIgnorePlacement: true,
    }),
  }), [dark, ringKey, view3d]);   // eslint-disable-line react-hooks/exhaustive-deps
  const press = useCallback((e: { nativeEvent: { features: { properties?: Record<string, unknown> | null }[] } }) => { const id = e.nativeEvent.features[0]?.properties?.id as string | undefined; if (id) onBus?.(id); }, [onBus]);
  return (
    <>
    <GeoJSONSource id="buses-3d" data={volumesJson} onPress={press as never}>
      <Layer id="buses-3d" type="fill-extrusion" minzoom={BUS_3D_MIN_ZOOM} {...sp({ visibility: view3d ? "visible" : "none", fillExtrusionColor: ["get", "c"], fillExtrusionBase: ["get", "b"], fillExtrusionHeight: ["get", "h"], fillExtrusionOpacity: 1, fillExtrusionVerticalGradient: true })} />
    </GeoJSONSource>
    <GeoJSONSource id="buses" data={json} onPress={press as never}>
      <Layer id="bus-glow" type="circle" beforeId="buses-3d" filter={st.ringFilter} {...st.glow} />
      <Layer id="bus-ring" type="circle" beforeId="buses-3d" filter={st.ringFilter} {...st.ring} />
      <Layer id="bus-ring-edge" type="circle" beforeId="buses-3d" filter={st.ringFilter} {...st.ringEdge} />
      <Layer id="bus-hit" type="circle" {...st.hit} />
      <Layer id="bus-dot" type="circle" maxzoom={11.8} {...st.dot} />
      <Layer id="bus-sprite" type="symbol" minzoom={11.8} {...st.sprite} />
      <Layer id="bus-label" type="symbol" minzoom={16} {...st.label} />
      {/* marca ámbar «!» en los buses de una ruta con aviso vigente (desvío, cierre); siempre montada, filtrada por la propiedad `al` */}
      <Layer id="bus-alert" type="circle" minzoom={13} filter={["==", ["get", "al"], 1] as never} {...st.alert} />
      <Layer id="bus-alert-mark" type="symbol" minzoom={13} filter={["==", ["get", "al"], 1] as never} {...st.alertMark} />
    </GeoJSONSource>
    </>
  );
});

/** El tráfico: cada tramo con el color de su velocidad y, encima, rayitas blancas que avanzan en el sentido de la marcha (rápidas donde fluye, casi quietas en el trancón).
 *  Va aparte para que la animación (unas 10 veces por segundo) solo repinte estas capas. Las capas están siempre montadas: solo cambian `visibility` y el patrón de las rayas. */
const BANDS = [0, 1, 2, 3] as const;
const TrafficLayer = memo(function TrafficLayer({ json, show, moving, dark }: { json: string; show: boolean; moving: boolean; dark: boolean }) {
  const { reduceMotion } = useAccessibility();
  const [t, setT] = useState(0);
  useEffect(() => {
    if (!moving || reduceMotion) return;
    const id = setInterval(() => setT(Date.now()), 100);
    return () => clearInterval(id);
  }, [moving, reduceMotion]);
  const vis = show ? "visible" : "none";
  const base = useMemo(() => ({
    casing: sp({ visibility: vis, lineColor: dark ? "#0b0b0d" : "#ffffff", lineOpacity: 0.55, lineWidth: ["interpolate", ["linear"], ["zoom"], 11.5, 3, 16, 7.5, 18.5, 12], lineCap: "round", lineJoin: "round" }),
    lines: sp({ visibility: vis, lineColor: ["match", ["get", "b"], 0, "#e5484d", 1, "#f08a24", 2, "#f5c518", "#2fbf71"], lineOpacity: 0.92, lineWidth: ["interpolate", ["linear"], ["zoom"], 11.5, 1.8, 16, 5, 18.5, 8.5], lineCap: "round", lineJoin: "round" }),
    filters: BANDS.map((b) => ["==", ["get", "b"], b] as never),
  }), [vis, dark]);
  return (
    <GeoJSONSource id="trafico" data={json}>
      <Layer id="trafico-casing" type="line" beforeId={UNDER_3D} minzoom={11.5} {...base.casing} />
      <Layer id="trafico-lines" type="line" beforeId={UNDER_3D} minzoom={11.5} {...base.lines} />
      {BANDS.map((b) => (
        <Layer key={b} id={`trafico-flow-${b}`} type="line" minzoom={12.5} filter={base.filters[b]}
          {...sp({ visibility: vis, lineColor: "#ffffff", lineOpacity: b === 0 ? 0.65 : 0.88, lineWidth: ["interpolate", ["linear"], ["zoom"], 12.5, 0.9, 16, 2.6, 18.5, 4.6], lineDasharray: flowDashAt(b, t), lineCap: "butt", lineJoin: "round" })} />
      ))}
    </GeoJSONSource>
  );
});

/** El haz («linterna») que sale de tu punto hacia donde apunta el teléfono. Usa la brújula y tu ubicación solo si ya diste el permiso (no lo pide por su cuenta)
 *  y solo con el mapa al frente. La capa está siempre montada: sin dato, va vacía. */
const HeadingCone = memo(function HeadingCone({ active }: { active: boolean }) {
  const [at, setAt] = useState<{ lon: number; lat: number; rot: number } | null>(null);
  useEffect(() => {
    if (!active) return;
    let gone = false, pos: { lon: number; lat: number } | null = null, rot: number | null = null, shown = { lon: 0, lat: 0, rot: -999 };
    const subs: { remove(): void }[] = [];
    const push = () => {
      if (gone || !pos || rot == null) return;
      // solo se repinta si giraste al menos 3° o te moviste: la brújula avisa muchas veces por segundo
      const turn = Math.abs(((rot - shown.rot + 540) % 360) - 180);
      if (turn < 3 && Math.abs(pos.lon - shown.lon) < 0.00002 && Math.abs(pos.lat - shown.lat) < 0.00002) return;
      shown = { ...pos, rot };
      setAt(shown);
    };
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || gone) return;
        subs.push(await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false, distanceInterval: 3 }, (p) => { pos = { lon: p.coords.longitude, lat: p.coords.latitude }; push(); }));
        subs.push(await Location.watchHeadingAsync((h) => { const v = h.trueHeading >= 0 ? h.trueHeading : h.magHeading; if (v >= 0) { rot = v; push(); } }));
        if (gone) subs.forEach((x) => x.remove());
      } catch { /* sin brújula (simulador) o sin permiso: no se dibuja el haz */ }
    })();
    return () => { gone = true; subs.forEach((x) => x.remove()); };
  }, [active]);
  const json = useMemo(() => JSON.stringify({ type: "FeatureCollection", features: at ? [{ type: "Feature", properties: { rot: at.rot }, geometry: { type: "Point", coordinates: [at.lon, at.lat] } }] : [] }), [at]);
  const style = useMemo(() => sp({ iconImage: "me-cone", iconSize: 0.5, iconRotate: ["get", "rot"], iconRotationAlignment: "map", iconPitchAlignment: "map", iconAllowOverlap: true, iconIgnorePlacement: true }), []);
  return (
    <GeoJSONSource id="me-heading" data={json}>
      <Layer id="me-cone" type="symbol" {...style} />
    </GeoJSONSource>
  );
});
