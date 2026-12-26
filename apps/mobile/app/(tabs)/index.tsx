import { useEffect, useMemo, useRef, useState } from "react";
import { Easing, useSharedValue, withTiming } from "react-native-reanimated";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SymbolView } from "@/ui/Symbol";
import { router } from "expo-router";
import { transit } from "@/composition-root";
import { useAccessibility } from "@/accessibility";
import { useNow, useTransitVersion } from "@/hooks";
import { dayWord, lastBusSoon, liveLevel, nearestStops, nextService, passHeadsign, savedRouteFamilies, searchAlerts, shapeToward, siblingStops, upcomingAtStop, routesAtStop } from "@transmi/application";
import type { Route } from "@transmi/domain";
import { clockOfDay, downText } from "@/lastService";
import { stopKind, stopTag } from "@/stopname";
import { nowMs, nowSec } from "@/clock";
import { locateQuietly } from "@/location";
import { meters } from "@/planner/format";
import { ListRow } from "@/ui/ListRow";
import { StopHero, type HeroBus, type HeroScheduled, type HeroStop } from "@/ui/StopHero";
import { useActiveMessages } from "@/messages";
import { useSaved } from "@/favorites";
import { liveDown } from "@/lastService";
import { useDemo } from "@/demo";
import { usePlanner } from "@/planner/store";
import { RouteBadge } from "@/ui/RouteBadge";
import { Card, IconDot, RoundButton, SectionTitle, Skeleton, Tap, PAGE } from "@/ui/kit";
import { TripBanner } from "@/ui/TripBanner";
import { useIsFocused } from "expo-router";
import { lift, radius, space, type, useColors } from "@/ui/theme";

/** Alto de la tarjeta principal mientras se mide lo de adentro. */
const HERO_H = 240;

const greeting = () => {
  const h = Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hour12: false, timeZone: "America/Bogota" }).format(new Date()));
  return h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";
};

/** «Sábado, 26 de dic», en hora de Bogotá. */
const today = () => { const t = new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "short", timeZone: "America/Bogota" }); return t.charAt(0).toUpperCase() + t.slice(1); };

/** Lo que viene a una parada (o a todos los vagones de una estación), por ruta y sentido (en una estación la misma ruta suele venir hacia los dos lados: son dos filas, cada una con su destino). */
function busesAt(ids: readonly string[]): HeroBus[] {
  const best = new Map<string, HeroBus>();
  for (const id of ids) for (const u of upcomingAtStop(transit, id, nowSec(), 3)) {
    // un bus que termina su recorrido aquí no sirve para salir: en un portal saldría de primero, en grande
    const ends = transit.network.shapes.get(u.route.id)?.find((x) => x.direction === u.direction && x.stopIds.includes(id));
    if (ends && ends.stopIds.indexOf(id) === ends.stopIds.length - 1) continue;
    // por nombre y no por código: TransMilenio publica algunas rutas con un código por sentido y salían dos veces
    const sh = ends ?? transit.network.shapes.get(u.route.id)?.find((x) => x.direction === u.direction), toward = sh ? shapeToward(transit, sh) : u.headsign;
    const b: HeroBus = { key: `${u.route.system}|${u.route.shortName}|${toward}`, route: u.route as Route, headsign: toward, at: u.buses.map((x) => x.etaAt).sort((p, q) => p - q) };
    if (!b.at.length) continue;
    const cur = best.get(b.key);
    if (!cur || b.at[0]! < cur.at[0]!) best.set(b.key, b);
  }
  return [...best.values()].sort((a, b) => a.at[0]! - b.at[0]!).slice(0, 3);
}

/** Sin buses en camino: las próximas horas del horario (cada ruta y sentido una vez) o, si hoy ya no pasa ninguno, las del primer día que haya servicio. */
function scheduledAt(ids: readonly string[]): HeroScheduled[] {
  const now = nowSec(), next = nextService(transit, ids, now * 1000), seen = new Set<string>(), out: HeroScheduled[] = [];
  for (const x of next?.passes ?? []) {
    const route = transit.routeById(x.routeId), toward = passHeadsign(transit, x), key = route ? `${route.system}|${route.shortName}|${toward}` : "", word = dayWord(x.at, now);
    if (!route || seen.has(key)) continue;
    seen.add(key);
    out.push({ key, route, headsign: toward, time: x.time, wait: next!.state === "today" ? Math.max(0, x.at - now) : undefined,
      day: next!.state === "today" ? undefined : { word, why: word === "hoy" ? "Aún no empieza" : next!.state === "off" ? "Hoy no pasa" : "Hoy ya terminó" } });
    if (out.length === 4) break;
  }
  return out;
}

/** Las rutas que paran ahí (para cuando no viene ninguna), sin repetir nombre. */
function routesOf(ids: readonly string[]): Route[] {
  const by = new Map<string, Route>();
  for (const id of ids) for (const r of routesAtStop(transit, id)) if (!by.has(`${r.system}|${r.shortName}`)) by.set(`${r.system}|${r.shortName}`, r);
  return [...by.values()].sort((a, b) => a.shortName.localeCompare(b.shortName, "es", { numeric: true }));
}

export default function Inicio() {
  const c = useColors();
  const { width } = useWindowDimensions();
  const version = useTransitVersion();
  const now = useNow(5000) / 1000;
  // «en vivo» = hay buses reportando. TransMilenio publica con ~1–3 min de retraso, así que la edad del lote solo sirve para decir «hace X min», no para negar el servicio
  const live = !liveDown();      // pocos buses con dato reciente (madrugada) también es en vivo
  // pero si el último dato tiene más de 5 min no se dice «en vivo» con punto verde: «Datos con retraso», en ámbar, como en el mapa
  const late = live && liveLevel(transit, nowMs()) === "late";

  const saved = useSaved();
  const demo = useDemo((d) => d.on);
  const alerts = searchAlerts(transit).length + useActiveMessages().length;      // los avisos de TransMilenio y los mensajes propios
  // la parada más cercana, solo si ya diste el permiso de ubicación (Inicio nunca lo pide); se revisa al volver aquí y cada minuto
  const focused = useIsFocused();
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  useEffect(() => {
    if (!focused) return;
    let on = true;
    const find = () => void locateQuietly().then((p) => { if (on && p) setMe(p); });
    const first = setTimeout(find, 600), t = setInterval(find, 60_000);      // un respiro al abrir: primero se pinta la pantalla
    return () => { on = false; clearTimeout(first); clearInterval(t); };
  }, [focused]);

  // arriba, la parada más cercana y luego las guardadas, cada una con su próximo bus en grande; sin buses, la próxima hora del horario
  const near = useMemo(() => (me ? nearestStops(transit, me, 1, 1000)[0] : undefined), [me, transit.network.stops.size]);   // eslint-disable-line react-hooks/exhaustive-deps
  const nearIds = useMemo(() => (near ? siblingStops(transit, near.stop).map((x) => x.id) : []), [near]);
  const heroes = useMemo<HeroStop[]>(() => {
    const card = (id: string, ids: readonly string[], eyebrow: string, whole: boolean): HeroStop[] => {
      const stop = transit.stopById(id);
      if (!stop) return [];
      const buses = busesAt(ids), scheduled = buses.length ? [] : scheduledAt(ids);
      // cerca del final del servicio (última hora), el último bus de tus rutas en esa parada, según el horario
      const last = lastBusSoon(transit, id, saved.routes, nowSec() * 1000)[0];
      return [{ id, eyebrow, name: saved.nicknames[id] || transit.labelOf(stop).title, sub: [stopKind(stop), whole ? "" : stopTag(stop)].filter(Boolean).join(" · "), buses, scheduled, routes: buses.length || scheduled.length ? [] : routesOf(ids),
        lastText: last ? `Último ${last.shortName} a las ${clockOfDay(last.time - (nowSec() - transit.serviceEnds.dayAt(nowSec() * 1000).secs))} (según el horario)` : undefined }];
    };
    // si la más cercana es una de las guardadas, sale una sola vez, de primera
    const favNear = near ? saved.stops.find((id) => nearIds.includes(id)) : undefined;
    return [
      ...(near ? card(favNear ?? near.stop.id, favNear ? [favNear] : nearIds.length ? nearIds : [near.stop.id], `CERCA DE TI · ${meters(near.meters).toUpperCase()}`, !favNear) : []),
      ...saved.stops.filter((id) => id !== favNear).slice(0, 6).flatMap((id) => card(id, [id], "TU PARADA", false)),
    ];
  }, [near, nearIds, saved.stops, saved.nicknames, saved.routes, version, Math.floor(now / 5)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const cardW = Math.min(width, 680) - space[5] * 2;
  const [page, setPage] = useState(0);
  // el carrusel mide lo que la tarjeta que se está viendo (antes todas medían lo que la más alta y las cortas quedaban casi vacías)
  const { reduceMotion } = useAccessibility();
  const [heights, setHeights] = useState<Record<string, number>>({});
  const heroH = useSharedValue(HERO_H), shown = heroes[Math.min(page, heroes.length - 1)]?.id, wanted = shown ? heights[shown] : undefined, placed = useRef(false);
  useEffect(() => {
    if (!wanted) return;
    heroH.value = placed.current && !reduceMotion ? withTiming(wanted, { duration: 280, easing: Easing.out(Easing.cubic) }) : wanted;
    placed.current = true;
  }, [wanted, reduceMotion, heroH]);
  const askPlace = (slot: "home" | "work") => { usePlanner.getState().setSaveAs(slot); router.navigate("/viaje"); };
  const goTo = (p: typeof saved.home) => { if (p) usePlanner.getState().setDest(p); router.navigate("/viaje"); };
  const quick: { symbol: Parameters<typeof IconDot>[0]["symbol"]; label: string; go: () => void }[] = [
    { symbol: "arrow.triangle.turn.up.right.diamond.fill", label: "Cómo llegar", go: () => router.navigate("/viaje") },
    { symbol: "location.fill", label: "Cerca de mí", go: () => router.push("/cerca") },
    { symbol: "creditcard.fill", label: "Mi tarjeta", go: () => router.push("/card") },
    { symbol: "star.fill", label: "Favoritos", go: () => router.push("/favoritos") },
  ];
  const routes = useMemo(() => savedRouteFamilies(transit, saved.routes).slice(0, 16), [saved.routes, version]);   // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]} edges={["top"]}>
      <ScrollView contentContainerStyle={[PAGE, { paddingBottom: space[10] * 3 }]} contentInsetAdjustmentBehavior="automatic" showsVerticalScrollIndicator={false}>
        <View style={styles.topRow}>
          <Text style={[type.caption, { color: c.muted, fontSize: 14, flexShrink: 1 }]} numberOfLines={1}>{today()}</Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
            <Tap onPress={() => router.navigate("/mapa")} accessibilityRole="button" accessibilityLabel={late ? "Datos con retraso. Abrir el mapa" : live ? `${transit.fleet.size} buses en vivo. Abrir el mapa` : "Abrir el mapa"} style={[styles.livePill, { backgroundColor: c.card }]}>
              <View style={[styles.liveDot, { backgroundColor: demo ? "#8b5cf6" : late ? "#f59e0b" : live ? "#22c55e" : downText().offline ? "#dc2626" : downText().closed ? "#94a3b8" : "#f59e0b" }]} />
              <Text style={[type.caption, { color: c.text, fontVariant: ["tabular-nums"] }]}>{demo ? "Demostración" : late ? "Datos con retraso" : live ? `${transit.fleet.size.toLocaleString("es-CO")} en vivo` : downText().short}</Text>
            </Tap>
            <View>
              <RoundButton symbol={alerts ? "bell.badge.fill" : "bell"} label={alerts ? `Avisos del servicio: ${alerts}` : "Avisos del servicio"} onPress={() => router.push("/avisos")} />
            </View>
          </View>
        </View>
        <Text style={[type.hero, styles.hero, { color: c.text }]} accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit>{greeting()}</Text>

        <Tap onPress={() => router.navigate("/rutas")} accessibilityRole="search" accessibilityLabel="Buscar una ruta, parada, estación o lugar" style={styles.searchWrap}>
          <View style={[styles.search, { backgroundColor: c.card, shadowColor: c.shadow }]}>
            <SymbolView name="magnifyingglass" tintColor={c.muted} size={18} />
            <Text style={[type.body, { color: c.muted, flex: 1 }]}>Buscar ruta, parada o lugar</Text>
          </View>
        </Tap>


        <View style={{ paddingHorizontal: space[5], marginTop: space[4], marginBottom: space[4] }}><TripBanner /></View>
        {heroes.length ? (
          <>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} decelerationRate="fast" snapToInterval={cardW + space[3]} scrollEventThrottle={64}
              onScroll={(e) => { const p = Math.max(0, Math.min(heroes.length - 1, Math.round(e.nativeEvent.contentOffset.x / (cardW + space[3])))); if (p !== page) setPage(p); }}
              // aire arriba y abajo para que la sombra de la tarjeta no se corte
              style={{ marginVertical: -space[4] }} contentContainerStyle={{ paddingHorizontal: space[5], paddingVertical: space[4], gap: space[3] }}>
              {heroes.map((h) => <StopHero key={h.id} stop={h} width={cardW} live={live && !late && !demo} height={heroH} onHeight={(v) => setHeights((m) => (m[h.id] === v ? m : { ...m, [h.id]: v }))} emptyText={live ? "Ningún bus viene ahora" : downText().title} onPress={() => router.push({ pathname: "/stop/[id]", params: { id: h.id } })} />)}
            </ScrollView>
            {heroes.length > 1 ? <View style={styles.dots} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>{heroes.map((h, i) => <View key={h.id} style={[styles.dot, { backgroundColor: i === Math.min(page, heroes.length - 1) ? c.text : c.muted, opacity: i === Math.min(page, heroes.length - 1) ? 1 : 0.35 }]} />)}</View> : null}
          </>
        ) : saved.stops.length && !transit.network.stops.size ? (
          // tienes paradas guardadas, pero las rutas aún no cargan: la forma de la tarjeta, no la invitación a guardar paradas
          <View style={{ paddingHorizontal: space[5] }} accessible accessibilityLabel="Cargando tus paradas"><Card style={{ gap: space[3], minHeight: 190 }}><Skeleton width="35%" height={12} /><Skeleton width="60%" height={24} /><Skeleton width="45%" height={40} /><Skeleton height={16} /></Card></View>
        ) : (
          <View style={{ paddingHorizontal: space[5] }}>
            <Card style={{ gap: space[2] }}>
              <View style={[styles.favIcon, { backgroundColor: c.dark ? "#2a1114" : "#fde8ea" }]}><SymbolView name="star.fill" tintColor={c.accent} size={16} /></View>
              <Text style={[type.headline, { color: c.text }]}>Tus paradas, a un vistazo</Text>
              <Text style={[type.body, { color: c.muted }]}>Marca una parada con la estrella y aquí verás qué buses llegan y en cuánto.</Text>
              <Tap onPress={() => router.push("/cerca")} accessibilityRole="button" accessibilityLabel="Buscar paradas cerca de mí"><Text style={[type.headline, { color: c.accent }]}>Buscar cerca de mí</Text></Tap>
            </Card>
          </View>
        )}

        <View style={styles.quickRow}>
          {quick.map((q) => (
            <Tap key={q.label} onPress={q.go} accessibilityRole="button" accessibilityLabel={q.label} style={styles.quick}>
              <IconDot symbol={q.symbol} tint={c.accent} bg={c.dark ? "#2a1114" : "#fde8ea"} />
              <Text style={[type.caption, { color: c.text }]} numberOfLines={1}>{q.label}</Text>
            </Tap>
          ))}
        </View>

        <SectionTitle title="Tus lugares" />
        <View style={{ paddingHorizontal: space[5] }}>
          <ListRow first symbol="house.fill" tint="#10b981" title="Casa" sub={saved.home ? saved.home.name : "Toca para guardarla"} go="trip" onPress={() => (saved.home ? goTo(saved.home) : askPlace("home"))} a11y={saved.home ? `Cómo llegar a casa, ${saved.home.name}` : "Guardar casa"} />
          <ListRow last symbol="briefcase.fill" tint="#6366f1" title="Trabajo" sub={saved.work ? saved.work.name : "Toca para guardarlo"} go="trip" onPress={() => (saved.work ? goTo(saved.work) : askPlace("work"))} a11y={saved.work ? `Cómo llegar al trabajo, ${saved.work.name}` : "Guardar trabajo"} />
        </View>
        {routes.length ? (
          <>
            <SectionTitle title="Tus rutas" />
            <View style={[styles.favRoutes, { paddingHorizontal: space[5] }]}>
              {routes.map((id) => { const r = transit.routeById(id); return r ? <Tap key={id} onPress={() => router.push({ pathname: "/route/[id]", params: { id } })} accessibilityRole="button" accessibilityLabel={`Ruta ${r.shortName}`}><RouteBadge route={r} /></Tap> : null; })}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space[5], paddingTop: space[2] },
  hero: { paddingHorizontal: space[5], marginTop: space[2] },
  searchWrap: { marginHorizontal: space[5], marginTop: space[5] },
  search: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 54, borderRadius: radius.xl, borderCurve: "continuous", paddingHorizontal: space[4], shadowOpacity: 0.07, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, ...lift(6, 18, 0.08) },
  quickRow: { flexDirection: "row", justifyContent: "space-between", paddingHorizontal: space[5], marginTop: space[6] },
  dots: { flexDirection: "row", justifyContent: "center", gap: 6, marginTop: space[3] },
  dot: { width: 6, height: 6, borderRadius: 3 },
  quick: { alignItems: "center", gap: space[2], width: 76 },
  livePill: { flexDirection: "row", alignItems: "center", gap: space[2], paddingHorizontal: space[3], height: 34, borderRadius: 17 },
  liveDot: { width: 8, height: 8, borderRadius: 4 },
  favIcon: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  favRoutes: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
});
