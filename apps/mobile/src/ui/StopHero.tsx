import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { type Route, SYSTEM_LABEL } from "@transmi/domain";
import { tidyName } from "@transmi/application";
import { nowSec } from "@/clock";
import { etaText } from "@/format";
import { clockOfDay } from "@/lastService";
import { Eta } from "@/ui/Eta";
import { BusScene } from "@/ui/BusApproach";
import { RouteBadge } from "@/ui/RouteBadge";
import { Card, Tap, smoothLayout } from "@/ui/kit";
import { SymbolView } from "@/ui/Symbol";
import { SYSTEM_COLOR, space, type, useColors } from "@/ui/theme";

export interface HeroBus { key: string; route: Route; headsign: string; /** Horas de llegada de sus próximos buses (segundos), la primera es la más cercana. */ at: number[] }
export interface HeroStop {
  id: string; name: string; sub: string; eyebrow: string;
  buses: HeroBus[]; scheduled?: { route: Route; time: number; first?: boolean }; lastText?: string;
}

/** La tarjeta principal de Inicio: una parada y sus dos próximos buses viniendo hacia ti, cada uno con su tiempo; debajo, sus rutas.
 *  Mismo lenguaje que el paso actual del viaje (`app/trip.tsx`): rótulo rojo, estado a la derecha y la cuenta grande. */
export function StopHero({ stop: s, width, live, emptyText, onPress }: { stop: HeroStop; width: number; /** Los datos son de ahora: solo así se dice «En vivo». */ live: boolean; emptyText: string; onPress(): void }) {
  const c = useColors();
  const top = s.buses[0], third = s.buses[2], now = nowSec();
  const say = s.buses.length ? s.buses.slice(0, 3).map((b) => `${b.route.shortName} ${etaText(b.at[0]!, now)}`).join(", ") : s.scheduled ? `${s.scheduled.first ? "primer bus" : "según el horario"} ${s.scheduled.route.shortName} ${clockOfDay(s.scheduled.time)}` : emptyText;
  return (
    <Tap still onPress={onPress} accessibilityRole="button" accessibilityLabel={`${s.eyebrow}. ${s.name}. ${say}${s.lastText ? `. ${s.lastText}` : ""}`} style={{ width }}>
      <Card style={styles.card}>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={[type.eyebrow, { color: c.accent }]} numberOfLines={1}>{s.eyebrow}</Text>
            <Text style={[type.title, { color: c.text }]} numberOfLines={1}>{s.name}</Text>
            {s.sub ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{s.sub}</Text> : null}
          </View>
          {top && live ? <View style={[styles.pill, { backgroundColor: "#16a34a22" }]}><Text style={[type.caption, { color: c.dark ? "#4ade80" : "#15803d", fontWeight: "700" }]}>En vivo</Text></View>
            : <SymbolView name="chevron.right" tintColor={c.muted} size={13} />}
        </View>
        {top ? (
          <>
            <View style={styles.bleed}><BusScene buses={s.buses.slice(0, 2).map((b) => ({ key: b.key, route: b.route, at: b.at[0]! }))} /></View>
            <View style={styles.routes}>
              {s.buses.slice(0, 2).map((b, i) => {
                const solid = i === 0, ink = solid ? "#ffffff" : c.text, soft = solid ? "rgba(255,255,255,.92)" : c.muted;
                const later = b.at[1] ? Math.max(1, Math.round((b.at[1] - now) / 60)) : 0;
                return (
                  <Animated.View key={b.key} layout={smoothLayout} entering={FadeIn.duration(220)} style={[styles.route, { backgroundColor: solid ? SYSTEM_COLOR[b.route.system] : c.cardAlt }]}>
                    <View style={styles.routeTop}>
                      <Text style={[type.title, { color: ink, flexShrink: 1 }]} numberOfLines={1}>{b.route.shortName}</Text>
                      <View style={[styles.go, { backgroundColor: solid ? "#ffffff" : SYSTEM_COLOR[b.route.system] }]}><SymbolView name="arrow.right" tintColor={solid ? SYSTEM_COLOR[b.route.system] : "#ffffff"} size={13} /></View>
                    </View>
                    <Text style={[type.caption, { color: ink, fontWeight: "600" }]} numberOfLines={1}>{b.headsign ? tidyName(b.headsign) : b.route.system === "troncal" ? "TransMilenio" : SYSTEM_LABEL[b.route.system]}</Text>
                    <Text style={[type.caption, { color: soft }]} numberOfLines={1}>{later ? `Luego en ${later} min` : "Próximo bus"}</Text>
                  </Animated.View>
                );
              })}
            </View>
            {third ? (
              <View style={styles.line}>
                <RouteBadge route={third.route} />
                <Text style={[type.caption, { color: c.muted, flex: 1, fontSize: 14 }]} numberOfLines={1}>{third.headsign ? `Hacia ${tidyName(third.headsign)}` : "También viene"}</Text>
                <Eta at={third.at[0]!} style={[type.headline, { color: c.text }]} />
              </View>
            ) : null}
          </>
        ) : s.scheduled ? (
          <View>
            <View style={styles.line}><RouteBadge route={s.scheduled.route} /><Text style={[type.body, { color: c.muted, flex: 1 }]} numberOfLines={1}>{s.scheduled.first ? "Primer bus" : "Según el horario"}</Text></View>
            <Text style={[type.number, { color: c.text, marginTop: space[1] }]} numberOfLines={1} adjustsFontSizeToFit>{clockOfDay(s.scheduled.time)}</Text>
          </View>
        ) : <Text style={[type.body, { color: c.muted }]}>{emptyText}</Text>}
        {s.lastText ? <Text style={[type.caption, { color: c.dark ? "#fbbf24" : "#b45309" }]} numberOfLines={2}>{s.lastText}</Text> : null}
      </Card>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { flexGrow: 1, gap: space[3], minHeight: 190 },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space[3] },
  pill: { paddingHorizontal: space[3], paddingVertical: 5, borderRadius: 999 },
  line: { flexDirection: "row", alignItems: "center", gap: space[3] },
  // la calle va de lado a lado de la tarjeta (`Card` tiene margen interior)
  bleed: { marginHorizontal: -space[4], marginTop: -space[2] },
  routes: { flexDirection: "row", gap: space[2] },
  route: { flex: 1, borderRadius: 16, borderCurve: "continuous", padding: space[3], gap: 2 },
  routeTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space[2], marginBottom: 2 },
  go: { width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center" },
});
