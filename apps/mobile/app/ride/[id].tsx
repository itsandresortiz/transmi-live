import { useEffect, useMemo, useRef } from "react";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { allowAlerts } from "@/notify";
import { shareAvailable, useShareRides } from "@/shareRide";
import { useRide } from "@/ride";
import { useTrip } from "@/trip";
import { SymbolView } from "@/ui/Symbol";
import { rideShownArrival } from "@transmi/application";
import { rideSnapOf } from "@/rideSnap";
import { isVirtualRide, linkedBusOf, rideSequence, rideVehicle, virtualParts, wasLinked } from "@/virtualRide";
import { SYSTEM_LABEL, busLook, routeTitle } from "@transmi/domain";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { etaText } from "@/format";
import { hm } from "@/planner/format";
import { stopText } from "@/stopname";
import { useMapFocus } from "@/map/focus";
import { Card, PrimaryButton, Tap } from "@/ui/kit";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { RouteAlerts } from "@/ui/RouteAlerts";
import { RouteBadge } from "@/ui/RouteBadge";
import { RideScene } from "@/ui/RideScene";
import { tipOnce } from "@/tips";
import { CableScene } from "@/ui/CableScene";
import { SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";
import { Eta } from "@/ui/Eta";

const MAX_STOPS = 30;

/** «Voy en este bus»: las próximas paradas del bus con la hora estimada de llegada a cada una. Tocando una se marca donde bajas y la app avisa (vibración) antes de llegar. */
export default function Ride() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  useTransitVersion();
  const now = useNow() / 1000;
  const rideBus = useRide((st) => st.busId), rideStop = useRide((st) => st.alightId);
  const alightId = rideBus === id ? rideStop : null;      // el destino marcado solo cuenta si es para este bus
  const rideTotal = useRide((st) => st.total);
  // ¿este bus es un tramo del viaje de «Cómo llegar» que sigues? (te bajas donde ese tramo termina)
  const tripDest = useTrip((st) => (st.it && alightId && st.it.legs.some((l) => l.kind === "ride" && l.alight.id === alightId) ? st.dest : null));
  const setAlightId = (stop: string | null, total = 0) => { if (stop) { void allowAlerts(); useRide.getState().set(id, stop, total); } else useRide.getState().clear(); };
  // «Voy en este bus» también es seguirlo: al cerrar esta ventana, el mapa lo acompaña y deja arriba su tarjeta
  useEffect(() => { if (id && useMapFocus.getState().followBusId !== id) useMapFocus.getState().set({ followBusId: id }); }, [id]);
  // el viaje con GPS encontró su bus en los datos (ver RideWatcher): la pantalla pasa a ese bus
  // (o al revés: tu bus dejó de reportar y el viaje pasó a seguirte con tu ubicación)
  useEffect(() => { if (rideBus && rideBus !== id && linkedBusOf(id) === rideBus) router.setParams({ id: rideBus }); }, [id, rideBus]);
  const v = rideVehicle(id);
  // la primera vez: hoja de consejo («marca tu parada y te avisamos»)
  const hasBus = !!v;
  useEffect(() => { if (hasBus) void tipOnce("ride", 700); }, [hasBus]);
  // compartir por dónde va el bus viene encendido: se dice con una línea discreta más abajo (sin ventana), con su «Apagar»
  const sharing = useShareRides((st) => st.on);
  const virtual = isVirtualRide(id);
  const found = !virtual && rideBus === id && wasLinked(id);
  const r = v ? transit.routeOf(v) : undefined;
  // la ruta del bus se recuerda: cuando deja de reportar, «Sigo en el bus» abre «¿En qué bus vas?» con esa ruta (antes iba vacía)
  const lastRoute = useRef<string | null>(null);
  if (r) lastRoute.current = r.id;
  const routeForGps = r?.id ?? lastRoute.current ?? (isVirtualRide(id) ? virtualParts(id)?.routeId : undefined) ?? null;
  const seq = v ? rideSequence(v) : undefined;
  const color = v ? SYSTEM_COLOR[v.system] : c.accent;

  // si vas en este bus y tu GPS lo confirma, las paradas y tiempos se cuentan desde donde vas tú (el reporte del bus llega ~1 min tarde)
  const mine = v && rideBus === id ? rideSnapOf(id, nowMs()) : null;
  const snap = mine && seq && mine.shape === seq.shape ? mine : null;
  const reached = seq ? (snap ? Math.max(seq.index, snap.nextIndex - 1) : seq.index) : 0;
  const stops = useMemo(() => {
    if (!v || !seq) return [];
    const out: { id: string; index: number; at: number }[] = [];
    const last = Math.min(seq.shape.stopIds.length - 1, reached + MAX_STOPS);
    for (let j = reached + 1; j <= last; j++) out.push({ id: seq.shape.stopIds[j]!, index: j, at: rideShownArrival(transit, v, seq.shape, seq.index, snap, j, nowMs()) });
    return out;
  }, [v, seq?.shape, seq?.index, reached, Math.floor(now / 5)]);   // eslint-disable-line react-hooks/exhaustive-deps

  const left = alightId && seq ? seq.shape.stopIds.indexOf(alightId, Math.max(0, seq.index)) - reached : null;
  const showOnMap = () => { useMapFocus.getState().set({ stopId: null, routeId: r?.id ?? null, busIds: v ? [v.id] : [], followBusId: v?.id ?? null }); router.dismissAll(); router.navigate("/mapa"); };

  if (!v) return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      <CloseToolbar />
      <Text style={[type.headline, { color: c.text, marginTop: space[6] }]}>{transit.lastBatchAt == null ? "Cargando el bus…" : "Este bus dejó de reportar"}</Text>
      <Text style={[type.body, { color: c.muted }]}>Puede haber terminado su recorrido. Revisa por la ventana del bus.</Text>
      {/* el aviso de bajada se puede quitar aunque el bus ya no aparezca */}
      {transit.lastBatchAt != null ? <View style={{ marginTop: space[5] }}><PrimaryButton label="Sigo en el bus: seguirme con mi ubicación" symbol="location.fill" a11y="Sigo en el bus: seguirme con mi ubicación" onPress={() => router.replace({ pathname: "/enbus", params: routeForGps ? { route: routeForGps } : {} })} /></View> : null}
      {alightId && transit.lastBatchAt != null ? <View style={{ marginTop: space[3] }}><PrimaryButton tone="ink" label="Quitar el aviso" symbol="bell.slash" a11y="Quitar el aviso de bajada" onPress={() => { setAlightId(null); router.back(); }} /></View> : null}
    </View>
  );
  const silent = now - v.reportedAt > 120;
  const next = stops[0];
  const nextStop = next ? transit.stopById(next.id) : undefined;
  const arrived = left != null && left <= 0;
  // barra de avance: paradas desde que marcaste dónde bajas (como mucho 14 segmentos a la vista)
  const segments = Math.max(rideTotal, left ?? 0), done = Math.max(0, segments - Math.max(0, left ?? 0)), shown = Math.min(14, segments);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.screen, { paddingTop: space[4], paddingBottom: insets.bottom + space[10] * 2 }]} showsVerticalScrollIndicator={false}>
        {/* si la ruta en la que vas tiene un desvío o un vagón cerrado, se avisa arriba mientras esté vigente */}
        <RouteAlerts routeId={v.routeId} max={1} />
        {!seq || !next ? (
          <>
            <View style={styles.head}>
              {r ? <RouteBadge route={r} /> : null}
              <Text style={[type.title, { color: c.text, flex: 1 }]} numberOfLines={2}>{r ? routeTitle(r) : SYSTEM_LABEL[v.system]}</Text>
            </View>
            <Card><Text style={[type.headline, { color: c.text }]}>No podemos ubicar este bus en su ruta</Text><Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>TransMilenio no nos da suficiente información de este viaje para calcular sus próximas paradas.</Text></Card>
          </>
        ) : (
          <>
            {/* como un tablero de a bordo: a dónde llegas, la vía corriendo y lo que falta */}
            <View style={{ alignItems: "center", gap: 4 }}>
              <Text style={[type.title, { color: c.text, textAlign: "center" }]} numberOfLines={2}>{arrived ? "¡Llegaste!" : `Llegando a ${transit.labelOf(nextStop ?? { id: next.id, code: "", name: next.id, position: v.position }).title}`}</Text>
              <View style={styles.sub}>
                {r ? <RouteBadge route={r} /> : null}
                {seq.shape.headsign ? <Text style={[type.body, { color: c.muted }]} numberOfLines={1}>hacia {seq.shape.headsign} · </Text> : null}
                <Eta at={next.at} style={[type.body, { color: c.accent, fontWeight: "700" }]} />
              </View>
            </View>

            <View style={{ marginHorizontal: -space[5], marginTop: -space[2] }}>
              {v.system === "cable" ? <CableScene moving={!arrived} width={width} /> : <RideScene look={busLook({ system: v.system, yellow: r?.yellow })} long={v.system === "troncal"} color={color} moving={!arrived && !silent} width={width} />}
            </View>

            {virtual && v.system === "cable" ? <Card><Text style={[type.headline, { color: c.text }]}>Te seguimos con tu ubicación</Text><Text style={[type.body, { color: c.muted }]}>Las cabinas del cable no envían su ubicación: mientras tengas la app abierta, las estaciones y los tiempos se cuentan desde donde vas tú.</Text></Card>
              : found ? <Card><Text style={[type.headline, { color: c.text }]}>Encontramos tu bus</Text><Text style={[type.body, { color: c.muted }]}>{`Tu bus volvió a aparecer en los datos de TransMilenio${v.plate ? ` (placa ${v.plate})` : ""}. Seguimos contando las paradas desde tu ubicación y tu aviso de bajada sigue igual.`}</Text></Card>
              : virtual && wasLinked(id) ? <Card><Text style={[type.headline, { color: c.text }]}>Te seguimos con tu ubicación</Text><Text style={[type.body, { color: c.muted }]}>Tu bus dejó de enviar su ubicación a TransMilenio. Mientras tengas la app abierta, las paradas y los tiempos se cuentan desde donde vas tú; cuando vuelva a reportar, lo retomamos solos. Tu aviso de bajada sigue igual.</Text></Card>
              : virtual ? <Card><Text style={[type.headline, { color: c.text }]}>Te seguimos con tu ubicación</Text><Text style={[type.body, { color: c.muted }]}>Este bus no aparece en los datos de TransMilenio en este momento. Mientras tengas la app abierta, el bus va donde vas tú y las paradas se cuentan desde ahí.</Text></Card> : null}
            {silent ? <Card><Text style={[type.headline, { color: "#d97706" }]}>Perdimos la señal de este bus</Text><Text style={[type.body, { color: c.muted }]}>Hace {Math.round((now - v.reportedAt) / 60)} min que no reporta. Los tiempos son aproximados.</Text></Card> : null}

            {shareAvailable() && sharing && rideBus === id ? (
              <View style={styles.share}>
                <SymbolView name="bus.fill" tintColor={c.muted} size={13} />
                <Text style={[type.caption, { color: c.muted, flexShrink: 1 }]}>Compartes por dónde va este bus, de forma anónima.</Text>
                <Tap onPress={() => useShareRides.getState().set(false)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Dejar de compartir por dónde va este bus"><Text style={[type.caption, { color: c.accent, fontWeight: "700" }]}>Apagar</Text></Tap>
              </View>
            ) : null}
            <View style={[styles.info, { backgroundColor: c.cardAlt }]}>
              <SymbolView name="info.circle.fill" tintColor={c.muted} size={22} />
              <Text style={[type.body, { color: c.text, flex: 1 }]}>
                {alightId && left != null
                  ? left <= 0 ? "Es tu parada. Prepárate para bajar." : left === 1 ? `La siguiente es la tuya: ${stopText(transit.stopById(alightId), alightId)}.` : `Bajas en ${stopText(transit.stopById(alightId), alightId)}: faltan ${left} paradas, ${etaText(rideShownArrival(transit, v, seq.shape, seq.index, snap, reached + left, nowMs()), now)}.`
                  : `${stopText(nextStop, next.id)} es la próxima parada. Toca en la lista la parada donde bajas y te avisamos antes de llegar.`}
              </Text>
            </View>

            {alightId && left != null && segments > 0 ? (
              <View style={{ gap: space[2] }}>
                <View style={styles.progressTop}>
                  <Text style={[type.headline, { color: c.text }]}>Trayecto</Text>
                  <Text style={[type.headline, { color: c.text, fontVariant: ["tabular-nums"] }]}>{done} / {segments} paradas</Text>
                </View>
                <View style={styles.segments} accessible accessibilityLabel={`Llevas ${done} de ${segments} paradas`}>
                  {Array.from({ length: shown }, (_, i) => <View key={i} style={[styles.segment, { backgroundColor: i < Math.round((done / segments) * shown) ? color : c.cardAlt }]} />)}
                </View>
                <Tap onPress={() => setAlightId(null)} accessibilityRole="button" accessibilityLabel="Quitar mi parada de bajada" style={[styles.pillBtn, { backgroundColor: c.cardAlt }]}>
                  <SymbolView name="bell.slash" tintColor={c.text} size={16} /><Text style={[type.headline, { color: c.text }]}>Quitar el aviso</Text>
                </Tap>
              </View>
            ) : null}

            <Text style={[type.eyebrow, { color: c.muted, marginTop: space[2] }]}>PRÓXIMAS PARADAS</Text>
            <View>
              {stops.map((s, i) => {
                const lastRow = i === stops.length - 1, mine = s.id === alightId;
                const stop = transit.stopById(s.id);
                return (
                  <Tap key={s.id + s.index} onPress={() => { setAlightId(mine ? null : s.id, i + 1); void Haptics.selectionAsync(); }} accessibilityRole="button" accessibilityState={{ selected: mine }}
                    accessibilityLabel={`${stopText(stop, s.id)}, ${etaText(s.at, now)}${mine ? ", aquí bajas" : ", tocar para marcarla como donde bajas"}`} style={styles.tl}>
                    <View style={styles.tlRail}>
                      <View style={[styles.tlLine, { backgroundColor: color, top: i === 0 ? "50%" : 0, bottom: lastRow ? "50%" : 0 }]} />
                      <View style={[styles.tlDot, { backgroundColor: mine ? color : c.card, borderColor: color }]} />
                    </View>
                    <View style={{ flex: 1, paddingVertical: space[2] }}>
                      <Text style={[type.body, { color: c.text, fontWeight: mine || i === 0 ? "700" : "400" }]} numberOfLines={2}>{stopText(stop, s.id)}</Text>
                      {mine ? <Text style={[type.caption, { color }]}>aquí bajas</Text> : null}
                    </View>
                    <View style={{ alignItems: "flex-end", justifyContent: "center", paddingLeft: space[2] }}>
                      <Eta at={s.at} style={[type.headline, { color: i === 0 ? c.accent : c.text }]} />
                      <Text style={[type.caption, { color: c.muted }]}>{hm(s.at)}</Text>
                    </View>
                  </Tap>
                );
              })}
            </View>
            <Text style={[type.caption, { color: c.muted }]}>Tiempos estimados con la posición de este bus y lo que tardan los buses en cada parada; pueden cambiar.</Text>
          </>
        )}

        <PrimaryButton tone="ink" symbol="location.fill" label="Seguir en el mapa" onPress={showOnMap} />
        {/* este bus es un tramo del viaje de «Cómo llegar» que sigues: desde aquí se vuelve al viaje completo (los pasos que faltan al bajarte) */}
        {tripDest != null ? <PrimaryButton tone="ink" symbol="list.bullet" label="Ver todo el viaje" a11y={`Ver todos los pasos del viaje hacia ${tripDest || "tu destino"}`} onPress={() => router.push("/trip")} /> : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: space[5], gap: space[3] },
  head: { flexDirection: "row", alignItems: "center", gap: space[3] },
  sub: { flexDirection: "row", alignItems: "center", gap: space[2] },
  info: { flexDirection: "row", alignItems: "center", gap: space[3], padding: space[4], borderRadius: radius.lg, borderCurve: "continuous" },
  progressTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  segments: { flexDirection: "row", gap: 5 },
  segment: { flex: 1, height: 26, borderRadius: 7, borderCurve: "continuous" },
  share: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: -space[2] },
  pillBtn: { minHeight: 50, borderRadius: radius.pill, flexDirection: "row", gap: space[2], alignItems: "center", justifyContent: "center", marginTop: space[1] },
  btn: { minHeight: 54, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", flexDirection: "row", gap: space[2], marginTop: space[2] },
  tl: { flexDirection: "row", gap: space[3], minHeight: 52 },
  tlRail: { width: 18, alignItems: "center" },
  tlLine: { position: "absolute", width: 3, left: 7.5 },
  tlDot: { position: "absolute", top: "50%", marginTop: -7, width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
});
