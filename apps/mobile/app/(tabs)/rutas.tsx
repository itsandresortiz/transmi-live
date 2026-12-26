import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SymbolView, type SFSymbol } from "@/ui/Symbol";
import { router } from "expo-router";
import { describeStopGroup, findBuses, looksLikeBus, placeToPlan, searchRoutes, searchStopGroups, type PlanPlace } from "@transmi/application";
import { SYSTEM_LABEL, systemFullLabel, routeCodes, routeTitle, routeVariant, stopLabelText, type Route } from "@transmi/domain";
import { transit } from "@/composition-root";
import { useTransitVersion } from "@/hooks";
import { useSaved } from "@/favorites";
import { Card, PAGE, Tap } from "@/ui/kit";
import { GlassSegments } from "@/ui/GlassSegments";
import { RouteBadge } from "@/ui/RouteBadge";
import { usePlaceIndex } from "@/lugaresOficiales";
import { geocode } from "@/geocode";
import { locateMe } from "@/location";
import { usePlanner } from "@/planner/store";
import { useRecents } from "@/recents";
import type { RecentSearch } from "@transmi/application";
import { lift, SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";

type Kind = "rutas" | "paradas";
/** Una parada, estación o portal en la lista: a cuál abrir, cómo se llama y una línea que dice qué es. */
interface StopRow { key: string; id: string; /** Todos sus vagones o paradas, si es una estación. */ ids?: string[]; name: string; detail: string; symbol: SFSymbol; tint: string }
const ICON: Record<"Estación" | "Portal" | "Paradero", SFSymbol> = { Estación: "tram.fill", Portal: "building.2.fill", Paradero: "signpost.right.fill" };

/** Buscador: un solo campo para rutas y para paradas, estaciones y portales (por nombre o por el código del paradero). */
export default function Buscar() {
  const c = useColors();
  const version = useTransitVersion();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("rutas");
  const saved = useSaved();
  const q = query.trim();

  const routes = useMemo(() => searchRoutes(transit, { query, mergeDirections: true }), [version, query]);   // eslint-disable-line react-hooks/exhaustive-deps
  const stops = useMemo<StopRow[]>(() => {
    if (q.length >= 2) return searchStopGroups(transit, q, 40).map((g) => {
      const d = describeStopGroup(transit, g);
      return { key: g.key + g.stops[0]!.id, id: g.stops[0]!.id, ids: g.stops.map((x) => x.id), name: d.name, detail: d.detail, symbol: ICON[d.kind], tint: d.kind === "Paradero" ? SYSTEM_COLOR.zonal : SYSTEM_COLOR.troncal };
    });
    // sin texto: tus paradas guardadas, para entrar rápido
    return saved.stops.flatMap((id) => {
      const stop = transit.stopById(id);
      if (!stop) return [];
      const label = transit.labelOf(stop);
      return [{ key: "fav" + id, id, name: saved.nicknames[id] || stopLabelText(label), detail: saved.nicknames[id] ? stopLabelText(label) : "Guardada en favoritos", symbol: "star.fill" as SFSymbol, tint: "#f59e0b" }];
    });
  }, [version, q, saved.stops, saved.nicknames]);   // eslint-disable-line react-hooks/exhaustive-deps

  // si lo escrito parece la placa o el código de un bus («FVL335», «A1438»), se buscan también los buses que están reportando
  const busQuery = looksLikeBus(q);
  const buses = useMemo(() => (busQuery ? findBuses(transit, q, 5) : []), [version, q, busQuery]);   // eslint-disable-line react-hooks/exhaustive-deps

  // lugares y direcciones («cc andino», «calle 72 # 10-34»): un toque y se abre «Cómo llegar» con ese destino. Primero los lugares
  // oficiales (en el teléfono, al instante y sin señal) y, cuando la persona deja de escribir, direcciones y más lugares en línea
  const placeIx = usePlaceIndex();
  const [near, setNear] = useState<{ lat: number; lon: number } | null>(null);
  useEffect(() => { if (q.length === 3 && !near) void locateMe().then((m) => setNear(m ?? null)).catch(() => undefined); }, [q, near]);
  const official = useMemo(() => (placeIx && q.length >= 3 && !busQuery ? placeIx.search(q, near, 3).map((pl) => placeToPlan(transit, pl)) : []), [placeIx, q, near, busQuery]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [remote, setRemote] = useState<PlanPlace[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    setRemote([]);
    if (q.length < 4 || busQuery) return;
    const id = ++seq.current, ctl = new AbortController();
    const t = setTimeout(() => { void geocode(q, near, ctl.signal).then((r) => { if (id === seq.current) setRemote(r.slice(0, 3)); }).catch(() => undefined); }, 450);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, busQuery]);   // eslint-disable-line react-hooks/exhaustive-deps
  const places = useMemo(() => {
    const out: PlanPlace[] = [...official];
    for (const r of remote) if (out.length < 4 && !out.some((o) => Math.abs(o.position.lat - r.position.lat) + Math.abs(o.position.lon - r.position.lon) < 0.0008)) out.push(r);
    return out;
  }, [official, remote]);
  const goTo = (place: PlanPlace) => {
    useRecents.getState().addSearch({ k: "place", place }); useRecents.getState().addPlace(place);
    usePlanner.setState({ origin: null }); usePlanner.getState().setDest(place); router.navigate("/viaje");
  };
  // lo que se abre desde aquí queda en «Recientes» (solo en este teléfono), para volver con un toque sin escribirlo otra vez
  const openRoute = (id: string) => { useRecents.getState().addSearch({ k: "route", id }); router.push({ pathname: "/route/[id]", params: { id } }); };
  const openStop = (id: string, ids?: readonly string[]) => { useRecents.getState().addSearch(ids && ids.length > 1 ? { k: "stop", id, ids } : { k: "stop", id }); router.push({ pathname: "/stop/[id]", params: { id } }); };
  const recentSearches = useRecents((r) => r.searches);
  const recent = useMemo(() => recentSearches.flatMap((x) => recentRow(x)).slice(0, 6), [recentSearches, version]);   // eslint-disable-line react-hooks/exhaustive-deps

  const loading = !transit.network.routes.size;
  const count = (n: number) => (q.length >= 2 && n ? ` (${n})` : "");
  const header = (
    <View>
      {/* arriba y fijo: antes quedaba debajo de «Recientes» e iba bajando con cada búsqueda */}
      {kind === "rutas" && q.length < 2 ? (
        <View style={styles.hintWrap}>
          <Tap onPress={() => router.push("/enbus")} accessibilityRole="button" accessibilityLabel="¿En qué bus vas? Encontrarlo con mi ubicación" style={styles.rowWrap0}>
            <Card style={[styles.row, { borderWidth: 1.5, borderColor: c.accent }]}>
              <View style={[styles.ico, { backgroundColor: c.accent }]}><SymbolView name="bus.fill" tintColor="#ffffff" size={16} /></View>
              <View style={styles.rowText}><Text style={[type.headline, { color: c.text }]}>¿En qué bus vas?</Text><Text style={[type.caption, { color: c.muted }]}>Lo encontramos con tu ubicación, aunque no salga en el mapa</Text></View>
              <SymbolView name="chevron.right" tintColor={c.muted} size={14} />
            </Card>
          </Tap>
        </View>
      ) : null}
      {busQuery ? (
        <View style={styles.hintWrap}>
          <Text style={[type.eyebrow, { color: c.muted }]}>BUSES</Text>
          {buses.length ? buses.map((v) => {
            const r = transit.routeOf(v), head = transit.sequenceForDisplay(v)?.shape.headsign;
            return (
              <Tap key={v.id} onPress={() => router.push({ pathname: "/bus/[id]", params: { id: v.id } })} accessibilityRole="button" accessibilityLabel={`Bus ${v.plate ?? v.label}, ruta ${r?.shortName ?? ""}`} style={styles.rowWrap0}>
                <Card style={styles.row}>
                  {r ? <RouteBadge route={r} /> : <View style={[styles.ico, { backgroundColor: SYSTEM_COLOR[v.system] }]}><SymbolView name="bus.fill" tintColor="#ffffff" size={16} /></View>}
                  <View style={styles.rowText}>
                    <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{[v.label, v.plate].filter(Boolean).join(" · ")}</Text>
                    <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{head ? `Hacia ${head}` : r ? routeTitle(r) : SYSTEM_LABEL[v.system]}</Text>
                  </View>
                  <SymbolView name="chevron.right" tintColor={c.muted} size={14} />
                </Card>
              </Tap>
            );
          }) : (
            <>
              <Text style={[type.caption, { color: c.muted }]}>{loading ? "Cargando…" : `Ningún bus con «${q}» está enviando su ubicación ahora. Puede que haya terminado su recorrido o que TransMilenio no esté recibiendo su señal.`}</Text>
              {loading ? null : <Tap onPress={() => router.push("/enbus")} accessibilityRole="button" accessibilityLabel="Voy en ese bus: seguirme con mi ubicación"><Text style={[type.headline, { color: c.accent }]}>¿Vas en ese bus? Te seguimos con tu ubicación ›</Text></Tap>}
            </>
          )}
        </View>
      ) : null}
      {q.length < 2 && recent.length ? (
        <View style={styles.hintWrap}>
          <View style={styles.recentHead}>
            <Text style={[type.eyebrow, { color: c.muted }]} accessibilityRole="header">RECIENTES</Text>
            <Tap onPress={() => useRecents.getState().clearSearches()} accessibilityRole="button" accessibilityLabel="Borrar las búsquedas recientes"><Text style={[type.caption, { color: c.accent, fontSize: 14 }]}>Borrar</Text></Tap>
          </View>
          {recent.map((x) => (
            <Tap key={x.key} onPress={() => (x.item.k === "route" ? openRoute(x.item.id) : x.item.k === "stop" ? openStop(x.item.id, x.item.ids) : goTo(x.item.place))} accessibilityRole="button" accessibilityLabel={`${x.title}, ${x.sub}`} style={styles.rowWrap0}>
              <Card style={styles.row}>
                {x.route ? <RouteBadge route={x.route} /> : <View style={[styles.ico, { backgroundColor: x.tint ?? c.accent }]}><SymbolView name={x.symbol} tintColor="#ffffff" size={16} /></View>}
                <View style={styles.rowText}>
                  <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{x.title}</Text>
                  <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{x.sub}</Text>
                </View>
                <SymbolView name={x.item.k === "place" ? "arrow.triangle.turn.up.right.diamond.fill" : "chevron.right"} tintColor={x.item.k === "place" ? c.accent : c.muted} size={x.item.k === "place" ? 18 : 14} />
              </Card>
            </Tap>
          ))}
        </View>
      ) : null}
      {places.length ? (
        <View style={styles.hintWrap}>
          <Text style={[type.eyebrow, { color: c.muted }]}>LUGARES · CÓMO LLEGAR</Text>
          {places.map((pl, i) => (
            <Tap key={`${pl.name}${i}`} onPress={() => goTo(pl)} accessibilityRole="button" accessibilityLabel={`Cómo llegar a ${pl.name}${pl.detail ? `, ${pl.detail}` : ""}`} style={styles.rowWrap0}>
              <Card style={styles.row}>
                <View style={[styles.ico, { backgroundColor: c.accent }]}><SymbolView name="mappin" tintColor="#ffffff" size={16} /></View>
                <View style={styles.rowText}>
                  <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{pl.name}</Text>
                  {pl.detail ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{pl.detail}</Text> : null}
                </View>
                <SymbolView name="arrow.triangle.turn.up.right.diamond.fill" tintColor={c.accent} size={18} />
              </Card>
            </Tap>
          ))}
        </View>
      ) : null}
      {kind === "paradas" && q.length < 2 ? (
        <View style={styles.hintWrap}>
          <Text style={[type.caption, { color: c.muted }]}>Escribe el nombre de la parada, estación o portal, o el código que sale en el paradero.</Text>
          <Tap onPress={() => router.push("/cerca")} accessibilityRole="button" accessibilityLabel="Ver las paradas cerca de mí" style={styles.rowWrap0}>
            <Card style={styles.row}>
              <View style={[styles.ico, { backgroundColor: c.accent }]}><SymbolView name="location.fill" tintColor="#ffffff" size={16} /></View>
              <View style={styles.rowText}><Text style={[type.headline, { color: c.text }]}>Paradas cerca de mí</Text><Text style={[type.caption, { color: c.muted }]}>Con los buses que vienen</Text></View>
              <SymbolView name="chevron.right" tintColor={c.muted} size={14} />
            </Card>
          </Tap>
          {stops.length ? <Text style={[type.eyebrow, { color: c.muted, marginTop: space[2] }]}>TUS PARADAS</Text> : null}
        </View>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]} edges={["top"]}>
      <Text style={[type.largeTitle, styles.title, { color: c.text }]} accessibilityRole="header">Buscar</Text>
      <View style={[styles.search, { backgroundColor: c.card, shadowColor: c.shadow }]}>
        <SymbolView name="magnifyingglass" tintColor={c.muted} size={17} />
        <TextInput selectionColor={c.accent} cursorColor={c.accent} underlineColorAndroid="transparent"
          value={query} onChangeText={setQuery} placeholder={kind === "rutas" ? "Ruta, lugar, dirección o bus" : "Parada, estación, código o lugar"} placeholderTextColor={c.muted}
          autoCorrect={false} autoCapitalize="none" clearButtonMode="while-editing" returnKeyType="search"
          accessibilityLabel={kind === "rutas" ? "Buscar una ruta" : "Buscar una parada, estación o portal"} style={[type.body, styles.input, { color: c.text }]}
        />
      </View>
      <View style={styles.segments}>
        <GlassSegments<Kind> variant="plain" value={kind} onChange={setKind}
          items={[{ key: "rutas", label: `Rutas${count(routes.length)}` }, { key: "paradas", label: `Paradas${count(stops.length)}` }]} />
      </View>

      {kind === "rutas" ? (
        <FlatList<Route>
          key="rutas"
          data={routes}
          ListHeaderComponent={header}
          keyExtractor={(r) => r.id}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
          contentContainerStyle={[PAGE, { paddingBottom: space[10] * 3 }]}
          ListEmptyComponent={<Text style={[type.body, styles.empty, { color: c.muted }]}>{loading ? "Cargando rutas…" : stops.length && q.length >= 2 ? `No hay rutas con «${q}». Mira en Paradas: hay ${stops.length}.` : "No encontramos esa ruta."}</Text>}
          renderItem={({ item: r }) => {
            const codes = routeCodes(r);
            const sub = [systemFullLabel(r.system), codes.length > 1 ? codes.join(" y ") : "", routeVariant(r) ?? ""].filter(Boolean).join(" · ");
            return (
              <Tap onPress={() => openRoute(r.id)} accessibilityRole="button"
                accessibilityLabel={`Ruta ${r.shortName}, ${sub}${r.longName ? `, ${routeTitle(r)}` : ""}`} style={styles.rowWrap}>
                <Card style={styles.row}>
                  <RouteBadge route={r} />
                  <View style={styles.rowText}>
                    <Text style={[type.headline, { color: c.text }]} numberOfLines={2}>{r.longName ? routeTitle(r) : SYSTEM_LABEL[r.system]}</Text>
                    <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{sub}</Text>
                  </View>
                  <SymbolView name="chevron.right" tintColor={c.muted} size={14} />
                </Card>
              </Tap>
            );
          }}
          initialNumToRender={16} windowSize={9}
        />
      ) : (
        <FlatList<StopRow>
          key="paradas"
          data={stops}
          keyExtractor={(s) => s.key}
          keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
          contentContainerStyle={[PAGE, { paddingBottom: space[10] * 3 }]}
          ListHeaderComponent={header}
          ListEmptyComponent={q.length >= 2 ? <Text style={[type.body, styles.empty, { color: c.muted }]}>{loading ? "Cargando paradas…" : routes.length ? `No hay paradas con «${q}». Mira en Rutas: hay ${routes.length}.` : `No encontramos «${q}». Prueba con otro nombre o con el código del paradero.`}</Text> : undefined}
          renderItem={({ item: s }) => (
            <Tap onPress={() => openStop(s.id, s.ids)} accessibilityRole="button" accessibilityLabel={`${s.name}, ${s.detail}`} style={styles.rowWrap}>
              <Card style={styles.row}>
                <View style={[styles.ico, { backgroundColor: s.tint }]}><SymbolView name={s.symbol} tintColor="#ffffff" size={16} /></View>
                <View style={styles.rowText}>
                  <Text style={[type.headline, { color: c.text }]} numberOfLines={2}>{s.name}</Text>
                  <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{s.detail}</Text>
                </View>
                <SymbolView name="chevron.right" tintColor={c.muted} size={14} />
              </Card>
            </Tap>
          )}
          initialNumToRender={14} windowSize={9}
        />
      )}
    </SafeAreaView>
  );
}

/** Una búsqueda reciente lista para mostrar (o nada, si la ruta o la parada ya no existe en la red de hoy). */
function recentRow(item: RecentSearch): { key: string; item: RecentSearch; title: string; sub: string; route?: Route; symbol: SFSymbol; tint?: string }[] {
  if (item.k === "route") {
    const r = transit.network.routes.get(item.id);
    return r ? [{ key: "r" + r.id, item, title: r.longName ? routeTitle(r) : `Ruta ${r.shortName}`, sub: `Ruta ${r.shortName} · ${SYSTEM_LABEL[r.system]}`, route: r, symbol: "bus.fill" }] : [];
  }
  if (item.k === "stop") {
    const st = transit.stopById(item.id);
    if (!st) return [];
    const all = (item.ids ?? []).map((id) => transit.stopById(id)).filter((x): x is NonNullable<typeof x> => !!x);
    const d = describeStopGroup(transit, { key: st.id, title: transit.labelOf(st).title, stops: all.length ? all : [st], position: st.position });
    return [{ key: "s" + st.id, item, title: d.kind === "Paradero" || all.length > 1 ? d.name : stopLabelText(transit.labelOf(st)), sub: d.detail, symbol: ICON[d.kind], tint: d.kind === "Paradero" ? SYSTEM_COLOR.zonal : SYSTEM_COLOR.troncal }];
  }
  const pl = item.place;
  return [{ key: "p" + pl.name + pl.position.lat, item, title: pl.name.split(" · ")[0]!, sub: pl.detail ?? "Cómo llegar", symbol: "mappin" }];
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  title: { paddingHorizontal: space[5], paddingTop: space[2] },
  search: { flexDirection: "row", alignItems: "center", gap: space[2], marginHorizontal: space[5], marginTop: space[4], marginBottom: space[3], minHeight: 48, borderRadius: radius.lg, borderCurve: "continuous", paddingHorizontal: space[4], shadowOpacity: 0.06, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, ...lift(4, 14, 0.07) },
  input: { flex: 1, minHeight: 48 },
  segments: { marginHorizontal: space[5], marginBottom: space[3] },
  hintWrap: { marginHorizontal: space[5], marginBottom: space[3], gap: space[3] },
  rowWrap: { marginHorizontal: space[5], marginBottom: space[3] },
  rowWrap0: {},
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  row: { flexDirection: "row", alignItems: "center", gap: space[3], padding: space[3] },
  rowText: { flex: 1, gap: 2 },
  ico: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  empty: { textAlign: "center", marginTop: space[10], marginHorizontal: space[5] },
});
