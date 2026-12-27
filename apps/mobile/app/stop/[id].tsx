import { useMemo, useRef, useState, type ReactNode } from "react";
import { Alert, Platform, ScrollView, Share, StyleSheet, Text, View, type ScrollViewInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "@/ui/Symbol";
import { alertView, alertsFor, cableInfo, frequencyText, routeAlertViews, routeHasAlert, routesAtStop, siblingStops, upcomingAtStop, type UpcomingBus, type UpcomingRoute } from "@transmi/application";
import { ALERT_EFFECT_LABEL, systemFullLabel,  routeTitle, stopDoorOf, stopLabelText, type Route } from "@transmi/domain";
import { transit } from "@/composition-root";
import { nowMs, nowSec } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { etaText, stopsAwayText } from "@/format";
import { clockOfDay, liveDown, downText, noBusSay } from "@/lastService";
import { stopCode, stopKind, stopTag, stopText } from "@/stopname";
import { useSaved } from "@/favorites";
import { useMapFocus } from "@/map/focus";
import { useAccessibility } from "@/accessibility";
import { usePlanner } from "@/planner/store";
import { reportProblem } from "@/report";
import { virtualRideId } from "@/virtualRide";
import { useRide } from "@/ride";
import { Card, Chip, PrimaryButton, RoundButton, Tap, enterRow, smoothLayout } from "@/ui/kit";
import Animated, { FadeIn, useAnimatedStyle, useDerivedValue, withTiming } from "react-native-reanimated";
import { useBusWatch } from "@/busWatch";
import { allowAlerts, cancelComing } from "@/notify";
import * as Haptics from "expo-haptics";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { RouteAlerts } from "@/ui/RouteAlerts";
import { Eta } from "@/ui/Eta";
import { RouteBadge } from "@/ui/RouteBadge";
import { SceneHeader, laneColorOf } from "@/ui/Illustrations";
import { tipOnce } from "@/tips";
import { SYSTEM_COLOR, busColorOf, radius, space, type, useColors } from "@/ui/theme";

/** Hoja de una parada: lo mismo que la web. Rutas que vienen, hora de cada una, de dónde viene el bus y los horarios si no hay datos en vivo. */
export default function StopSheet() {
  const { id, route: routeParam } = useLocalSearchParams<{ id: string; route?: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  useTransitVersion();
  const now = useNow() / 1000;
  const [sel, setSel] = useState<{ routeId: string; direction: string } | null>(routeParam ? { routeId: routeParam, direction: "" } : null);   // desde «Cómo llegar» se abre directo el detalle de esa ruta
  const stop = transit.stopById(id);

  const fav = useSaved((f) => f.stops.includes(id)), toggle = useSaved((f) => f.toggleStop);
  const nick = useSaved((f) => f.nicknames[id]), setNick = useSaved((f) => f.setNickname);
  // los demás vagones o plataformas de la estación. Por la que se entró va de primera, y ese orden no cambia mientras la ventana siga abierta
  const [entry] = useState(id);
  const siblings = useMemo(() => (stop ? siblingStops(transit, stop).filter((x) => x.id === id || routesAtStop(transit, x.id).length).sort((a, b) => Number(b.id === entry) - Number(a.id === entry)) : []), [stop, entry, transit.network]);   // eslint-disable-line react-hooks/exhaustive-deps
  // en cuánto llega cada ruta a cada vagón, para verlo sin abrirlos. Se calcula con cada dato nuevo (o cada 10 s); los minutos corren solos
  const beat = Math.floor(now / 10);
  const board = useMemo(() => new Map(siblings.length > 1 ? siblings.map((x) => [x.id, soonest(upcomingAtStop(transit, x.id, nowSec(), 1))] as const) : []), [siblings, beat, transit.version]);   // eslint-disable-line react-hooks/exhaustive-deps
  // «3 vagones»: un vagón con dos puntos de parada (uno por costado) cuenta una vez
  const places = useMemo(() => {
    const n = new Set(siblings.map((x) => stopTag(x) || x.id)).size, tag = stopTag(siblings[0] ?? { name: "" });
    const [one, many] = /^Plataforma/.test(tag ?? "") ? ["plataforma", "plataformas"] : /^Vagón/.test(tag ?? "") ? ["vagón", "vagones"] : ["parada", "paradas"];
    return `${n} ${n === 1 ? one : many}`;
  }, [siblings]);
  // la puerta solo se dice cuando el vagón sale más de una vez: ahí es lo que los distingue
  const doors = useMemo(() => new Map(siblings.filter((x) => siblings.some((y) => y !== x && stopTag(y) === stopTag(x))).map((x) => [x.id, stopDoorOf(x.name)] as const)), [siblings]);
  const [shut, setShut] = useState(false);
  // al volver del detalle de una ruta se queda donde iba. Se guarda una sola vez: si siguiera al dedo, cada refresco pelearía con el deslizamiento
  const [backTo, setBackTo] = useState<{ x: number; y: number }>();
  const scroll = useRef<ScrollViewInstance>(null), at = useRef({ y: 0, h: 0 }), touched = useRef<string | null>(null), boardY = useRef(0);
  /** Lo que se acaba de abrir tiene que verse: al cerrarse el vagón de arriba todo sube, y sin esto podía quedar fuera de la pantalla. */
  const keepInView = (y: number, h: number) => {
    const top = Platform.OS === "ios" ? 72 : space[3], seen = at.current.h || 600;
    if (y < at.current.y + top) scroll.current?.scrollTo({ y: Math.max(0, y - top), animated: true });
    else if (y + h > at.current.y + seen) scroll.current?.scrollTo({ y: Math.min(y - top, y + h - seen + space[5]), animated: true });
  };

  // al abrir la app directo en una parada (desde el widget, por ejemplo) las rutas aún se están cargando: eso no es «no existe»
  if (!stop) return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <View style={[styles.screen, { paddingTop: space[10] * 2 }]}>
        <Text style={[type.headline, { color: c.text }]}>{transit.network.stops.size ? "No encontramos esa parada" : "Cargando la parada…"}</Text>
        <Text style={[type.body, { color: c.muted }]}>{transit.network.stops.size ? "Puede que ya no exista o que haya cambiado de código." : "Estamos trayendo las rutas y paradas. Un momento."}</Text>
      </View>
    </View>
  );

  const rows = upcomingAtStop(transit, id, nowSec(), 6);
  const down = liveDown();
  const label = transit.labelOf(stop), tag = stopTag(stop);
  const here = routesAtStop(transit, id);
  const hereCount = new Set(here.map((r) => r.shortName)).size;
  // estación de TransMiCable: sus cabinas no envían ubicación, así que se dice lo del horario oficial (nunca «en vivo»)
  const cable = here.length && here.every((r) => r.system === "cable") ? cableInfo(transit, here[0]!.id, nowMs()) : null;
  // los dos sentidos del cable desde esta estación: el recorrido sube hasta el Mirador y vuelve; se empieza en su paso de ida o de vuelta
  const cableTrips = (() => {      // sin `useMemo`: va después de un `return` temprano de esta pantalla (las reglas de React no lo permiten) y es barato
    if (!cable?.open) return [];
    const out: { id: string; to: string }[] = [];
    for (const r of here) (transit.network.shapes.get(r.id) ?? []).forEach((sh, si) => {
      const last = sh.stopIds.length - 1;
      // donde se devuelve el cable (arriba, en el Mirador): la parada cuya anterior y siguiente son la misma
      const apex = sh.stopIds.findIndex((_, k) => k > 0 && k < last && sh.stopIds[k - 1] === sh.stopIds[k + 1]);
      for (const i of [sh.stopIds.indexOf(id), sh.stopIds.lastIndexOf(id)]) {
        if (i < 0 || i >= last) continue;
        const end = apex > 0 && i < apex ? apex : last, to = transit.stopById(sh.stopIds[end])?.name ?? "";
        if (to && !out.some((o) => o.to === to)) out.push({ id: virtualRideId(r.id, si, i), to });
      }
    });
    return out;
  })();
  // la ilustración de arriba: estación (con el color de su línea más común), paradero del SITP o estación del cable
  const scene = (() => {
    const trunk = here.find((r) => r.system === "troncal" || r.system === "dual");
    const counts = new Map<string, number>();
    for (const r of here) { const l = laneColorOf(r.shortName, r.system, c.dark); if (l !== SYSTEM_COLOR[r.system]) counts.set(l, (counts.get(l) ?? 0) + 1); }
    const lane = [...counts].sort((x, y) => y[1] - x[1])[0]?.[0];
    const sys = trunk?.system ?? here[0]?.system ?? "zonal", kind = cable ? "cable" as const : stopKind(stop) === "Parada" ? "stop" as const : "station" as const;
    const first = trunk ?? here[0];
    return { kind, bus: first ? busColorOf(first) : SYSTEM_COLOR[sys], lane: lane ?? SYSTEM_COLOR[sys], long: sys === "troncal" };
  })();
  const alerts = alertsFor(transit, new Set(here.map((r) => r.id)), new Set([id])).slice(0, 2);

  const showOnMap = (focus: { routeId?: string | null; busIds?: string[]; followBusId?: string | null }) => {
    useMapFocus.getState().set({ stopId: id, routeId: focus.routeId ?? null, busIds: focus.busIds ?? [], followBusId: focus.followBusId ?? null });
    router.dismissAll();
    router.navigate("/mapa");
  };
  const goHere = () => { usePlanner.getState().setDest({ name: stopLabelText(label), position: stop.position }); router.dismissAll(); router.navigate("/viaje"); };
  const share = () => void Share.share({ message: `${stopLabelText(label)} en TransMi LIVE`, url: `https://transmilive.com/#/parada/${encodeURIComponent(id)}` });

  // la hoja pasa de la lista de rutas al detalle de una ruta (como en la web)
  const row = sel ? rows.find((r) => r.route.id === sel.routeId && (!sel.direction || r.direction === sel.direction)) : undefined;
  if (sel) return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <ScrollView key="ruta" contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.screen, { paddingTop: space[4], paddingBottom: insets.bottom + space[10] * 2 }]} showsVerticalScrollIndicator={false}>
        <RouteAtStop stopId={id} sel={sel} row={row} now={now} onBack={() => { setBackTo(at.current.y > 0 ? { x: 0, y: at.current.y } : undefined); setSel(null); }} onMap={(buses, follow) => showOnMap({ routeId: sel.routeId, busIds: buses, followBusId: follow })} />
      </ScrollView>
    </View>
  );

  const arrivals = (
    <>
      {alerts.map(({ alert, index }) => (
        <Tap key={index} onPress={() => router.push("/avisos")} accessibilityRole="button" accessibilityLabel={`Aviso: ${alertView(transit, alert).title}`} style={siblings.length > 1 ? styles.alertIn : undefined}>
          <Card style={[{ gap: space[1] }, siblings.length > 1 ? { backgroundColor: c.bg } : null]}>
            <Text style={[type.caption, { color: alert.effect === "noService" ? "#dc2626" : "#d97706" }]}>{alertView(transit, alert).tag}</Text>
            <Text style={[type.headline, { color: c.text }]} numberOfLines={2}>{alertView(transit, alert).title}</Text>
            <Text style={[type.body, { color: c.muted }]} numberOfLines={4}>{alertView(transit, alert).body}</Text>
          </Card>
        </Tap>
      ))}

      {rows.length ? (
        <>
          {siblings.length > 1 ? null : <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>TOCA UNA RUTA PARA VER DE DÓNDE VIENE</Text>}
          {/* los tiempos cambian el orden de las rutas: se reacomodan deslizándose en vez de saltar */}
          {rows.map((r, i) => <Animated.View key={r.route.id + r.direction} entering={enterRow(i)} layout={smoothLayout}><ArrivalRow r={r} now={now} flat={siblings.length > 1} onPress={() => setSel({ routeId: r.route.id, direction: r.direction })} /></Animated.View>)}
          <OtherRoutes stopId={id} skipKeys={rows.map((r) => `${r.route.id}|${r.direction}`).join(",")} flat={siblings.length > 1} />
        </>
      ) : siblings.length > 1 ? (
        <>
          <NoBusNote stopId={id} />
          <OtherRoutes stopId={id} skipKeys="" flat />
        </>
      ) : <NoBuses stopId={id} here={here} down={down} now={now} />}
    </>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <ScrollView key="parada" ref={scroll} scrollEventThrottle={32} onScroll={(e) => { at.current = { y: e.nativeEvent.contentOffset.y, h: e.nativeEvent.layoutMeasurement.height }; }} onLayout={(e) => { at.current.h = e.nativeEvent.layout.height; }}
        contentOffset={backTo} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.screen, { paddingTop: space[4], paddingBottom: insets.bottom + space[10] * 2 }]} showsVerticalScrollIndicator={false}>
        {/* cabecera ilustrada: la estación con la franja de su línea, o el paradero del SITP; el bus que viene entra y se detiene */}
        <SceneHeader kind={scene.kind} busColor={scene.bus} laneColor={scene.lane} long={scene.long} sign={rows[0]?.route.shortName} arrive height={140} />
        <Text style={[type.eyebrow, { color: c.accent }]}>{stopKind(stop).toUpperCase()}</Text>
        <Text style={[type.largeTitle, { color: c.text }]}>{nick || label.title}</Text>
        {nick ? <Text style={[type.caption, { color: c.muted }]}>{label.title}</Text> : null}
        {cable ? (
          <Card style={{ gap: space[1] }}>
            <Text style={[type.caption, { color: c.muted }]}>TRANSMICABLE · SEGÚN HORARIO</Text>
            <Text style={[type.headline, { color: c.text }]}>{cable.text.replace(" (según horario)", "")}</Text>
            <Text style={[type.caption, { color: c.muted }]}>Portal Tunal · Juan Pablo II · Manitas · Mirador del Paraíso. Las cabinas no envían su ubicación: esto sale del horario oficial de TransMilenio.</Text>
            {/* «Voy en el cable»: como «Voy en este bus», con tu ubicación (las cabinas no envían la suya). Un botón por sentido */}
            {cableTrips.map((t) => <PrimaryButton key={t.id} symbol="cablecar.fill" label={`Voy en el cable hacia ${t.to.replace(" · TransMiCable", "")}`} onPress={() => { useRide.getState().set(t.id, null); router.push({ pathname: "/ride/[id]", params: { id: t.id } }); }} />)}
          </Card>
        ) : null}
        <Text style={[type.body, { color: c.muted }]}>
          {siblings.length > 1 && !cable ? (down ? downText().short : places) : `${tag ? `${tag} · ` : ""}`}{siblings.length > 1 && !cable ? "" : cable ? "Estación de TransMiCable" : rows.length ? `${rows.length} ${rows.length === 1 ? "ruta con bus en camino" : "rutas con bus en camino"}${hereCount > rows.length ? ` · ${hereCount} paran aquí` : ""}` : down ? downText().short : "Sin buses acercándose"}
        </Text>

        <View style={styles.actions}>
          <RoundButton symbol="arrow.triangle.turn.up.right.diamond.fill" label="Cómo llegar a esta parada" onPress={goHere} />
          <RoundButton symbol="map.fill" label="Ver en el mapa" onPress={() => showOnMap({ busIds: rows.flatMap((r) => r.buses.map((b) => b.vehicle.id)) })} />
          <RoundButton symbol="square.and.arrow.up" label="Compartir" onPress={share} />
          <RoundButton symbol={fav ? "star.fill" : "star"} label={fav ? "Quitar de favoritos" : "Guardar en favoritos"} onPress={() => toggle(id)} />
          <RoundButton symbol="pencil" label={nick ? `Personalizar parada. Nombre actual: ${nick}` : "Personalizar parada"} onPress={() => router.push({ pathname: "/personalizar/[id]", params: { id } })} />
        </View>
        {/* en una estación, cada vagón se abre ahí mismo con sus buses: lo que cambia queda bajo el dedo y no más abajo, fuera de la pantalla */}
        {siblings.length > 1 ? (
          <>
            <Text style={[type.eyebrow, { color: c.muted, marginTop: space[2] }]}>{/^Plataforma/.test(tag ?? "") ? "ELIGE TU PLATAFORMA" : /^Vagón/.test(tag ?? "") ? "ELIGE TU VAGÓN" : "ELIGE TU PARADA"}</Text>
            <Animated.View layout={smoothLayout} onLayout={(e) => { boardY.current = e.nativeEvent.layout.y; }} style={[styles.board, { backgroundColor: c.card }]}>
              {siblings.map((x, i) => (
                <Wagon key={x.id} stopId={x.id} label={stopTag(x) || stopCode(x) || "Parada"} door={doors.get(x.id)} first={i === 0} open={x.id === id && !shut} next={board.get(x.id)} now={now} down={down}
                  onPress={() => { touched.current = x.id; if (x.id === id) setShut((v) => !v); else { setShut(false); router.setParams({ id: x.id }); } }}
                  onPlace={(y, h) => { if (touched.current === x.id) { touched.current = null; if (x.id === id && !shut) keepInView(boardY.current + y, h); } }}>
                  {arrivals}
                </Wagon>
              ))}
            </Animated.View>
          </>
        ) : arrivals}

        <Tap onPress={() => reportProblem({ what: `parada ${stopLabelText(label)}`, lines: [`ID de la parada: ${id}`, down ? "Estado: sin datos en vivo" : "Estado: en vivo"] })} accessibilityRole="button" accessibilityLabel="Reportar un problema con esta parada" style={{ marginTop: space[4] }}>
          <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>¿Algo no cuadra? Reportar un problema con esta parada</Text>
        </Tap>
      </ScrollView>
    </View>
  );
}

/** El bus más próximo de cada ruta (el 7 puede venir por dos recorridos: cuenta el que llega antes). */
function soonest(list: readonly UpcomingRoute[]): Map<string, UpcomingBus> {
  const out = new Map<string, UpcomingBus>();
  for (const u of list) { const b = u.buses[0], old = out.get(u.route.shortName); if (b && (!old || b.etaAt < old.etaAt)) out.set(u.route.shortName, b); }
  return out;
}

/** Minutos cortos para el tablero: «4 min», «llegando» si le falta menos de uno. */
const shortEta = (b: UpcomingBus, now: number) => (b.stopsAway === 0 ? "por salir" : b.etaAt - now < 60 ? "llegando" : `${Math.round((b.etaAt - now) / 60)} min`);

/** Un vagón o plataforma en el tablero de la estación. Cerrado: sus rutas y en cuánto llega cada una. Abierto: sus buses, ahí mismo. */
function Wagon({ stopId, label, door, first, open, next, now, down, onPress, onPlace, children }: { stopId: string; label: string; door?: string; first: boolean; open: boolean; next?: ReadonlyMap<string, UpcomingBus>; now: number; down: boolean; onPress(): void; onPlace(y: number, height: number): void; children: ReactNode }) {
  const c = useColors();
  const { reduceMotion } = useAccessibility();
  // una ruta con dos sentidos (el 7 que llega y el que sale) se muestra una sola vez; siempre en el mismo orden, para encontrarla de un vistazo
  const seen = new Set<string>(), rs = routesAtStop(transit, stopId).filter((r) => !seen.has(r.shortName) && !!seen.add(r.shortName)).sort((a, b) => a.shortName.localeCompare(b.shortName, "es", { numeric: true }));
  const sign = label.replace(/^(Plataforma|Vagón) /, "");
  const turn = useDerivedValue(() => (reduceMotion ? (open ? 1 : 0) : withTiming(open ? 1 : 0, { duration: 220 })), [open, reduceMotion]);
  const chevron = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value * 180}deg` }] }));
  const say = rs.map((r) => { const b = next?.get(r.shortName); return b ? `${r.shortName} ${b.stopsAway === 0 ? "por salir" : `en ${etaText(b.etaAt, now)}`}` : r.shortName; }).join(", ");
  return (
    <Animated.View layout={smoothLayout} onLayout={(e) => onPlace(e.nativeEvent.layout.y, e.nativeEvent.layout.height)}>
      {first ? null : <View style={[styles.hair, { backgroundColor: c.line }]} />}
      <Tap still onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${label}${door ? `, ${door.toLowerCase()}` : ""}. Rutas ${say}`} style={styles.wagonRow}>
        <View style={[styles.sign, { backgroundColor: open ? c.ink : c.bg }]}><Text style={{ fontSize: sign.length > 3 ? 12 : sign.length > 2 ? 15 : 18, fontWeight: "800", color: open ? c.onInk : c.text }} numberOfLines={1} maxFontSizeMultiplier={1.3}>{sign}</Text></View>
        {open ? (
          <View style={{ flex: 1 }}>
            <Text style={[type.headline, { color: c.text }]}>{label}</Text>
            {door ? <Text style={[type.caption, { color: c.muted }]}>{door}</Text> : null}
          </View>
        ) : (
          <View style={{ flex: 1, gap: 6 }}>
            {door ? <Text style={[type.caption, { color: c.muted }]}>{door}</Text> : null}
            <View style={styles.routeWrap}>
              {rs.slice(0, 12).map((r) => {
                const b = next?.get(r.shortName), near = !!b && b.etaAt - now < 60, old = !!b?.vehicle && now - b.vehicle.reportedAt > 90;   // reporte viejo: va con «≈» y más tenue, como en la lista
                return (
                  <View key={r.id} style={[styles.mini, { opacity: b || down ? 1 : 0.5 }]}>
                    <RouteBadge route={r} />
                    {!b || down ? null : <Text style={[styles.miniEta, { color: near ? c.accent : c.text, opacity: old ? 0.6 : 1 }]} numberOfLines={1} maxFontSizeMultiplier={1.2}>{old ? "≈" : ""}{shortEta(b, now)}</Text>}
                  </View>
                );
              })}
              {rs.length > 12 ? <Text style={[type.caption, { color: c.muted, alignSelf: "center" }]}>+{rs.length - 12}</Text> : null}
            </View>
          </View>
        )}
        <Animated.View style={chevron}><SymbolView name="chevron.down" tintColor={c.muted} size={13} /></Animated.View>
      </Tap>
      {open ? <Animated.View entering={FadeIn.duration(220)} style={styles.wagonBody}>{children}</Animated.View> : null}
    </Animated.View>
  );
}

/** En un vagón abierto sin buses: lo que se sabe, en un renglón. */
function NoBusNote({ stopId }: { stopId: string }) {
  const c = useColors(), say = noBusSay([stopId]);
  return <Text accessibilityLabel={`${say.title}. ${say.detail}`} style={[type.caption, { color: c.muted, marginHorizontal: space[4], marginBottom: space[2] }]}>{say.title}</Text>;
}

/** El recuadro de una fila: tarjeta suelta, o renglón con su línea fina dentro del tablero de una estación. */
function Row({ flat, children }: { flat: boolean; children: ReactNode }) {
  const c = useColors();
  if (!flat) return <Card style={styles.row}>{children}</Card>;
  return <View><View style={[styles.hair, { backgroundColor: c.line }]} /><View style={styles.flat}>{children}</View></View>;
}

/** Una ruta que viene hacia la parada: su hora, cuántas paradas faltan y cuándo llega el siguiente. */
function ArrivalRow({ r, now, flat, onPress }: { r: UpcomingRoute; now: number; flat: boolean; onPress(): void }) {
  const c = useColors();
  const first = r.buses[0]!, next = r.buses[1];
  const soon = first.etaAt - now <= 60, old = !!first.vehicle && now - first.vehicle.reportedAt > 90;
  const mark = first.vehicle ? transit.serviceOf(first.vehicle) : undefined;
  // si la ruta tiene un aviso vigente (desvío, vagón cerrado), una etiqueta corta; el detalle sale al tocar la ruta
  const warn = routeHasAlert(transit, r.route.id) ? routeAlertViews(transit, r.route.id)[0]?.view.short ?? null : null;
  const say = `${first.official || first.stopsAway === 0 ? "" : "aprox. "}${stopsAwayText(first.stopsAway)}${next ? ` · luego ${next.etaAt - now < 60 ? etaText(next.etaAt, now) : `${Math.round((next.etaAt - now) / 60)}\u00a0min`}` : ""}`;   // el siguiente, sin segundos: así cabe en un renglón
  // a la vista, solo lo que ayuda a decidir; a cuántas paradas viene se ve al tocar la ruta
  const sub = first.stopsAway === 0 ? stopsAwayText(0) : [first.official ? "" : "aprox.", next ? `luego en ${next.etaAt - now < 60 ? "menos de 1" : Math.round((next.etaAt - now) / 60)}\u00a0min` : ""].filter(Boolean).join(" · ");
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={`Ruta ${r.route.shortName}${r.headsign ? ` hacia ${r.headsign}` : ""}, ${first.stopsAway === 0 ? "en la plataforma, por salir" : `llega en ${etaText(first.etaAt, now)}`}, ${say}`}>
      <Row flat={flat}>
        <RouteBadge route={r.route} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.arrival}>
            <Text style={[type.headline, { color: c.text, flex: 1 }]} numberOfLines={2}>{r.headsign ? `Hacia ${r.headsign}` : routeTitle(r.route)}</Text>
            {first.stopsAway === 0 ? <Text style={[type.title, { fontSize: 21, color: c.text }]}>Por salir</Text>
              : <Eta at={first.etaAt} prefix={old ? "≈ " : ""} style={[type.title, { fontSize: 21, color: soon ? c.accent : c.text }]} containerStyle={{ opacity: old ? 0.6 : 1 }} />}
          </View>
          {sub ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{sub}</Text> : null}
          {mark?.isLast ? <ServicePill text="Último servicio" tone="#dc2626" /> : mark?.isFirst ? <ServicePill text="Primer servicio" tone="#16a34a" /> : null}
          {warn ? <ServicePill text={warn} tone="#d97706" /> : null}
        </View>
      </Row>
    </Tap>
  );
}

function ServicePill({ text, tone }: { text: string; tone: string }) {
  return <View style={[styles.pill, { borderColor: tone }]}><Text style={[type.caption, { color: tone, fontSize: 11 }]}>{text}</Text></View>;
}

const LEADS = [3, 5, 10] as const;
/** «Avísame cuando venga»: elige cuántos minutos antes y te llega un aviso cuando el bus esté por llegar (se corrige con cada dato nuevo).
 *  Se elige el primer bus que todavía está más lejos que eso: si el próximo llega en 2 min, el aviso es para el siguiente. */
function ComingAlert({ stopId, row, now }: { stopId: string; row: UpcomingRoute; now: number }) {
  const c = useColors();
  const w = useBusWatch((s) => s.w);
  const [lead, setLead] = useState<number>(5);
  const mine = w && w.stopId === stopId && transit.routeFamily(row.route.id).includes(w.routeId) ? w : null;
  const target = row.buses.find((b) => b.stopsAway > 0 && b.etaAt - now > lead * 60 + 30);
  const watched = mine ? row.buses.find((b) => b.vehicle.id === mine.busId) : undefined;
  const start = async () => {
    if (!target) return;
    if (!(await allowAlerts())) { Alert.alert("Activa las notificaciones", "Para avisarte cuando venga el bus, permite las notificaciones de TransMi LIVE en los ajustes del teléfono."); return; }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    await cancelComing();
    useBusWatch.getState().set({ stopId, routeId: row.route.id, busId: target.vehicle.id, minutes: lead, since: now });
    void tipOnce("coming", 400);      // la primera vez se explica cómo funciona el aviso
  };
  const stop = () => { void cancelComing(); useBusWatch.getState().clear(); };
  if (mine) return (
    <Card style={{ gap: space[2] }}>
      <View style={{ flexDirection: "row", gap: space[2], alignItems: "center" }}>
        <SymbolView name="bell.fill" tintColor={c.accent} size={16} />
        <Text style={[type.headline, { color: c.text, flex: 1 }]}>Te avisamos {mine.minutes} min antes</Text>
      </View>
      <Text style={[type.body, { color: c.muted }]}>{watched ? `Cuando el ${row.route.shortName} que llega en ${etaText(watched.etaAt, now)} esté a ${mine.minutes} min de aquí.` : `El bus que esperabas ya no aparece en los datos; el aviso queda a la última hora calculada.`} Con la app cerrada la hora es aproximada.</Text>
      <Tap onPress={stop} accessibilityRole="button" accessibilityLabel="Cancelar el aviso"><Text style={[type.headline, { color: c.accent }]}>Cancelar el aviso</Text></Tap>
    </Card>
  );
  return (
    <Card style={{ gap: space[2] }}>
      <Text style={[type.headline, { color: c.text }]}>Avísame cuando venga</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space[2] }}>
        {LEADS.map((m) => <Chip key={m} label={`${m} min`} selected={lead === m} onPress={() => setLead(m)} />)}
      </View>
      {target ? <PrimaryButton symbol="bell.fill" label={`Avisarme ${lead} min antes`} onPress={() => void start()} />
        : <Text style={[type.caption, { color: c.muted }]}>El próximo bus llega en menos de {lead} min: mejor ve saliendo ya.</Text>}
    </Card>
  );
}

/** Detalle de una ruta en la parada: el próximo bus y los siguientes, y el recorrido que le falta al bus hasta aquí. */
function RouteAtStop({ stopId, sel, row, now, onBack, onMap }: { stopId: string; sel: { routeId: string; direction: string }; row?: UpcomingRoute; now: number; onBack(): void; onMap(busIds: string[], follow: string | null): void }) {
  const c = useColors();
  const stop = transit.stopById(stopId);
  const route = transit.routeById(sel.routeId);
  const color = route ? SYSTEM_COLOR[route.system] : c.accent;
  const shape = transit.network.shapes.get(sel.routeId)?.find((s) => s.direction === (row?.direction ?? sel.direction)) ?? (sel.direction ? undefined : transit.network.shapes.get(sel.routeId)?.find((s) => s.stopIds.includes(stopId)));
  const j = shape ? shape.stopIds.indexOf(stopId) : -1;
  const hero: UpcomingBus | undefined = row?.buses[0];
  const heroNext = hero ? transit.nextStopOf(hero.vehicle, nowMs())?.stop : undefined;
  const nextIdx = (b: UpcomingBus) => (shape ? shape.stopIds.indexOf(b.vehicle.lastStopId ?? "") + 1 : -1);   // la parada que sigue a la última
  const ks = row && shape ? row.buses.map(nextIdx).filter((k) => k > 0) : [];
  const kmin = ks.length ? Math.min(...ks) : j;
  const path = shape && j >= 0 ? shape.stopIds.slice(Math.max(0, kmin), j + 1) : [];
  const ids = row ? row.buses.map((b) => b.vehicle.id) : [];

  return (
    <>
      <Tap onPress={onBack} accessibilityRole="button" accessibilityLabel="Volver a la parada" style={styles.back}>
        <SymbolView name="chevron.left" tintColor={c.accent} size={16} /><Text style={[type.headline, { color: c.accent }]}>{stopText(stop, "Parada")}</Text>
      </Tap>
      <View style={styles.head}>
        {route ? <RouteBadge route={route} /> : null}
        <View style={{ flex: 1 }}>
          <Text style={[type.title, { color: c.text }]} numberOfLines={2}>{shape?.headsign ? `Hacia ${shape.headsign}` : route ? routeTitle(route) : ""}</Text>
          <Text style={[type.caption, { color: c.muted }]}>{route ? systemFullLabel(route.system) : ""} · llega a {stopText(stop)}</Text>
        </View>
      </View>
      {route ? <RouteAlerts routeId={route.id} max={1} /> : null}

      {!row || !hero ? <RouteEmpty route={route} stopId={stopId} /> : (
        <>
          {transit.serviceOf(hero.vehicle)?.isLast ? <Card><Text style={[type.caption, { color: "#dc2626" }]}>ÚLTIMO SERVICIO</Text><Text style={[type.body, { color: c.text }]}>Es el último viaje programado de hoy en esta ruta: después de este no hay más buses.</Text></Card>
            : transit.serviceOf(hero.vehicle)?.isFirst ? <Card><Text style={[type.caption, { color: "#16a34a" }]}>PRIMER SERVICIO</Text><Text style={[type.body, { color: c.text }]}>Es el primer viaje programado de hoy en esta ruta.</Text></Card> : null}

          <View style={[styles.hero, { backgroundColor: color }]}>
            <Text style={[type.eyebrow, { color: "#ffffff", opacity: 0.8 }]}>PRÓXIMO BUS</Text>
            {hero.stopsAway === 0 ? <Text style={[type.number, { color: "#ffffff" }]}>Por salir</Text> : (
              <View style={styles.heroTime}>
                <Eta at={hero.etaAt} style={[type.number, { color: "#ffffff" }]} />
                {!hero.official ? <Text style={[type.title, { color: "#ffffff" }]}> aprox.</Text> : null}
              </View>
            )}
            {now - hero.vehicle.reportedAt > 90 ? <Text style={[type.caption, { color: "#ffffff", opacity: 0.85 }]}>Dato de hace {Math.round((now - hero.vehicle.reportedAt) / 60)} min</Text> : null}
            <Text style={[type.body, { color: "#ffffff" }]}>{hero.stopsAway <= 0 ? "Está en la plataforma, a punto de salir." : hero.stopsAway <= 1 ? "Ya va hacia esta parada." : `Ahora va hacia ${stopText(heroNext, "su próxima parada")}, ${stopsAwayText(hero.stopsAway)} de aquí.`}</Text>
            {frequencyText(row.buses.map((b) => b.etaAt), now) ? <Text style={[type.caption, { color: "#ffffff", opacity: 0.9 }]}>{frequencyText(row.buses.map((b) => b.etaAt), now)}</Text> : null}
            <View style={styles.heroActs}>
              <Tap onPress={() => onMap(ids, hero.vehicle.id)} accessibilityRole="button" accessibilityLabel="Seguir este bus" style={[styles.heroBtn, { backgroundColor: "#ffffff" }]}><Text style={[type.headline, { color: "#111111" }]}>Seguir este bus</Text></Tap>
              <Tap onPress={() => onMap(ids, null)} accessibilityRole="button" accessibilityLabel="Ver en el mapa" style={[styles.heroBtn, { backgroundColor: "rgba(255,255,255,0.22)" }]}><Text style={[type.headline, { color: "#ffffff" }]}>Ver en el mapa</Text></Tap>
            </View>
          </View>

          <ComingAlert stopId={stopId} row={row} now={now} />

          {row.buses.length > 1 ? (
            <>
              <Text style={[type.eyebrow, { color: c.muted, marginTop: space[2] }]}>LOS SIGUIENTES</Text>
              <Card style={{ gap: space[3] }}>
                {row.buses.slice(1).map((b, i) => (
                  <View key={b.vehicle.id} style={styles.next}>
                    <View style={{ flex: 1 }}>
                      <Text style={[type.headline, { color: c.text }]}>{etaText(b.etaAt, now)}{!b.official ? <Text style={[type.caption, { color: c.muted }]}> aprox.</Text> : null}</Text>
                      <Text style={[type.caption, { color: c.muted }]}>Bus {i + 2} · {stopsAwayText(b.stopsAway)}</Text>
                    </View>
                    {transit.serviceOf(b.vehicle)?.isLast ? <ServicePill text="Último servicio" tone="#dc2626" /> : null}
                  </View>
                ))}
              </Card>
            </>
          ) : null}

          {path.length > 1 ? (
            <>
              <Text style={[type.eyebrow, { color: c.muted, marginTop: space[2] }]}>RECORRIDO HASTA TU PARADA</Text>
              <View>
                {path.map((sid, i) => {
                  const at = row.buses.filter((b) => shape?.stopIds[nextIdx(b)] === sid);
                  const last = i === path.length - 1;
                  return (
                    <View key={sid} style={styles.tl}>
                      <View style={styles.tlRail}>
                        <View style={[styles.tlLine, { backgroundColor: color, top: i === 0 ? "50%" : 0, bottom: last ? "50%" : 0 }]} />
                        <View style={[styles.tlDot, { backgroundColor: last ? color : c.card, borderColor: color }]} />
                      </View>
                      <View style={{ flex: 1, paddingVertical: space[2] }}>
                        <Text style={[type.body, { color: c.text, fontWeight: last || at.length ? "700" : "400" }]}>{stopText(transit.stopById(sid), sid)}</Text>
                        {last ? <Text style={[type.caption, { color: color }]}>tu parada</Text> : null}
                        {at.length ? (
                          <View style={[styles.busHere, { backgroundColor: color + "22" }]}>
                            <SymbolView name="bus.fill" tintColor={color} size={13} />
                            <Text style={[type.caption, { color, fontWeight: "700" }]}>{at.length === 1 ? "Un bus va hacia aquí" : `${at.length} buses van hacia aquí`}</Text>
                          </View>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>
            </>
          ) : null}
        </>
      )}
    </>
  );
}

/** La ruta no tiene buses hacia esta parada: se dice por qué (terminó, hoy no pasa, aún no empieza o no hay datos) y cuándo vuelve. */
function RouteEmpty({ route, stopId }: { route?: Route; stopId: string }) {
  const c = useColors();
  const { title, detail: text } = noBusSay([stopId], route ? [route.id] : undefined);
  return <Card><Text style={[type.headline, { color: c.text }]}>{title}</Text><Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>{text}</Text></Card>;
}

/** Las demás rutas que paran aquí aunque ahora no tengan un bus acercándose: así siempre se sabe cuáles pasan, y cuándo según el horario. */
function OtherRoutes({ stopId, skipKeys, flat = false }: { stopId: string; skipKeys: string; /** Dentro del tablero de una estación: renglones en vez de tarjetas. */ flat?: boolean }) {
  const c = useColors();
  const skip = useMemo(() => new Set(skipKeys.split(",")), [skipKeys]);
  const down = liveDown();
  const items = useMemo(() => {
    const day = transit.serviceEnds.dayAt(nowSec() * 1000);
    const sched = new Map<string, number>(), more = new Map<string, number[]>();
    if (transit.departures.size) for (const p of transit.departures.nextAt(stopId, day.type, day.secs, 3)) if (p.times[0] != null) { sched.set(`${p.routeId}|${p.direction}`, p.times[0]); more.set(`${p.routeId}|${p.direction}`, p.times.slice(0, 3)); }
    const seen = new Set<string>(), out: { route: Route; headsign: string; key: string; state?: string; next?: number; lastStart?: number; firstStart?: number; nextFirst?: number; times?: number[]; every?: number; inMin?: number }[] = [];
    for (const [routeId, shapes] of transit.network.shapes) {
      const route = transit.routeById(routeId);
      if (!route) continue;
      for (const sh of shapes) {
        const key = `${routeId}|${sh.direction}`;
        if (!sh.stopIds.includes(stopId) || skip.has(key)) continue;
        const dup = `${route.shortName}|${sh.headsign}`;
        if (seen.has(dup)) continue;
        seen.add(dup);
        const st = transit.routeStatus(routeId, nowMs());
        out.push({ route, headsign: sh.headsign, key, state: st?.state, next: sched.get(key), inMin: sched.has(key) ? Math.round((sched.get(key)! - day.secs) / 60) : undefined, times: more.get(key), every: transit.departures.headwayAt(routeId, day.type, day.secs), lastStart: st?.state === "ended" ? st.lastStart : undefined, nextFirst: st?.nextFirstStart, firstStart: st?.state === "before" ? st.firstStart : undefined });
      }
    }
    const rank = (x: { state?: string }) => (x.state === "ended" || x.state === "before" ? 1 : 0);
    // primero las que pasan antes según el horario; las que no tienen hora, por nombre
    return out.sort((a, b) => rank(a) - rank(b) || (a.next ?? Infinity) - (b.next ?? Infinity) || a.route.shortName.localeCompare(b.route.shortName, "es", { numeric: true })).slice(0, 40);
  }, [stopId, skip, transit.version]);   // eslint-disable-line react-hooks/exhaustive-deps
  if (!items.length) return null;
  return (
    <>
      {flat ? null : <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>{down ? "HORARIO PROGRAMADO (APROXIMADO)" : "TAMBIÉN PARAN AQUÍ"}</Text>}
      {down ? <Text style={[type.caption, { color: c.muted, marginTop: -space[1], marginHorizontal: flat ? space[4] : 0 }]}>No son buses en vivo: son las horas a las que deberían pasar según el horario de TransMilenio.</Text> : null}
      {items.map((x) => {
        const off = x.state === "ended" || x.state === "before";
        const sub = x.state === "ended" ? `Ya no hay más buses hoy${x.nextFirst != null ? ` · el próximo sale a las ${clockOfDay(x.nextFirst)}` : x.lastStart != null ? ` · el último salió a las ${clockOfDay(x.lastStart)}` : ""}`
          : x.state === "before" ? `Aún no empieza${x.firstStart != null ? ` · primer bus a las ${clockOfDay(x.firstStart)}` : ""}`
          // sin datos en vivo (sin internet, o TransMilenio no envía): lo que dice el horario, que sí está guardado en el teléfono
          : down && x.times?.length ? `Según el horario: ${x.times.map(clockOfDay).join(" · ")}${x.every ? ` · pasa cada ${Math.max(1, Math.round(x.every / 60))} min aprox.` : ""}`
          : x.next != null ? `Aún sin bus en camino · según el horario pasa a las ${(x.times ?? [x.next]).slice(0, 2).map(clockOfDay).join(" y ")}${x.inMin != null && x.inMin <= 90 ? ` (en unos ${Math.max(1, x.inMin)} min)` : ""}` : down ? "Sin horario publicado para esta ruta" : "Sin bus acercándose ahora";
        // en el tablero, lo justo: la hora según el horario o que no hay bus (VoiceOver oye la frase completa)
        const brief = x.state === "ended" ? "Terminó por hoy" : x.state === "before" ? (x.firstStart != null ? `Primer bus ${clockOfDay(x.firstStart)}` : "Aún no empieza") : x.next != null ? `Programado · ${clockOfDay(x.next)}` : down ? "Sin horario publicado" : "Sin bus por ahora";
        return (
          <Tap key={x.key} onPress={() => router.push({ pathname: "/route/[id]", params: { id: x.route.id } })} accessibilityRole="button" accessibilityLabel={`Ruta ${x.route.shortName}${x.headsign ? ` hacia ${x.headsign}` : ""}. ${sub}`} style={{ opacity: off ? 0.55 : 1 }}>
            <Row flat={flat}>
              <RouteBadge route={x.route} />
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{x.headsign ? `Hacia ${x.headsign}` : routeTitle(x.route)}</Text>
                <Text style={[type.caption, { color: c.muted }]} numberOfLines={2}>{flat ? brief : sub}</Text>
              </View>
              {flat ? null : <SymbolView name="chevron.right" tintColor={c.muted} size={13} />}
            </Row>
          </Tap>
        );
      })}
    </>
  );
}

/** Parada sin buses acercándose: se explica, se muestra el horario programado y las rutas que pasan (las que no están en servicio, atenuadas). */
function NoBuses({ stopId, here, down, now }: { stopId: string; here: Route[]; down: boolean; now: number }) {
  const c = useColors();
  const day = transit.serviceEnds.dayAt(nowSec() * 1000);
  const scheduled = transit.departures.size ? transit.departures.nextAt(stopId, day.type, day.secs, 3).slice(0, 8) : [];
  const byName = new Map<string, Route>();
  for (const r of here) if (!byName.has(r.shortName)) byName.set(r.shortName, r);
  const state = (r: Route) => transit.routeStatus(r.id, nowMs())?.state;
  const routes = [...byName.values()].sort((a, b) => Number(state(a) === "ended") - Number(state(b) === "ended") || a.shortName.localeCompare(b.shortName, "es", { numeric: true })).slice(0, 24);
  const say = noBusSay([stopId]);
  void now;
  return (
    <>
      <Card>
        <Text style={[type.headline, { color: c.text }]}>{say.title}</Text>
        <Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>
          {say.detail}
        </Text>
      </Card>
      {scheduled.length ? (
        <>
          <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>PRÓXIMOS SEGÚN EL HORARIO</Text>
          {scheduled.map((s) => {
            const r = transit.routeById(s.routeId);
            const end = transit.departures.terminusOf(s.routeId, s.direction), head = end ? stopText(transit.stopById(end), end) : undefined;
            return (
              <Card key={s.routeId + s.direction} style={styles.row}>
                {r ? <RouteBadge route={r} /> : null}
                <View style={{ flex: 1 }}>
                  <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{head ? `Hacia ${head}` : r ? routeTitle(r) : s.routeId}</Text>
                  <Text style={[type.caption, { color: c.muted }]}>{s.times.map(clockOfDay).join(" · ")}</Text>
                </View>
              </Card>
            );
          })}
          <Text style={[type.caption, { color: c.muted }]}>Son horas programadas, no buses en vivo: la hora real puede variar.</Text>
        </>
      ) : null}
      {routes.length ? (
        <>
          <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>RUTAS QUE PASAN POR AQUÍ</Text>
          <View style={styles.routeWrap}>
            {routes.map((r) => { const st = state(r); return <Tap key={r.id} onPress={() => router.push({ pathname: "/route/[id]", params: { id: r.id } })} accessibilityRole="button" accessibilityLabel={`Ruta ${r.shortName}${st === "ended" ? ", ya terminó hoy" : st === "before" ? ", aún no empieza" : ""}`} style={{ opacity: st === "ended" || st === "before" ? 0.4 : 0.8 }}><RouteBadge route={r} /></Tap>; })}
          </View>
          <Text style={[type.caption, { color: c.muted }]}>Más tenues: ya terminaron o aún no empiezan hoy.</Text>
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  heroTime: { flexDirection: "row", alignItems: "baseline", flexWrap: "wrap" },
  screen: { padding: space[5], gap: space[3] },
  actions: { flexDirection: "row", gap: space[3], marginVertical: space[2] },
  busHere: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", paddingHorizontal: 9, height: 24, borderRadius: 12, marginTop: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: space[3] },
  arrival: { flexDirection: "row", alignItems: "center", gap: space[2] },
  pill: { alignSelf: "flex-start", borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: space[2], minHeight: 20, justifyContent: "center" },
  back: { flexDirection: "row", alignItems: "center", gap: space[1], alignSelf: "flex-start" },
  head: { flexDirection: "row", alignItems: "center", gap: space[3] },
  hero: { borderRadius: radius.xl, borderCurve: "continuous", padding: space[5], gap: space[1] },
  heroActs: { flexDirection: "row", gap: space[2], marginTop: space[3] },
  heroBtn: { flex: 1, minHeight: 48, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: space[2] },
  next: { flexDirection: "row", alignItems: "center", gap: space[3] },
  tl: { flexDirection: "row", gap: space[3], minHeight: 44 },
  tlRail: { width: 18, alignItems: "center" },
  tlLine: { position: "absolute", width: 3, left: 7.5 },
  tlDot: { position: "absolute", top: "50%", marginTop: -7, width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  routeWrap: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  board: { borderRadius: radius.lg, borderCurve: "continuous", overflow: "hidden" },
  hair: { height: StyleSheet.hairlineWidth, marginLeft: space[4] },
  wagonRow: { flexDirection: "row", alignItems: "center", gap: space[3], paddingHorizontal: space[4], paddingVertical: space[3], minHeight: 68 },
  sign: { width: 44, height: 44, paddingHorizontal: 2, borderRadius: radius.sm, borderCurve: "continuous", alignItems: "center", justifyContent: "center" },
  mini: { alignItems: "center", gap: 3, minWidth: 52 },
  miniEta: { fontSize: 12, fontWeight: "600", fontVariant: ["tabular-nums"] },
  wagonBody: { paddingBottom: space[2] },
  flat: { flexDirection: "row", alignItems: "center", gap: space[3], paddingHorizontal: space[4], paddingVertical: space[3] },
  alertIn: { paddingHorizontal: space[3], paddingBottom: space[2] },
});
