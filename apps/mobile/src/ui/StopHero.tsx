import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn, type SharedValue, useAnimatedStyle } from "react-native-reanimated";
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
import { SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";

export interface HeroBus { key: string; route: Route; headsign: string; /** Horas de llegada de sus próximos buses (segundos), la primera es la más cercana. */ at: number[] }
/** Una pasada según el horario: `time` en segundos del día; `wait`, cuánto falta si es hoy; `day`, si hoy ya no pasa, qué día vuelve y por qué. */
export interface HeroScheduled { key: string; route: Route; headsign: string; time: number; wait?: number; day?: { word: string; why: string } }
export interface HeroStop {
  id: string; name: string; sub: string; eyebrow: string;
  buses: HeroBus[]; scheduled: HeroScheduled[]; /** Rutas que paran ahí: se muestran si no viene ninguna. */ routes: Route[]; lastText?: string;
}

/** Hacia dónde va; si no se sabe, de qué sistema es. */
const whereTo = (b: { route: Route; headsign: string }) => (b.headsign ? tidyName(b.headsign) : b.route.system === "troncal" ? "TransMilenio" : SYSTEM_LABEL[b.route.system]);
/** «en 25 min»; si falta más de una hora basta con la hora. */
const waitText = (x: HeroScheduled) => (x.wait == null || x.wait > 3600 ? "" : x.wait < 60 ? "ya casi" : `en ${Math.round(x.wait / 60)} min`);
/** Subtítulos que no dicen nada nuevo («Parada» bajo una parada): se quitan para no gastar un renglón. */
const PLAIN_SUB = new Set(["Parada", "Paradero", "Portal", "Estación"]);

/** La tarjeta principal de Inicio: una parada y sus dos próximos buses viniendo hacia ti, cada uno con su tiempo; debajo, sus rutas.
 *  Mismo lenguaje que el paso actual del viaje (`app/trip.tsx`): rótulo rojo, estado a la derecha y la cuenta grande. */
export function StopHero({ stop: s, width, live, emptyText, height, onHeight, onPress }: { stop: HeroStop; width: number; /** Los datos son de ahora: solo así se dice «En vivo». */ live: boolean; emptyText: string; /** Alto que se muestra: el de la tarjeta que se está viendo. */ height: SharedValue<number>; /** Avisa cuánto mide de verdad lo de adentro. */ onHeight(h: number): void; onPress(): void }) {
  const c = useColors();
  const shell = useAnimatedStyle(() => ({ height: height.value }));
  const top = s.buses[0], next = s.scheduled[0], third = s.buses[2], now = nowSec();
  const later = (b: HeroBus) => (b.at[1] ? Math.max(1, Math.round((b.at[1] - now) / 60)) : 0);
  const say = s.buses.length ? s.buses.slice(0, 3).map((b) => `${b.route.shortName} ${etaText(b.at[0]!, now)}`).join(", ") : next ? `${next.day ? `${next.day.why}. Primer bus ${next.day.word}` : "según el horario"} ${s.scheduled.map((x) => `${x.route.shortName} ${clockOfDay(x.time)}`).join(", ")}` : `${emptyText}. ${s.routes.length ? `Paran aquí: ${s.routes.slice(0, 10).map((r) => r.shortName).join(", ")}` : ""}`;
  return (
    <Tap still onPress={onPress} accessibilityRole="button" accessibilityLabel={`${s.eyebrow}. ${s.name}. ${say}${s.lastText ? `. ${s.lastText}` : ""}`} style={{ width }}>
      {/* todas toman el alto de la que se está viendo: así ninguna queda con un hueco por ser más corta que las demás */}
      <Card style={styles.card}><Animated.View style={[styles.clip, shell]}><View style={styles.inner} onLayout={(e) => onHeight(Math.ceil(e.nativeEvent.layout.height))}>
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={[type.eyebrow, { color: c.accent }]} numberOfLines={1}>{s.eyebrow}</Text>
            <Text style={[type.title, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{s.name}</Text>
            {s.sub && !PLAIN_SUB.has(s.sub) ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{s.sub}</Text> : null}
          </View>
          {top && live ? <View style={[styles.pill, { backgroundColor: "#16a34a22" }]}><Text style={[type.caption, { color: c.dark ? "#4ade80" : "#15803d", fontWeight: "700" }]}>En vivo</Text></View>
            : <SymbolView name="chevron.right" tintColor={c.muted} size={13} />}
        </View>
        {top && s.buses.length === 1 ? (
          // un solo bus: él a la izquierda y sus datos al lado, para que no quede una calle vacía de lado a lado
          <View style={styles.solo}>
            <View style={styles.soloScene}><BusScene buses={[{ key: top.key, route: top.route, at: top.at[0]! }]} /></View>
            <View style={styles.soloInfo}>
              <View style={[styles.route, styles.soloTile, { backgroundColor: SYSTEM_COLOR[top.route.system] }]}>
                <Text style={[type.title, { color: "#ffffff" }]} numberOfLines={1} adjustsFontSizeToFit>{top.route.shortName}</Text>
                <Text style={[type.caption, { color: "#ffffff", fontWeight: "600" }]} numberOfLines={2}>{whereTo(top)}</Text>
              </View>
              <View style={[styles.route, styles.soloTile, { backgroundColor: c.cardAlt }]}>
                <Text style={[type.eyebrow, { color: c.muted }]}>LUEGO</Text>
                <Text style={[later(top) ? type.headline : type.caption, { color: later(top) ? c.text : c.muted }]} numberOfLines={2}>{later(top) ? `En ${later(top)} min` : "Aún no hay otro en camino"}</Text>
              </View>
            </View>
          </View>
        ) : top ? (
          <>
            <View style={styles.bleed}><BusScene buses={s.buses.slice(0, 2).map((b) => ({ key: b.key, route: b.route, at: b.at[0]! }))} /></View>
            <View style={styles.routes}>
              {s.buses.slice(0, 2).map((b, i) => {
                const solid = i === 0, ink = solid ? "#ffffff" : c.text, soft = solid ? "rgba(255,255,255,.92)" : c.muted, min = later(b);
                return (
                  <Animated.View key={b.key} layout={smoothLayout} entering={FadeIn.duration(220)} style={[styles.route, { flex: 1, backgroundColor: solid ? SYSTEM_COLOR[b.route.system] : c.cardAlt }]}>
                    <Text style={[type.headline, { color: ink, fontSize: 19, fontWeight: "800" }]} numberOfLines={1}>{b.route.shortName}</Text>
                    {b.headsign || !min ? <Text style={[type.caption, { color: ink, fontWeight: "600" }]} numberOfLines={1}>{whereTo(b)}</Text> : null}
                    {min ? <Text style={[type.caption, { color: soft }]} numberOfLines={1}>Luego en {min} min</Text> : null}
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
        ) : next ? (
          // sin buses en vivo: el próximo del horario en grande y los que siguen, para que la tarjeta sirva también de noche
          <View style={styles.fill}>
            <View style={[styles.route, styles.nextTile, { backgroundColor: SYSTEM_COLOR[next.route.system] }]}>
              <View style={{ flex: 1 }}>
                <Text style={[type.eyebrow, { color: "#ffffff" }]} numberOfLines={1}>{next.day ? `PRIMER BUS · ${next.day.word.replace(/^el /, "").toUpperCase()}` : "SEGÚN EL HORARIO"}</Text>
                <Text style={[type.title, { color: "#ffffff" }]} numberOfLines={1}>{next.route.shortName}</Text>
                <Text style={[type.caption, { color: "#ffffff", fontWeight: "600" }]} numberOfLines={1}>{whereTo(next)}</Text>
              </View>
              <View style={{ alignItems: "flex-end" }}>
                <Text style={[type.title, { color: "#ffffff", fontVariant: ["tabular-nums"] }]} numberOfLines={1}>{clockOfDay(next.time)}</Text>
                {next.day || waitText(next) ? <Text style={[type.caption, { color: "#ffffff" }]} numberOfLines={1}>{next.day?.why ?? waitText(next)}</Text> : null}
              </View>
            </View>
            {s.scheduled.length > 1 ? (
              <View style={styles.rows}>
                {s.scheduled.slice(1).map((x, i) => (
                  <View key={x.key} style={[styles.line, styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}>
                    <RouteBadge route={x.route} />
                    <Text style={[type.caption, { color: c.muted, flex: 1 }]} numberOfLines={1}>{whereTo(x)}</Text>
                    <Text style={[type.headline, { color: c.text, fontVariant: ["tabular-nums"] }]}>{clockOfDay(x.time)}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        ) : (
          <View style={styles.fill}>
            <View style={[styles.route, styles.nextTile, { backgroundColor: c.cardAlt }]}>
              <SymbolView name="bus.fill" tintColor={c.muted} size={20} />
              <Text style={[type.headline, { color: c.text, flex: 1 }]} numberOfLines={2}>{emptyText}</Text>
            </View>
            {s.routes.length ? (
              <View style={{ gap: space[2] }}>
                <Text style={[type.eyebrow, { color: c.muted }]}>PARAN AQUÍ</Text>
                <View style={styles.badges}>
                  {s.routes.slice(0, s.routes.length > 10 ? 9 : 10).map((r) => <RouteBadge key={r.id} route={r} />)}
                  {s.routes.length > 10 ? <Text style={[type.caption, { color: c.muted }]}>+{s.routes.length - 9} más</Text> : null}
                </View>
              </View>
            ) : null}
          </View>
        )}
        {s.lastText ? <Text style={[type.caption, { color: c.dark ? "#fbbf24" : "#b45309" }]} numberOfLines={2}>{s.lastText}</Text> : null}
      </View></Animated.View></Card>
    </Tap>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0 },
  clip: { overflow: "hidden", borderRadius: radius.lg, borderCurve: "continuous" },
  inner: { position: "absolute", top: 0, left: 0, right: 0, padding: space[4], gap: space[3] },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space[3] },
  pill: { paddingHorizontal: space[3], paddingVertical: 5, borderRadius: 999 },
  line: { flexDirection: "row", alignItems: "center", gap: space[3] },
  // la calle va de lado a lado de la tarjeta (`Card` tiene margen interior)
  bleed: { marginHorizontal: -space[4], marginTop: -space[2] },
  routes: { flexDirection: "row", gap: space[2] },
  route: { borderRadius: 16, borderCurve: "continuous", paddingHorizontal: space[3], paddingVertical: 10, gap: 1 },
  fill: { gap: space[3] },
  nextTile: { paddingVertical: space[3], flexDirection: "row", alignItems: "center", gap: space[3] },
  rows: { marginBottom: -space[1] },
  row: { paddingVertical: 7 },
  badges: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: space[2] },
  solo: { flexDirection: "row", gap: space[2] },
  soloScene: { flex: 1, borderRadius: 16, borderCurve: "continuous", overflow: "hidden" },
  soloInfo: { flex: 1, gap: space[2] },
  soloTile: { flex: 1, justifyContent: "center" },
});
