import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useRide } from "@/ride";
import { SYSTEM_LABEL, busLook, departureText, routeTitle, systemFullLabel } from "@transmi/domain";
import { rideShownArrival, shapeToward } from "@transmi/application";
import { rideSequence } from "@/virtualRide";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { untilText } from "@/format";
import { stopText } from "@/stopname";
import { reportProblem } from "@/report";
import { Card, PrimaryButton, Tap } from "@/ui/kit";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { RouteAlerts } from "@/ui/RouteAlerts";
import { RouteBadge } from "@/ui/RouteBadge";
import { RideScene } from "@/ui/RideScene";
import { CableScene } from "@/ui/CableScene";
import { Eta } from "@/ui/Eta";
import { SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";

/** Hoja de un bus: a qué ruta pertenece, cuál es su próxima parada y en cuánto llega. */
export default function BusSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets(), { width } = useWindowDimensions();
  useTransitVersion();
  const now = useNow() / 1000;
  // si ya vas en este bus (marcaste dónde te bajas), su ficha es la de tu viaje: no tiene sentido volver a ofrecer «Voy en este bus»
  const riding = useRide((s) => s.busId === id && !!s.alightId);
  if (riding || id.startsWith("gps:")) return <Redirect href={{ pathname: "/ride/[id]", params: { id } }} />;
  const v = transit.fleet.get(id);
  if (!v) return <View style={[styles.screen, { flex: 1, backgroundColor: c.bg, paddingTop: space[4], paddingBottom: insets.bottom + space[6] }]}><CloseToolbar /><Text style={[type.headline, { color: c.text, marginTop: space[6] }]}>{transit.lastBatchAt == null ? "Cargando el bus…" : "Este bus dejó de reportar"}</Text><Text style={[type.body, { color: c.muted }]}>Puede haber terminado su recorrido.</Text></View>;
  const r = transit.routeOf(v), ns = transit.nextStopOf(v, nowMs());
  const age = Math.max(1, Math.round(now - v.reportedAt)), left = departureText(transit.departureOf(v));
  const seq = rideSequence(v), toward = seq ? shapeToward(transit, seq.shape) : "", silent = age > 120, color = SYSTEM_COLOR[v.system];
  const plate = v.plate?.trim() ?? "", name = v.label || v.id;
  const stops = seq ? seq.shape.stopIds.slice(seq.index + 1, seq.index + 4).map((stopId, i) => { const index = seq.index + 1 + i; return { id: stopId, index, at: rideShownArrival(transit, v, seq.shape, seq.index, null, index, nowMs()) }; }) : [];
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.screen, { paddingTop: space[4], paddingBottom: insets.bottom + space[10] }]} showsVerticalScrollIndicator={false}>
        {/* lo primero es el bus andando, el mismo de «Voy en este bus»: con solo texto parecía la ficha de una parada (el dueño, 2026-12-29) */}
        <View style={{ marginHorizontal: -space[5], marginBottom: -space[2] }}>
          {v.system === "cable" ? <CableScene moving={!silent} width={width} /> : <RideScene look={busLook({ system: v.system, yellow: r?.yellow })} long={v.system === "troncal"} color={color} moving={!silent} width={width} />}
        </View>
        <View style={styles.head}>
          <View style={styles.tags}>
            {r ? <RouteBadge route={r} /> : null}
            {plate ? <View style={styles.plate} accessible accessibilityLabel={`Bus de placa ${plate}`}><Text style={styles.plateText} maxFontSizeMultiplier={1.3}>{plate}</Text></View> : null}
          </View>
          <Text style={[type.largeTitle, { color: c.text, textAlign: "center" }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>{toward ? `Hacia ${toward}` : r ? routeTitle(r) : SYSTEM_LABEL[v.system]}</Text>
          <Text style={[type.caption, { color: c.muted }]}>{systemFullLabel(v.system)}{plate ? "" : ` · bus ${name}`}</Text>
        </View>
        <RouteAlerts routeId={v.routeId} />
        <Card>
          {stops.length ? stops.map((s, i) => {
            const stop = transit.stopById(s.id);
            return (
              <View key={s.index} style={styles.tl} accessible accessibilityLabel={`${i === 0 ? "Próxima parada: " : ""}${stopText(stop, s.id)}, ${untilText(s.at, now)}`}>
                <View style={styles.tlRail}>
                  <View style={[styles.tlLine, { backgroundColor: color, top: i === 0 ? "50%" : 0, bottom: i === stops.length - 1 ? "50%" : 0 }]} />
                  <View style={[styles.tlDot, { backgroundColor: i === 0 ? color : c.card, borderColor: color }]} />
                </View>
                <View style={{ flex: 1 }}>
                  {i === 0 ? <Text style={[type.eyebrow, { color: c.muted }]}>PRÓXIMA PARADA</Text> : null}
                  <Text style={[i === 0 ? type.headline : type.body, { color: i === 0 ? c.text : c.muted }]} numberOfLines={2}>{stopText(stop, s.id)}</Text>
                </View>
                <Eta at={s.at} style={[i === 0 ? type.headline : type.body, { color: i === 0 ? c.accent : c.muted }]} />
              </View>
            );
          }) : (
            <>
              <Text style={[type.eyebrow, { color: c.muted }]}>PRÓXIMA PARADA</Text>
              <Text style={[type.title, { color: c.text }]}>{ns?.stop ? stopText(ns.stop) : "—"}</Text>
              {ns?.arrivalAt ? <Text style={[type.body, { color: c.muted }]}>{untilText(ns.arrivalAt, now)}</Text> : null}
            </>
          )}
        </Card>
      {/* con cuánto retraso salió: un detalle, no cómo va ahora (ver domain/transit/delay.ts) */}
      <Text style={[type.caption, { color: c.muted, paddingHorizontal: space[2] }]}>Último reporte hace {age < 120 ? `${age} s` : `${Math.round(age / 60)} min`}{left ? ` · ${left}` : ""}</Text>
      <PrimaryButton label="Voy en este bus" a11y="Voy en este bus: ver sus próximas paradas y tiempos" onPress={() => {
        // queda registrado que vas en este bus (pantalla de bloqueo / aviso fijo con la próxima parada, «Vas en este bus» en el mapa); antes
        // solo abría la pantalla del viaje. Si ya ibas en otro bus, ese viaje se reemplaza
        const r = useRide.getState();
        if (r.busId !== id) r.set(id, null);
        router.replace({ pathname: "/ride/[id]", params: { id } });
      }} />
      {r ? <PrimaryButton tone="ink" label="Ver la ruta" onPress={() => router.replace({ pathname: "/route/[id]", params: { id: r.id } })} /> : null}
      <Tap onPress={() => reportProblem({ what: `bus ${v.plate || v.label || v.id} (ruta ${r?.shortName ?? v.routeId})` })} accessibilityRole="button" accessibilityLabel="Reportar un problema con este bus" style={{ alignSelf: "center", marginTop: space[2] }}>
        <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>Reportar un problema con este bus</Text>
      </Tap>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: space[5], gap: space[3], paddingTop: space[6] },
  head: { alignItems: "center", gap: space[1], marginBottom: space[2] },
  tags: { flexDirection: "row", alignItems: "center", gap: space[2], marginBottom: space[1] },
  // como la placa blanca de los buses de servicio público
  plate: { height: 30, paddingHorizontal: 9, borderRadius: 7, borderCurve: "continuous", borderWidth: 1.5, borderColor: "#111114", backgroundColor: "#ffffff", justifyContent: "center" },
  plateText: { color: "#111114", fontSize: 15, fontWeight: "800", letterSpacing: 1, includeFontPadding: false },
  tl: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 50 },
  tlRail: { width: 14, alignSelf: "stretch", alignItems: "center" },
  tlLine: { position: "absolute", width: 3, left: 5.5 },
  tlDot: { position: "absolute", top: "50%", marginTop: -7, width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  btn: { minHeight: 54, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", marginTop: space[2] },
});
