import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import * as Location from "expo-location";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { StatusBar } from "expo-status-bar";
import { SymbolView } from "@/ui/Symbol";
import { router, useIsFocused, usePathname } from "expo-router";
import { hav, rideAhead, screenFrom, STATION_TAG, STATION_TAG_FULL_ZOOM, STATION_TAG_ZOOM, stationBubble, stationTagsThatFit, stationTagWidth, type StationBubble as Bubble, upcomingAtStop } from "@transmi/application";
import { SERVICE_GROUPS, SERVICE_GROUP_LABEL, routeTitle, type ServiceGroup } from "@transmi/domain";
import { toGeo } from "@transmi/domain";
import { transit } from "@/composition-root";
import { motion } from "@/map/engine";
import { useMapFocus } from "@/map/focus";
import { useMapLayers } from "@/map/layers";
import { useRide } from "@/ride";
import { nowMs } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { etaText } from "@/format";
import { stopText } from "@/stopname";
import { RouteBadge } from "@/ui/RouteBadge";
import { TransitMap, type TransitMapHandle } from "@/map/TransitMap";
import { locateMe, locateQuietly } from "@/location";
import { FeedStatus } from "@/ui/FeedStatus";
import { Glass, RoundButton, Tap, Toggle } from "@/ui/kit";
import { useBusWatch } from "@/busWatch";
import { StationTags, type MapCam, type StationTag, type StationTagsHandle } from "@/ui/StationTags";
import { GlassSegments } from "@/ui/GlassSegments";
import { SYSTEM_COLOR, space, type, useColors, useOnMap } from "@/ui/theme";
import { rideNextStop, snappedPosition } from "@/rideSnap";
import { isVirtualRide, rideSequence, rideVehicle } from "@/virtualRide";
import { Eta } from "@/ui/Eta";
import { stopNewYear, useNewYear, useNewYearShow } from "@/ui/NewYear";

/** El mapa se centra en tu ubicación solo la primera vez que se abre en cada sesión (después respeta por dónde lo dejaste). */
let centeredOnce = false;
let askedPlace = false;
const BOGOTA = { lat: 4.65, lon: -74.08 };
const AWAY_METERS = 150;      // más lejos de esto, aparece el botón para volver

export default function Mapa() {
  const insets = useSafeAreaInsets();
  const map = useRef<TransitMapHandle>(null);
  const focused = useIsFocused();
  const c = useColors();
  const focus = useMapFocus();
  const om = useOnMap();
    const calm = usePathname() !== "/mapa";   // hay una hoja abierta encima del mapa

  // al llegar con una parada elegida: se encuadra la parada y los buses que se acercan; si se sigue un bus, el mapa lo acompaña
  useEffect(() => {
    if (!focused) return;
    const stop = focus.stopId ? transit.stopById(focus.stopId) : undefined;
    const buses = focus.busIds.flatMap((id) => { const v = transit.fleet.get(id); return v ? [v.position] : []; });
    // con una parada, el encuadre va de la parada al bus QUE LLEGA PRIMERO (los demás quedan resaltados pero no alejan el mapa:
    // con tres buses repartidos por la ciudad se veía todo Bogotá y no se distinguía el que venía)
    // (la lista llega ordenada por hora de llegada: el primero es el que llega antes, que no siempre es el más cercano en línea recta)
    const nearest = stop && buses.length ? [buses[0]!] : buses;
    const pts = [...(stop ? [stop.position] : []), ...nearest];
    if (pts.length) setTimeout(() => map.current?.fit(pts, 80), 250);
  }, [focused, focus.stopId, focus.routeId]);   // eslint-disable-line react-hooks/exhaustive-deps
  const zoomNow = useRef(0);
  useEffect(() => {
    if (!focused || !focus.followBusId) return;
    // la cámara va a donde se DIBUJA el bus: si vas en él, donde va tu teléfono (el dato de TransMilenio llega ~1 min tarde y la cámara se
    // quedaba atrás de tu bus); si es un viaje con GPS (bus que no sale en los datos), solo existe esa posición
    // pasos cortos y a velocidad pareja que empalman unos con otros (antes un paso por segundo que aceleraba y frenaba: se veía a
    // bloques), apuntando a donde estará el bus al terminar el paso (si no, la cámara siempre llega tarde y da tirones)
    const STEP_MS = 400;
    let last: { lat: number; lon: number; at: number } | null = null;
    const t = setInterval(() => {
      const id = focus.followBusId!, mine = snappedPosition(id, nowMs());
      const v = mine ? null : rideVehicle(id);
      if (!mine && !v) return;
      const p = v && !isVirtualRide(id) ? motion.peek(v.id) : null;
      const g = mine ?? (p ? toGeo(p) : v!.position);
      // de cerca: en 3D lo bastante para ver el bus con volumen (salen desde el 16,5; antes se seguía justo en 16,5 y quedaba en el
      // borde: se veía plano). Si acercaste más con los dedos, se respeta (antes la cámara te devolvía al 16,5 cada 1,5 s)
      const near = useMapLayers.getState().view3d ? 17.4 : 16.5;
      // deslizar (no «volar»: flyTo aleja y acerca la cámara en cada salto y el bus parecía parpadear), justo lo que dura cada paso
      const now = Date.now();
      let lat = g.lat, lon = g.lon;
      if (last && now > last.at) {
        const k = STEP_MS / (now - last.at), dLat = (g.lat - last.lat) * k, dLon = (g.lon - last.lon) * k;
        // como mucho ~25 m/s (un salto del dato no lanza la cámara lejos)
        const m = Math.hypot(dLat * 110_540, dLon * 111_000);
        if (m < 25 * (STEP_MS / 1000) + 0.5) { lat += dLat; lon += dLon; }
      }
      last = { lat: g.lat, lon: g.lon, at: now };
      map.current?.glideTo(lat, lon, Math.min(19, Math.max(near, zoomNow.current)), STEP_MS + 60);
    }, STEP_MS);
    return () => clearInterval(t);
  }, [focused, focus.followBusId]);
  const [system, setSystem] = useState<ServiceGroup | null>(null);

  // tu ubicación mientras el mapa está a la vista (solo con la app abierta; no se guarda)
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [center, setCenter] = useState<{ lat: number; lon: number; zoom: number; bearing: number } | null>(null);
  const [denied, setDenied] = useState(false);
  const [panel, setPanel] = useState(false);
  const layers = useMapLayers();
  // el bus que se sigue: su ruta y su próxima parada con la hora a la que llega
  useTransitVersion();
  const nowS = useNow(2000) / 1000;
  const followV = focus.followBusId ? rideVehicle(focus.followBusId) : undefined;
  const followRoute = followV ? transit.routeOf(followV) : undefined;
  // si vas en este bus y tu GPS lo confirma, la próxima parada y su tiempo salen de donde vas tú (el reporte del bus llega ~1 min tarde)
  const followNext = followV ? rideNextStop(followV) ?? transit.nextStopOf(followV, nowMs()) : undefined;
  // si además marcaste «Voy en este bus», la tarjeta lo dice y recuerda dónde te bajas
  const rideBus = useRide((s) => s.busId), rideStop = useRide((s) => s.alightId);
  const riding = !!focus.followBusId && rideBus === focus.followBusId;
  // el bus en el que vas queda siempre resaltado en el mapa (aunque hayas salido de su pantalla o estés mirando otra cosa)
  const rideHighlight = useMemo(() => (rideBus && rideStop && !focus.busIds.includes(rideBus) ? [...focus.busIds, rideBus] : focus.busIds), [rideBus, rideStop, focus.busIds]);
  const alight = riding && rideStop ? transit.stopById(rideStop) : undefined;
  // con «Voy en este bus» y la parada de bajada marcada, el mapa pinta lo que le falta al bus hasta esa parada (como «Cómo llegar»).
  // Se recalcula con cada lote y cada ~10 s (en un viaje con tu GPS el bus avanza sin lotes nuevos)
  const tick10 = Math.floor(nowS / 10), version = transit.version;
  const rideGeo = useMemo(() => {
    if (!rideBus || !rideStop) return null;
    const v = rideVehicle(rideBus), stop = transit.stopById(rideStop), seq = v ? rideSequence(v) : undefined;
    if (!v || !stop || !seq) return null;
    const route = transit.routeOf(v), from = snappedPosition(rideBus) ?? v.position;
    return rideAhead(seq.shape, seq.index, { lat: from.lat, lon: from.lon }, { id: stop.id, name: stopText(stop, "tu parada"), position: stop.position }, v.system, v.routeId, route?.shortName ?? "");
  }, [rideBus, rideStop, version, tick10]);   // eslint-disable-line react-hooks/exhaustive-deps
  // fuegos artificiales de Año Nuevo: salen solos una vez al abrir el mapa, salvo que se esté mirando algo (ahí hay afán) o haya una hoja encima
  const fireworks = useNewYear();
  useNewYearShow(focused, !calm && !panel && !focus.stopId && !focus.routeId && !focus.followBusId && !focus.busIds.length && !rideBus);
  const stopFollowing = () => { if (riding) useRide.getState().clear(); focus.clear(); };
  useEffect(() => {
    if (!focused) return;
    let sub: Location.LocationSubscription | undefined, gone = false;
    void (async () => {
      // el permiso y la ventana de «Activa la ubicación» salen una sola vez, al abrir el mapa; al volver de una ficha se ubica sin preguntar
      const first = await (askedPlace ? locateQuietly() : locateMe());
      askedPlace = true;
      if (gone) return;
      if (!first) { const p = await Location.getForegroundPermissionsAsync().catch(() => null); if (p && !p.granted) setDenied(true); return; }
      setDenied(false); setMe(first);
      sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false, distanceInterval: 15, timeInterval: 4000 }, (p) => { if (!gone) setMe({ lat: p.coords.latitude, lon: p.coords.longitude }); }).catch(() => undefined);
      if (gone) sub?.remove();
    })();
    return () => { gone = true; sub?.remove(); };
  }, [focused]);

  // la primera vez, el mapa abre ya sobre ti con zoom de calle (si estás en Bogotá y no vienes a ver una parada, ruta o bus)
  useEffect(() => {
    if (centeredOnce || !me || !focused) return;
    if (focus.stopId || focus.routeId || focus.followBusId || focus.busIds.length || focus.locate) return;
    centeredOnce = true;
    if (hav(me, BOGOTA) < 60_000) setTimeout(() => map.current?.flyTo(me.lat, me.lon, 15.6), 250);
  }, [me, focused, focus.stopId, focus.routeId, focus.followBusId, focus.busIds.length, focus.locate]);

  // el botón 3D sale cuando el propio mapa dice que es de cerca (`deep`; antes se decidía aquí otra vez y podían no coincidir): así no aparece con los buses aún planos
  // ni desaparece y vuelve a salir al acercar (antes miraba otro umbral según estuviera encendido o no)
  const [near3d, setNear3d] = useState(false);
  const onView = useCallback((v: { lat: number; lon: number; zoom: number; bearing: number; pitch: number; deep: boolean }) => {
    zoomNow.current = v.zoom; cam.current = { lat: v.lat, lon: v.lon, zoom: v.zoom, bearing: v.bearing, pitch: v.pitch }; setCenter(v);
    setNear3d(v.deep);
    // al alejarse hasta donde el mapa vuelve a plano, el 3D se apaga del todo: al acercarse otra vez el mapa sigue plano hasta que se toque
    // el botón (el dueño, 2026-12-26: «cuando hago zoom se pone 3D solo»; antes se volvía a inclinar solo al acercar)
    if (!v.deep && useMapLayers.getState().view3d) useMapLayers.getState().set3d(false);
  }, []);
  // las estaciones y portales a la vista llevan su nombre en una burbuja; `bubble` es la que se tocó
  const [bubble, setBubble] = useState<Bubble | null>(null);
  const win = useWindowDimensions();
  const cam = useRef<MapCam | null>(null), tagsRef = useRef<StationTagsHandle>(null);
  const closeBubble = useCallback(() => setBubble(null), []);
  const onCamera = useCallback((v: MapCam) => { cam.current = v; tagsRef.current?.move(v); }, []);
  const picking = !!(focus.stopId || focus.routeId || focus.followBusId);
  const tags = useMemo<StationTag[]>(() => {
    const v = cam.current;
    if (!v || !center) return [];
    const at = screenFrom(v, v.zoom, v.bearing, v.pitch, win.height), full = v.zoom >= STATION_TAG_FULL_ZOOM && !picking;
    const point = (b: Bubble, big: boolean, picked: boolean) => { const q = at(b.at); return { bubble: b, full: big, picked, first: picked, x: q.x + win.width / 2, y: q.y + win.height / 2, w: stationTagWidth(b, big), h: big ? STATION_TAG.full : STATION_TAG.short }; };
    const points = bubble ? [point(bubble, true, true)] : [];
    if (v.zoom >= STATION_TAG_ZOOM) for (const s of map.current?.stationStops() ?? []) {
      const p = transit.stopById(s.stop)?.position;
      if ((!layers.stations && !s.portal) || !p || Math.abs(p.lat - v.lat) > 0.04 || Math.abs(p.lon - v.lon) > 0.04) continue;      // ni mirar las del resto de la ciudad
      const b = stationBubble(transit, s.stop, true);
      if (b && !(bubble && b.stopIds.includes(bubble.stopId))) points.push(point(b, full, false));
    }
    return stationTagsThatFit(points, { width: win.width, height: win.height, top: insets.top + 64, bottom: insets.bottom + 70 });
  }, [center, bubble, picking, layers.stations, transit.network, win.width, win.height, insets.top, insets.bottom]);   // eslint-disable-line react-hooks/exhaustive-deps
  // dónde va cada una, para que los nombres de los paraderos no queden debajo; la lista solo cambia cuando cambian las estaciones (no cada vez que el mapa se detiene)
  const marksKey = tags.map((t) => `${t.bubble.stopId}|${t.bubble.one}|${t.full}`).join(",");
  const marks = useMemo(() => tags.map((t) => ({ id: t.bubble.stopId, ...t.bubble.at, w: stationTagWidth(t.bubble, t.full), h: t.full ? STATION_TAG.full : STATION_TAG.short })), [marksKey]);   // eslint-disable-line react-hooks/exhaustive-deps
  // una selección que llega de otra pantalla (una ruta, un bus) reemplaza a la burbuja
  useEffect(() => { if (focus.stopId || focus.routeId || focus.followBusId) setBubble(null); }, [focus.stopId, focus.routeId, focus.followBusId]);
  const openStop = (id: string, whole = zoomNow.current < STATION_TAG_FULL_ZOOM) => {
    const b = stationBubble(transit, id, whole);
    if (!b) { setBubble(null); router.navigate({ pathname: "/stop/[id]", params: { id } }); return; }
    void Haptics.selectionAsync();
    setBubble(b);
  };
  const openBell = (b: Bubble) => {
    // con un aviso ya puesto en esta estación abre ese (ahí se cancela); si no, a elegir el bus que se espera
    const w = useBusWatch.getState().w;
    router.navigate(w && b.stopIds.includes(w.stopId) ? { pathname: "/stop/[id]", params: { id: w.stopId, route: w.routeId } } : { pathname: "/avisarme/[id]", params: { id: b.stopId, ...(b.one ? { one: "1" } : {}) } });
  };
  const rotated = !!center && Math.abs(((center.bearing + 180) % 360) - 180) > 1.5;      // la brújula solo se muestra cuando el mapa está girado
  const away = !me || !center || hav(center, me) > AWAY_METERS || center.zoom < 12.5;       // el botón solo hace falta cuando te alejaste (o aún no sabemos dónde estás)
  const locate = async () => {
    const here = me ?? (await locateMe());
    if (here) { setMe(here); map.current?.flyTo(here.lat, here.lon, 15.8); return; }
    Alert.alert("No pudimos ubicarte", "Activa la ubicación para TransMi LIVE en Ajustes y vuelve a intentarlo. Solo se usa con la app abierta y no se guarda.", [{ text: "Ahora no", style: "cancel" }, { text: "Abrir Ajustes", onPress: () => void Linking.openSettings() }]);
  };
  // «Cerca de mí» pide que el mapa te ubique al llegar
  useEffect(() => { if (focused && focus.locate) { useMapFocus.setState({ locate: false }); setTimeout(() => void locate(), 300); } }, [focused, focus.locate]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    // un toque en cualquier parte apaga los fuegos artificiales, y ese toque sigue sirviendo para lo que era
    <View style={styles.screen} onTouchStart={fireworks.on ? stopNewYear : undefined}>
      {focused ? <StatusBar style="dark" /> : null}
      {/* el mapa no se lee con VoiceOver: las pestañas Rutas y Cómo llegar dicen lo mismo con texto */}
      <View style={StyleSheet.absoluteFill} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <TransitMap ref={map} system={system} active={focused} calm={calm || fireworks.on} showSignals={layers.signals} showStations={layers.stations} showTraffic={layers.traffic} view3d={layers.view3d} onView={onView} onCamera={tags.length ? onCamera : undefined} onEmpty={bubble ? closeBubble : undefined} marks={marks} attributionPosition={{ bottom: insets.bottom + 72, right: 18 }} routeId={focus.routeId} focusStopId={focus.stopId} highlightIds={rideHighlight} trip={rideGeo}
        // el bus en el que vas abre tu viaje, no la ficha con «Voy en este bus»
        onBus={(id) => { void Haptics.selectionAsync(); if (id.startsWith("comp:")) router.navigate({ pathname: "/route/[id]", params: { id: id.split(":")[1]! } }); /* bus que solo conoce quien va en él: su ruta */ else if (id === useRide.getState().busId && useRide.getState().alightId) router.navigate({ pathname: "/ride/[id]", params: { id } }); else router.navigate({ pathname: "/bus/[id]", params: { id } }); }}
        onStop={(id) => openStop(id)} />
      </View>
      {focused ? <StationTags ref={tagsRef} tags={tags} map={map} cam={cam} settled={center} onClose={closeBubble} onBell={openBell}
        onOpen={(t) => { if (t.full) router.navigate({ pathname: "/stop/[id]", params: { id: t.bubble.stopId } }); else openStop(t.bubble.stopId, true); }} /> : null}
      {/* velo bajo la hora y la batería: el mapa es claro y el texto del sistema no siempre contrasta */}
      <View pointerEvents="none" style={[styles.scrim, { height: insets.top + 6 }]}>
        {[0.3, 0.2, 0.12, 0.06].map((o, i) => <View key={i} style={{ flex: 1, backgroundColor: c.dark ? `rgba(0,0,0,${o})` : `rgba(255,255,255,${o + 0.2})` }} />)}
      </View>
      <View pointerEvents="box-none" style={[styles.top, { top: insets.top + space[2] }]}>
        <GlassSegments value={system ?? "todos"} onChange={(k) => setSystem(k === "todos" ? null : k)}
          items={[{ key: "todos", label: "Todos" }, ...SERVICE_GROUPS.map((x) => ({ key: x, label: SERVICE_GROUP_LABEL[x], dot: SYSTEM_COLOR[x === "transmilenio" ? "troncal" : "zonal"] }))]} />
      </View>
      {panel ? (
        <Animated.View entering={FadeIn.duration(160)} exiting={FadeOut.duration(140)} style={[styles.panel, { bottom: insets.bottom + (away ? 198 : 138) }]}>
          <Glass scheme="light" style={styles.panelGlass}>
            <View style={{ padding: space[4], gap: space[3] }}>
              <Text style={[type.eyebrow, { color: om.sub }]}>CAPAS DEL MAPA</Text>
              {([["signals", "Semáforos"], ["stations", "Estaciones con sus vagones"], ["traffic", "Tráfico (velocidad de los buses)"]] as const).map(([k, label]) => (
                <View key={k} style={styles.panelRow}>
                  <Text style={[type.body, { color: om.ink, flex: 1 }]}>{label}</Text>
                  <Toggle value={layers[k]} onChange={(v) => layers.set(k, v)} label={label} />
                </View>
              ))}
            </View>
          </Glass>
        </Animated.View>
      ) : null}
      {rotated ? (
        <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)} style={[styles.compass, { top: insets.top + (focus.followBusId ? (alight ? 227 : 205) : focus.stopId || focus.routeId ? 132 : 82) }]}>
          <Tap onPress={() => map.current?.resetNorth()} accessibilityRole="button" accessibilityLabel="Orientar el mapa hacia el norte">
            <Glass interactive scheme="light" style={styles.compassGlass}>
              <View style={{ transform: [{ rotate: `${-(center?.bearing ?? 0)}deg` }] }}><SymbolView name="location.north.fill" tintColor="#d4162a" size={20} /></View>
            </Glass>
          </Tap>
        </Animated.View>
      ) : null}
      {focus.followBusId ? (
        <View style={[styles.focusChip, { top: insets.top + 72 }]}>
          <Glass interactive scheme="light" style={styles.followGlass}>
            <View style={styles.followBox}>
              {followV ? (
                <>
                  <View style={styles.followTop}>
                    {followRoute ? <RouteBadge route={followRoute} /> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={[type.caption, { color: om.sub }]} numberOfLines={1}>{riding ? "Vas en este bus" : "Siguiendo"}{isVirtualRide(followV.id) ? " · con tu ubicación" : ` · ${followV.plate || followV.label || followV.id}`}</Text>
                      <Text style={[type.eyebrow, { color: om.sub, marginTop: 2 }]}>PRÓXIMA PARADA</Text>
                    </View>
                    <RoundButton symbol="xmark" label={riding ? "Terminar el viaje y dejar de seguir este bus" : "Dejar de seguir este bus"} onPress={stopFollowing} size={32} light />
                  </View>
                  {followNext ? (
                    <View style={styles.followNext}>
                      <Text style={[type.headline, { color: om.ink, flex: 1 }]} numberOfLines={2}>{stopText(followNext.stop, followNext.stopId)}</Text>
                      {followNext.arrivalAt ? <Eta at={followNext.arrivalAt} style={[type.title, { color: om.accent }]} /> : null}
                    </View>
                  ) : <Text style={[type.body, { color: om.sub }]}>No podemos calcular su próxima parada ahora.</Text>}
                  {alight ? <Text style={[type.caption, { color: om.sub }]} numberOfLines={1}>Te bajas en {stopText(alight, rideStop ?? "")}</Text> : null}
                  <Tap onPress={() => router.push({ pathname: "/ride/[id]", params: { id: followV.id } })} accessibilityRole="button" accessibilityLabel="Ver todas las próximas paradas de este bus"><Text style={[type.caption, { color: om.accent, fontSize: 14 }]}>Ver todas las paradas ›</Text></Tap>
                </>
              ) : (
                <View style={styles.followTop}>
                  <Text style={[type.headline, { color: om.ink, flex: 1 }]}>Este bus dejó de reportar</Text>
                  <RoundButton symbol="xmark" label="Quitar la selección" onPress={stopFollowing} size={32} light />
                </View>
              )}
            </View>
          </Glass>
        </View>
      ) : focus.stopId || focus.routeId ? (
        <View style={[styles.focusChip, { top: insets.top + 72 }]}>
          <Glass interactive scheme="light" style={styles.focusGlass}>
            <View style={styles.focusRow}>
              {focus.stopId && focus.routeId ? (() => {
                // se llegó desde una ruta de esa parada («ver en el mapa»): el recuadro habla de ESA ruta y su bus, no de la parada,
                // y al tocarlo vuelve a esa ruta en esa parada (antes mostraba y abría la parada, y se perdía lo que se estaba mirando)
                const r = transit.routeById(focus.routeId), stopName = stopText(transit.stopById(focus.stopId), "");
                const fam = new Set(transit.routeFamily(focus.routeId));
                const first = upcomingAtStop(transit, focus.stopId, nowS, 1).filter((u) => fam.has(u.route.id)).flatMap((u) => u.buses).sort((x, y) => x.etaAt - y.etaAt)[0];
                return (
                  <Tap style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space[2] }} onPress={() => router.push({ pathname: "/stop/[id]", params: { id: focus.stopId!, route: focus.routeId! } })} accessibilityRole="button"
                    accessibilityLabel={`Ruta ${r?.shortName ?? ""}${first ? `, llega a ${stopName} ${etaText(first.etaAt, nowS)}` : ""}. Ver esta ruta en la parada`}>
                    {r ? <RouteBadge route={r} /> : null}
                    <View style={{ flex: 1 }}>
                      {first ? <Eta at={first.etaAt} format={(t) => (t === "llegando" ? "Llegando" : `Llega en ${t}`)} style={[type.headline, { color: om.ink, fontSize: 15 }]} />
                        : <Text style={[type.headline, { color: om.ink, fontSize: 15 }]} numberOfLines={1}>{r ? routeTitle(r) : "Ruta"}</Text>}
                      <Text style={[type.caption, { color: om.sub }]} numberOfLines={1}>a {stopName} · toca para ver más</Text>
                    </View>
                  </Tap>
                );
              })() : focus.stopId ? (
                <Tap style={{ flex: 1 }} onPress={() => router.push({ pathname: "/stop/[id]", params: { id: focus.stopId! } })} accessibilityRole="button" accessibilityLabel={`Parada ${stopText(transit.stopById(focus.stopId), "")}. Ver sus llegadas`}>
                  <Text style={[type.caption, { color: om.sub }]}>Parada · toca para ver llegadas</Text>
                  <Text style={[type.headline, { color: om.ink, fontSize: 15 }]} numberOfLines={1}>{stopText(transit.stopById(focus.stopId), "")}</Text>
                </Tap>
              ) : (() => {
                // qué ruta es, hacia dónde va y cuántos buses suyos hay en la calle; al tocar se abre su ficha
                const r = transit.routeById(focus.routeId!);
                const fam = new Set(transit.routeFamily(focus.routeId!)); let n = 0; for (const v of transit.fleet.values()) if (fam.has(v.routeId)) n++;      // los dos sentidos
                return (
                  <Tap style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space[2] }} onPress={() => router.push({ pathname: "/route/[id]", params: { id: focus.routeId! } })} accessibilityRole="button"
                    accessibilityLabel={`Ruta ${r?.shortName ?? ""} ${r?.longName ?? ""}, ${n} ${n === 1 ? "bus" : "buses"} en la calle. Ver la ruta`}>
                    {r ? <RouteBadge route={r} /> : null}
                    <View style={{ flex: 1 }}>
                      <Text style={[type.headline, { color: om.ink, fontSize: 15 }]} numberOfLines={1}>{r ? routeTitle(r) : "Ruta seleccionada"}</Text>
                      <Text style={[type.caption, { color: om.sub }]} numberOfLines={1}>{n ? `${n} ${n === 1 ? "bus" : "buses"} en la calle` : "Sin buses en la calle ahora"} · toca para ver paradas</Text>
                    </View>
                  </Tap>
                );
              })()}
              <RoundButton symbol="xmark" label="Quitar la selección" onPress={() => focus.clear()} size={32} light />
            </View>
          </Glass>
        </View>
      ) : null}
      {/* el estado del servicio y el botón de ubicación van en una fila de vidrio justo encima de la barra inferior (en estas pantallas el margen de abajo ya cuenta la barra) */}
      <View pointerEvents="box-none" style={[styles.bottomRow, { bottom: insets.bottom + 12 }]}>
        <View pointerEvents="none"><FeedStatus light /></View>
        <View pointerEvents="box-none" style={styles.rightCol}>
          {/* vista 3D (como en Mapas de Apple): inclina el mapa y levanta los edificios; se recuerda en el teléfono. Solo de cerca, donde los buses
              ya tienen volumen: más lejos el mapa vuelve a plano, el 3D se apaga y el botón se esconde; al acercarse sigue plano hasta tocarlo */}
          {/* solo de cerca (más lejos no se ve volumen), o si ya está encendido, para poder apagarlo */}
          {near3d ? <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(160)}>
          <Tap onPress={() => { void Haptics.selectionAsync(); layers.set3d(!layers.view3d); }} accessibilityRole="button" accessibilityState={{ selected: layers.view3d }}
            accessibilityLabel={layers.view3d ? "Volver al mapa plano" : "Ver el mapa en 3D"} style={styles.round3d}>
            <Glass interactive scheme="light" style={styles.round3dGlass}>
              <Text style={[type.headline, { color: layers.view3d ? om.accent : om.ink, fontWeight: "800" }]} maxFontSizeMultiplier={1.3}>3D</Text>
            </Glass>
          </Tap>
          </Animated.View> : null}
          {fireworks.shown ? <RoundButton symbol="sparkles" label="Ver los fuegos artificiales de Año Nuevo" onPress={fireworks.play} size={46} light /> : null}
          <RoundButton symbol="square.3.layers.3d" label="Capas del mapa" onPress={() => setPanel((p) => !p)} size={46} light />
          {away ? <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(180)}><RoundButton symbol={denied ? "location.slash.fill" : "location.fill"} label={denied ? "Activar mi ubicación" : "Volver a mi ubicación"} onPress={() => void locate()} size={52} light /></Animated.View> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  top: { position: "absolute", left: space[4], right: space[4] },
  bottomRow: { position: "absolute", left: space[4], right: space[4], flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" },
  rightCol: { alignItems: "center", gap: space[3] },
  panel: { position: "absolute", right: space[4], width: 270 },
  panelGlass: { borderRadius: 28, overflow: "hidden" },
  panelRow: { flexDirection: "row", alignItems: "center", gap: space[3] },
  compass: { position: "absolute", right: space[4] },
  round3d: { width: 46, height: 46 },
  round3dGlass: { width: 46, height: 46, borderRadius: 23, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  compassGlass: { width: 46, height: 46, borderRadius: 23, overflow: "hidden", alignItems: "center", justifyContent: "center" },
  scrim: { position: "absolute", top: 0, left: 0, right: 0 },
  focusChip: { position: "absolute", left: space[4], right: space[4] },
  focusGlass: { borderRadius: 24, overflow: "hidden" },       // fila de 40 de alto: píldora, concéntrica con su botón (radio 16 + margen 4)
  followGlass: { borderRadius: 28, overflow: "hidden" },      // margen 12 + botón de radio 16 en la esquina
  followBox: { padding: space[3], gap: space[2] },
  followTop: { flexDirection: "row", alignItems: "center", gap: space[2] },
  followNext: { flexDirection: "row", alignItems: "center", gap: space[3] },
  focusRow: { flexDirection: "row", alignItems: "center", gap: space[2], paddingLeft: space[4], paddingRight: space[1], paddingVertical: space[1] },
});
