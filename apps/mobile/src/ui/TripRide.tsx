import { useMemo } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { rideShownArrival } from "@transmi/application";
import { busLook } from "@transmi/domain";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useRide } from "@/ride";
import { rideSnapOf } from "@/rideSnap";
import { isVirtualRide, rideSequence, rideVehicle } from "@/virtualRide";
import { stopText } from "@/stopname";
import { hm } from "@/planner/format";
import { useMapFocus } from "@/map/focus";
import { Eta } from "@/ui/Eta";
import { RouteBadge } from "@/ui/RouteBadge";
import { RideScene } from "@/ui/RideScene";
import { CableScene } from "@/ui/CableScene";
import { Card, PrimaryButton, Tap } from "@/ui/kit";
import { SymbolView } from "@/ui/Symbol";
import { SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";

/**
 * «Voy en este bus» dentro del viaje de «Cómo llegar»: cuando sigues un viaje y te subes al bus, todo va en una sola pantalla
 * (la del viaje). Arriba, como un tablero de a bordo: a qué parada llegas, la escena del bus, cuántas paradas faltan para bajarte y
 * las próximas paradas con su hora. El aviso de bajada y la parada los pone el viaje (la parada de bajada de este tramo).
 */
export function TripRide({ busId, alightId, now, step }: { busId: string; alightId: string; now: number; /** «PASO 2 DE 3»: en qué parte del viaje vas. */ step?: string }) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const total = useRide((s) => s.total);
  const v = rideVehicle(busId);
  const seq = v ? rideSequence(v) : undefined;
  const mine = v ? rideSnapOf(busId, nowMs()) : null;
  const snap = mine && seq && mine.shape === seq.shape ? mine : null;
  const reached = seq ? (snap ? Math.max(seq.index, snap.nextIndex - 1) : seq.index) : 0;
  const ai = seq ? seq.shape.stopIds.indexOf(alightId, Math.max(0, seq.index)) : -1;
  // las paradas que faltan hasta la tuya (y no más: después de bajarte sigue el paso siguiente del viaje)
  const stops = useMemo(() => {
    if (!v || !seq || ai < 0) return [];
    const out: { id: string; at: number }[] = [];
    for (let j = reached + 1; j <= ai; j++) out.push({ id: seq.shape.stopIds[j]!, at: rideShownArrival(transit, v, seq.shape, seq.index, snap, j, nowMs()) });
    return out;
  }, [v, seq?.shape, seq?.index, reached, ai, Math.floor(now / 5)]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (!v || !seq) return (
    <Card style={{ gap: space[1] }}>
      <Text style={[type.headline, { color: c.text }]}>Vas en el bus</Text>
      <Text style={[type.body, { color: c.muted }]}>{transit.lastBatchAt == null ? "Cargando el bus…" : "No vemos tu bus en los datos ahora. Te avisamos para bajarte con la hora prevista."}</Text>
    </Card>
  );

  const r = transit.routeOf(v), color = SYSTEM_COLOR[v.system];
  const left = ai >= 0 ? ai - reached : null, arrived = left != null && left <= 0;
  const next = stops[0], nextStop = next ? transit.stopById(next.id) : undefined;
  const silent = now - v.reportedAt > 120 && !isVirtualRide(busId);
  const segments = Math.max(total, left ?? 0), done = Math.max(0, segments - Math.max(0, left ?? 0)), shown = Math.min(14, segments);
  const alight = transit.stopById(alightId);
  const showOnMap = () => { useMapFocus.getState().set({ stopId: null, routeId: r?.id ?? null, busIds: [v.id], followBusId: v.id }); router.dismissAll(); router.navigate("/mapa"); };

  return (
    <View style={{ gap: space[3] }}>
      {/* encabezado como el de «Ahora»: en qué paso vas, a qué parada llegas y en cuánto */}
      <View style={{ gap: space[1] }}>
        <Text style={[type.eyebrow, { color: c.accent }]}>VAS EN EL BUS{step ? ` · ${step}` : ""}</Text>
        <View style={styles.sub}>
          {r ? <RouteBadge route={r} /> : null}
          {seq.shape.headsign ? <Text style={[type.body, { color: c.muted, flex: 1 }]} numberOfLines={1}>hacia {seq.shape.headsign}</Text> : <View style={{ flex: 1 }} />}
        </View>
        <Text style={[type.title, { color: c.text }]} numberOfLines={2}>
          {arrived ? "¡Bájate aquí!" : next ? `Próxima parada: ${transit.labelOf(nextStop ?? { id: next.id, code: "", name: next.id, position: v.position }).title}` : "En camino"}
        </Text>
        {/* antes decía «Llegando a …» y debajo otra vez «llegando»: ahora el título nombra la parada y la cifra dice cuándo */}
        {next && !arrived ? <Eta at={next.at} format={(t) => (t === "llegando" ? "Llegando" : t)} style={[type.number, { color: c.text }]} /> : null}
      </View>

      <View style={{ marginHorizontal: -space[5] }}>
        {v.system === "cable" ? <CableScene moving={!arrived} width={width} /> : <RideScene look={busLook({ system: v.system, yellow: r?.yellow })} long={v.system === "troncal"} color={color} moving={!arrived && !silent} width={width} />}
      </View>

      {isVirtualRide(busId) ? <Text style={[type.caption, { color: c.muted, textAlign: "center" }]}>Tu bus no aparece en los datos de TransMilenio: te seguimos con tu ubicación mientras la app esté abierta.</Text> : null}
      {silent ? <Text style={[type.caption, { color: "#d97706", textAlign: "center" }]}>Hace {Math.round((now - v.reportedAt) / 60)} min que tu bus no reporta: los tiempos son aproximados.</Text> : null}

      {/* una sola tarjeta: cuánto llevas hasta tu parada y las paradas que faltan, con su hora */}
      {(left != null && segments > 0) || stops.length ? (
        <Card style={{ gap: space[3] }}>
          {left != null && segments > 0 ? (
            <View style={{ gap: space[2] }}>
              <View style={styles.progressTop}>
                <Text style={[type.headline, { color: c.text, flex: 1 }]} numberOfLines={2}>{arrived ? `Es tu parada: ${stopText(alight, alightId)}` : left === 1 ? `La siguiente es la tuya: ${stopText(alight, alightId)}` : `Bajas en ${stopText(alight, alightId)}`}</Text>
                <Text style={[type.caption, { color: c.muted, fontVariant: ["tabular-nums"] }]}>{arrived ? "" : `faltan ${left}`}</Text>
              </View>
              <View style={styles.segments} accessible accessibilityLabel={`Llevas ${done} de ${segments} paradas`}>
                {Array.from({ length: shown }, (_, i) => <View key={i} style={[styles.segment, { backgroundColor: i < Math.round((done / segments) * shown) ? color : c.cardAlt }]} />)}
              </View>
            </View>
          ) : null}
          {stops.length ? (
            <View>
              {stops.slice(0, 6).map((s, i, list) => {
                const stop = transit.stopById(s.id), mineStop = s.id === alightId;
                return (
                  <View key={s.id + i} style={[styles.row, i < list.length - 1 ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line } : null]}>
                    <View style={[styles.dot, { borderColor: color, backgroundColor: mineStop ? color : "transparent" }]} />
                    <View style={{ flex: 1 }}>
                      <Text style={[type.body, { color: c.text, fontWeight: mineStop || i === 0 ? "700" : "400" }]} numberOfLines={1}>{stopText(stop, s.id)}</Text>
                      {mineStop ? <Text style={[type.caption, { color }]}>aquí bajas</Text> : null}
                    </View>
                    <View style={{ alignItems: "flex-end" }}>
                      <Eta at={s.at} style={[type.headline, { color: i === 0 ? c.accent : c.text }]} />
                      <Text style={[type.caption, { color: c.muted }]}>{hm(s.at)}</Text>
                    </View>
                  </View>
                );
              })}
              {stops.length > 6 ? <Text style={[type.caption, { color: c.muted, paddingTop: space[2] }]}>y {stops.length - 6} paradas más hasta la tuya</Text> : null}
            </View>
          ) : null}
          <Tap onPress={showOnMap} accessibilityRole="button" accessibilityLabel="Ver tu bus en el mapa, con lo que falta hasta tu parada" style={[styles.link, { borderTopColor: c.line }]}>
            <SymbolView name="location.fill" tintColor={c.accent} size={13} />
            <Text style={[type.caption, { color: c.accent, fontSize: 14, fontWeight: "600" }]}>Seguir el bus en el mapa</Text>
          </Tap>
        </Card>
      ) : <PrimaryButton tone="ink" symbol="location.fill" label="Seguir el bus en el mapa" onPress={showOnMap} a11y="Ver tu bus en el mapa, con lo que falta hasta tu parada" />}
    </View>
  );
}

const styles = StyleSheet.create({
  sub: { flexDirection: "row", alignItems: "center", gap: space[2] },
  progressTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space[2] },
  segments: { flexDirection: "row", gap: 5 },
  segment: { flex: 1, height: 22, borderRadius: 7, borderCurve: "continuous" },
  row: { flexDirection: "row", alignItems: "center", gap: space[3], paddingVertical: space[2] },
  link: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[2] },
  dot: { width: 14, height: 14, borderRadius: radius.pill, borderWidth: 3 },
});
