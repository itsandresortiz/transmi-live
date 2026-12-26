import { useEffect, useMemo, useRef, useState } from "react";
import { liveDown, downText } from "@/lastService";
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { SymbolView } from "@/ui/Symbol";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { directionBuses, isRouteSaved, pickDirection, routeDetail, routeDirections, shapeSchedule } from "@transmi/application";
import { SYSTEM_LABEL, systemFullLabel, routeOfficialName, routeTitle } from "@transmi/domain";
import { transit } from "@/composition-root";
import { nowMs } from "@/clock";
import { useNow, useTransitVersion } from "@/hooks";
import { delayClass, delayText, etaText } from "@/format";
import { clockOfDay } from "@/lastService";
import { stopText } from "@/stopname";
import { useSaved } from "@/favorites";
import { useMapFocus } from "@/map/focus";
import { TransitMap, type TransitMapHandle } from "@/map/TransitMap";
import { Card, Chip, RoundButton, Tap } from "@/ui/kit";
import { GlassSegments } from "@/ui/GlassSegments";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { RouteAlerts } from "@/ui/RouteAlerts";
import { RouteBadge } from "@/ui/RouteBadge";
import { SYSTEM_COLOR, busColorOf, radius, space, type, useColors } from "@/ui/theme";
import { Eta } from "@/ui/Eta";
import { SceneHeader, laneColorOf } from "@/ui/Illustrations";

const DAY_LABEL = { wk: "Lunes a viernes", sa: "Sábados", su: "Domingos y festivos" } as const;
const MAX_BUSES = 12;

/** Una ruta como en la web: su recorrido y los buses en vivo en un mapa, y debajo los buses con su próxima parada, las paradas con los buses que van hacia ellas y el horario.
 *  Es una sola ficha para los dos sentidos: TransMilenio publica muchos con un código de ruta distinto, pero para la gente «el 7» es uno;
 *  arriba se elige el sentido («Hacia Portal Suba» / «Hacia Polo») y cambian las paradas, los buses y el mapa sin abrir otra ventana. */
export default function RouteScreen() {
  const { id, d: wantDir } = useLocalSearchParams<{ id: string; d?: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const map = useRef<TransitMapHandle>(null);
  useTransitVersion();
  const now = useNow() / 1000;
  const [dirKey, setDirKey] = useState<string | null>(null);
  // los sentidos de la ruta con todos sus códigos; el elegido manda en el mapa, las paradas, los buses y el horario
  const hasEnds = transit.serviceEnds.runsToday(id, nowMs()) !== undefined;      // al llegar el horario, el recorrido principal pasa a ser el que sale hoy
  const dirs = useMemo(() => routeDirections(transit, id, nowMs()), [id, transit.network, hasEnds]);   // eslint-disable-line react-hooks/exhaustive-deps
  const sel = pickDirection(dirs, { key: dirKey, routeId: id, direction: wantDir ?? null });
  const rid = sel?.routeId ?? id, cur = sel?.shape;
  const fav = useSaved((f) => isRouteSaved(transit, f.routes, id)), toggle = useSaved((f) => f.toggleRoute);
  const d = routeDetail(transit, rid);
  // buses en la calle contando los dos sentidos (son la misma ruta para quien la usa)
  const family = transit.routeFamily(rid);
  let onStreet = 0;
  for (const v of transit.fleet.values()) if (family.includes(v.routeId)) onStreet++;

  // el mapa se encuadra en el recorrido que se está viendo
  useEffect(() => {
    if (!cur || cur.points.length < 2) return;
    const step = Math.max(1, Math.floor(cur.points.length / 80));
    const t = setTimeout(() => map.current?.fit(cur.points.filter((_, i) => i % step === 0), 36, 20), 350);
    return () => clearTimeout(t);
  }, [id, sel?.key]);   // eslint-disable-line react-hooks/exhaustive-deps

  // los buses de esta ruta que van en el sentido que se ve, con su próxima parada y la hora a la que llegan a ella
  const buses = useMemo(() => (sel ? directionBuses(transit, sel, nowMs()) : []), [sel, transit.version, Math.floor(now / 5)]);   // eslint-disable-line react-hooks/exhaustive-deps
  // lo que dice el horario de este sentido: próximas salidas desde la primera parada y la próxima hora de paso por cada parada (para cuando
  // no hay buses en vivo: un bus solo aparece en los datos cuando ya salió, y a veces TransMilenio deja de enviar ubicaciones)
  const plan = useMemo(() => (cur ? shapeSchedule(transit, cur, nowMs()) : null), [cur, transit.departures.size, Math.floor(now / 30)]);   // eslint-disable-line react-hooks/exhaustive-deps
  const nextStarts = plan?.starts ?? [];
  const inMin = (t: number) => { const m = Math.round((t - (plan?.secs ?? t)) / 60); return m <= 0 ? "ya" : m < 60 ? `en ${m} min` : null; };

  if (!d) return <View style={[styles.empty, { backgroundColor: c.bg }]}><CloseToolbar />{transit.network.routes.size ? <><Text style={[type.headline, { color: c.text }]}>Ruta no encontrada</Text><Text style={[type.body, { color: c.muted }]}>Ya no aparece en el servicio.</Text></> : <Text style={[type.headline, { color: c.text }]}>Cargando la ruta…</Text>}</View>;
  const route = d.route, color = SYSTEM_COLOR[route.system];
  const status = transit.routeStatus(rid, nowMs());
  const sched = transit.serviceEnds.scheduleOf(rid, nowMs());
  const day = transit.serviceEnds.dayAt(nowMs());
  const gap = transit.departures.size ? transit.departures.headwayAt(rid, day.type, day.secs) : null;
  const avg = d.averageDelaySeconds;
  const mapH = Math.min(320, Math.round(height * 0.36));
  const heading = (i: number) => buses.filter((b) => cur?.stopIds[b.k + 1] === cur?.stopIds[i]);
  const showAll = () => { useMapFocus.getState().set({ stopId: null, routeId: rid, busIds: [], followBusId: null }); router.dismissAll(); router.navigate("/mapa"); };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: route.shortName }} />
      <CloseToolbar />
      <View style={{ height: mapH, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, overflow: "hidden" }}>
        <TransitMap ref={map} routeId={rid} compact attributionPosition={{ bottom: 6, left: 8 }}
          onBus={(bid) => router.push({ pathname: "/bus/[id]", params: { id: bid } })} onStop={(sid) => router.push({ pathname: "/stop/[id]", params: { id: sid, route: rid } })} />
        <View style={styles.mapBtn}><RoundButton symbol="arrow.up.left.and.arrow.down.right" label="Ver la ruta en el mapa grande" onPress={showAll} size={40} light /></View>
      </View>

      <ScrollView contentContainerStyle={[styles.scroll, { paddingBottom: insets.bottom + space[10] * 2 }]} showsVerticalScrollIndicator={false}>
        {/* cabecera ilustrada: el bus de la ruta, del color con que se ve en la calle (su sistema, o amarillo en las rutas C), por el carril del color de su línea; anda si hay buses en la calle */}
        <SceneHeader kind={route.system === "cable" ? "cable" : "city"} busColor={busColorOf(route)} laneColor={laneColorOf(route.shortName, route.system, c.dark)} long={route.system === "troncal"} sign={route.shortName} moving={onStreet > 0} height={130} />
        <View style={styles.head}>
          <RouteBadge route={route} />
          <View style={{ flex: 1 }}>
            <Text style={[type.title, { color: c.text }]} numberOfLines={2}>{sel?.toward ? sel.label : route.longName ? routeTitle(route) : SYSTEM_LABEL[route.system]}</Text>
            {route.longName ? <Text style={[type.caption, { color: c.muted }]}>Nombre oficial: {routeOfficialName(route)}</Text> : null}
            {/* si vas en un bus de esta ruta que no sale en el mapa (su GPS no reporta), te seguimos con tu ubicación */}
            <Tap haptic={false} onPress={() => router.push({ pathname: "/enbus", params: { route: rid } })} accessibilityRole="button" accessibilityLabel={`Voy en un ${route.shortName}: encontrarlo con mi ubicación`} style={{ marginTop: 4, alignSelf: "flex-start" }}>
              <Text style={[type.caption, { color: c.accent, fontSize: 14 }]}>Voy en un {route.shortName} ›</Text></Tap>
          </View>
          <RoundButton symbol={fav ? "star.fill" : "star"} label={fav ? "Quitar de favoritos" : "Guardar en favoritos"} onPress={() => toggle(id)} />
        </View>
        <Text style={[type.body, { color: c.muted }]}>
          {systemFullLabel(route.system)} · {onStreet} {onStreet === 1 ? "bus" : "buses"} en la calle{dirs.length > 1 ? " en los dos sentidos" : ""}{avg != null && Math.abs(avg) < 7200 ? ` · ${avg > 120 ? Math.round(avg / 60) + " min tarde" : avg < -120 ? Math.round(-avg / 60) + " min antes" : "a tiempo"} en promedio` : ""}
        </Text>

        {/* sentido: con dos, un selector de igual ancho (como Rutas / Paradas en el buscador); con más (variantes con otro destino), fichas que se deslizan */}
        {sel && dirs.length === 2 ? (
          <View>
            <GlassSegments<string> variant="plain" value={sel.key} onChange={setDirKey} items={dirs.map((x) => ({ key: x.key, label: x.label }))} />
          </View>
        ) : sel && dirs.length > 2 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space[5] }} contentContainerStyle={{ gap: space[2], paddingHorizontal: space[5] }}>
            {dirs.map((x) => <Chip key={x.key} label={x.label} selected={sel.key === x.key} onPress={() => setDirKey(x.key)} />)}
          </ScrollView>
        ) : null}

        {status && status.state !== "running" ? (
          <Card><Text style={[type.headline, { color: c.text }]}>{status.state === "ended" ? "Ya no hay más buses hoy" : "Aún no empieza el servicio"}</Text>
            <Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>{status.state === "ended" ? `El último salió a las ${clockOfDay(status.lastStart)} y ya no queda ninguno en la calle.${status.nextFirstStart != null ? ` El próximo sale a las ${clockOfDay(status.nextFirstStart)}.` : ""}` : `El primer bus sale a las ${clockOfDay(status.firstStart)}.`}</Text></Card>
        ) : null}

        <RouteAlerts routeId={rid} max={5} />

        <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>BUSES EN VIVO</Text>
        {buses.length ? <Text style={[type.caption, { color: c.muted, marginTop: -space[1] }]}>Cada bus con su próxima parada y en cuánto llega a ella.</Text> : null}
        {buses.length ? (
          <Card style={{ gap: 0, paddingVertical: space[1] }}>
            {buses.slice(0, MAX_BUSES).map((b, i) => {
              const dl = transit.delayOf(b.vehicle), tone = delayClass(dl) === "bad" ? "#dc2626" : delayClass(dl) === "warn" ? "#d97706" : delayClass(dl) === "ok" ? "#16a34a" : c.muted;
              return (
                <Tap key={b.vehicle.id} onPress={() => router.push({ pathname: "/bus/[id]", params: { id: b.vehicle.id } })} accessibilityRole="button" accessibilityLabel={`Bus ${b.vehicle.plate || b.vehicle.id}, próxima parada ${stopText(transit.stopById(b.nextStopId), b.nextStopId)}, ${etaText(b.at, now)}`}
                  style={[styles.busRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line }]}>
                  <SymbolView name="bus.fill" tintColor={color} size={20} />
                  <View style={{ flex: 1 }}>
                    {/* se dice a dónde es ese tiempo: sin el rótulo, «37 s» junto a un nombre no se sabe si es la parada donde está, a la que va o el destino */}
                    <Text style={[type.caption, { color: c.muted }]}>Bus {b.vehicle.plate || b.vehicle.label || b.vehicle.id} · próxima parada{dl.kind !== "unknown" ? <Text style={{ color: tone }}> · {delayText(dl)}</Text> : null}</Text>
                    <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{stopText(transit.stopById(b.nextStopId), b.nextStopId)}</Text>
                  </View>
                  <Eta at={b.at} format={(t) => (t === "llegando" ? "llegando" : `en ${t}`)} style={[type.headline, { color: i === 0 ? c.accent : c.text }]} />
                  <SymbolView name="chevron.right" tintColor={c.muted} size={12} />
                </Tap>
              );
            })}
            {buses.length > MAX_BUSES ? <Text style={[type.caption, { color: c.muted, padding: space[3] }]}>y {buses.length - MAX_BUSES} buses más, en el mapa.</Text> : null}
          </Card>
        ) : <Card><Text style={[type.headline, { color: c.text }]}>{liveDown() ? downText().title : "Sin buses en este sentido ahora"}</Text><Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>{liveDown() ? downText().detail : "Ningún bus de esta ruta va en este sentido en este momento."}</Text>
          {/* un bus solo aparece en los datos cuando ya salió: antes de eso, lo único que se sabe es a qué hora debería salir */}
          {nextStarts.length ? <Text style={[type.body, { color: c.text, marginTop: space[2] }]}>Según el horario, {nextStarts.length > 1 ? "los próximos salen" : "el próximo sale"} de {stopText(transit.stopById(cur!.stopIds[0]), "su primera parada")} a las {nextStarts.map(clockOfDay).join(" y ")}. En cada parada de abajo está la hora programada.</Text> : null}
          </Card>}

        {cur && cur.stopIds.length ? (
          <>
            <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>PARADAS · TOCA UNA PARA VER SUS BUSES</Text>
            <View>
              {cur.stopIds.map((sid, i) => {
                const here = heading(i), first = i === 0, last = i === cur.stopIds.length - 1;
                const soon = here[0]?.at;
                // sin buses en vivo en este sentido, cada parada dice a qué hora pasa el próximo según el horario (rotulado como programado)
                const prog = !buses.length ? plan?.at.get(sid) : undefined, progIn = prog != null ? inMin(prog) : null;
                return (
                  <Tap key={sid + i} onPress={() => router.push({ pathname: "/stop/[id]", params: { id: sid, route: rid } })} accessibilityRole="button" accessibilityLabel={`${stopText(transit.stopById(sid), sid)}${here.length ? `, ${here.length} ${here.length === 1 ? "bus va" : "buses van"} hacia aquí` : prog != null ? `, programado a las ${clockOfDay(prog)}` : ""}`} style={styles.tl}>
                    <View style={styles.tlRail}>
                      <View style={[styles.tlLine, { backgroundColor: color, top: first ? "50%" : 0, bottom: last ? "50%" : 0 }]} />
                      <View style={[styles.tlDot, { backgroundColor: here.length ? color : c.card, borderColor: color }]} />
                    </View>
                    <View style={{ flex: 1, paddingVertical: space[2] }}>
                      <Text style={[type.body, { color: c.text, fontWeight: here.length ? "700" : "400" }]} numberOfLines={2}>{stopText(transit.stopById(sid), sid)}</Text>
                      {here.length ? <Text style={[type.caption, { color }]}>{here.length === 1 ? "1 bus va hacia aquí" : `${here.length} buses van hacia aquí`}{soon ? ` · ${etaText(soon, now)}` : ""}</Text>
                        : prog != null ? <Text style={[type.caption, { color: c.muted }]}>Programado · {clockOfDay(prog)}{progIn ? ` (${progIn})` : ""}</Text> : null}
                    </View>
                    <SymbolView name="chevron.right" tintColor={c.muted} size={12} />
                  </Tap>
                );
              })}
            </View>
          </>
        ) : null}

        {sched ? (
          <>
            <Text style={[type.eyebrow, { color: c.muted, marginTop: space[3] }]}>HORARIO DE LA RUTA</Text>
            <Card style={{ gap: space[2] }}>
              {gap != null ? <Text style={[type.body, { color: c.text }]}>A esta hora, según el horario, sale un bus cada ~{Math.max(1, Math.round(gap / 60))} min.</Text> : null}
              {sched.days.map((x) => (
                <View key={x.type} style={styles.sched}>
                  <Text style={[type.body, { color: c.muted }]}>{DAY_LABEL[x.type]}{x.type === sched.today ? " · hoy" : ""}</Text>
                  <Text style={[type.headline, { color: c.text }]}>{clockOfDay(x.first)} – {clockOfDay(x.last)}</Text>
                </View>
              ))}
              <Text style={[type.caption, { color: c.muted }]}>Hora en que sale el primer y el último bus desde el inicio de la ruta, según el horario programado.</Text>
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { flex: 1, padding: space[5], gap: space[2] },
  mapBtn: { position: "absolute", right: space[3], bottom: space[3] },      // abajo: arriba a la derecha está la X de cerrar de la ventana
  scroll: { padding: space[5], gap: space[3] },
  head: { flexDirection: "row", alignItems: "center", gap: space[3] },
  busRow: { flexDirection: "row", alignItems: "center", gap: space[3], padding: space[3], minHeight: 56 },
  tl: { flexDirection: "row", gap: space[3], minHeight: 48 },
  tlRail: { width: 18, alignItems: "center" },
  tlLine: { position: "absolute", width: 3, left: 7.5 },
  tlDot: { position: "absolute", top: "50%", marginTop: -7, width: 14, height: 14, borderRadius: 7, borderWidth: 3 },
  sched: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space[2] },
});
