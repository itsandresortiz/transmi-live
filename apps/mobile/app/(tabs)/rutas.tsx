import { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SymbolView, type SFSymbol } from "@/ui/Symbol";
import { router } from "expo-router";
import { describeStopGroup, findBuses, looksLikeBus, matchParts, placeToPlan, sameSpot, searchRoutes, searchStopGroups, type PlanPlace } from "@transmi/application";
import { SYSTEM_LABEL, systemFullLabel, routeCodes, routeTitle, routeVariant, stopLabelText, type Route } from "@transmi/domain";
import { transit } from "@/composition-root";
import { useTransitVersion } from "@/hooks";
import { useSaved } from "@/favorites";
import { PAGE, Tap } from "@/ui/kit";
import { ListHead, ListRow, type ListRowProps } from "@/ui/ListRow";
import { GlassSegments } from "@/ui/GlassSegments";
import { usePlaceIndex } from "@/lugaresOficiales";
import { geocode } from "@/geocode";
import { locateMe } from "@/location";
import { usePlanner } from "@/planner/store";
import { useRecents } from "@/recents";
import type { RecentSearch } from "@transmi/application";
import { lift, SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";

type Kind = "todo" | "rutas" | "paradas" | "lugares";
const PLACEHOLDER: Record<Kind, string> = { todo: "Ruta, parada, lugar o bus", rutas: "Número o nombre de la ruta", paradas: "Parada, estación o código", lugares: "Lugar o dirección" };
/** Lo que se pinta en la lista: títulos de grupo, filas y textos de ayuda. */
type Item = { key: string } & ({ t: "head"; title: string; action?: string; onAction?(): void; a11y?: string } | { t: "row"; row: ListRowProps } | { t: "note"; text: string; link?: { label: string; a11y: string; go(): void } });
/** Una parada, estación o portal en la lista: a cuál abrir, cómo se llama y una línea que dice qué es. */
interface StopRow { key: string; id: string; /** Todos sus vagones o paradas, si es una estación. */ ids?: string[]; name: string; detail: string; symbol: SFSymbol; tint: string }
const ICON: Record<"Estación" | "Portal" | "Paradero", SFSymbol> = { Estación: "tram.fill", Portal: "building.2.fill", Paradero: "signpost.right.fill" };

/** Buscador: un solo campo para rutas, paradas, lugares y buses. «Todo» mezcla lo mejor de cada grupo; las otras pestañas muestran la lista completa. */
export default function Buscar() {
  const c = useColors();
  const version = useTransitVersion();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Kind>("todo");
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
  const official = useMemo(() => (placeIx && q.length >= 3 && !busQuery ? placeIx.search(q, near, 8).map((pl) => placeToPlan(transit, pl)) : []), [placeIx, q, near, busQuery]);   // eslint-disable-line react-hooks/exhaustive-deps
  const [remote, setRemote] = useState<PlanPlace[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    setRemote([]);
    if (q.length < 4 || busQuery) return;
    const id = ++seq.current, ctl = new AbortController();
    const t = setTimeout(() => { void geocode(q, near, ctl.signal).then((r) => { if (id === seq.current) setRemote(r); }).catch(() => undefined); }, 450);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q, busQuery]);   // eslint-disable-line react-hooks/exhaustive-deps
  const places = useMemo(() => {
    const out: PlanPlace[] = [...official];
    for (const r of remote) if (out.length < 12 && !out.some((o) => Math.abs(o.position.lat - r.position.lat) + Math.abs(o.position.lon - r.position.lon) < 0.0008 || sameSpot(o, r))) out.push(r);
    return out;
  }, [official, remote]);
  const goTo = (place: PlanPlace) => {
    useRecents.getState().addSearch({ k: "place", place }); useRecents.getState().addPlace(place);
    usePlanner.setState({ origin: null }); usePlanner.getState().setDest(place); router.navigate("/viaje");
  };
  // lo que se abre desde aquí queda en «Recientes» (solo en este teléfono), para volver con un toque sin escribirlo otra vez
  const openRoute = (id: string) => { useRecents.getState().addSearch({ k: "route", id }); router.push({ pathname: "/route/[id]", params: { id } }); };
  const openStop = (id: string, ids?: readonly string[]) => { useRecents.getState().addSearch(ids && ids.length > 1 ? { k: "stop", id, ids } : { k: "stop", id }); router.push({ pathname: "/stop/[id]", params: { id } }); };
  const recentPlaces = useRecents((r) => r.places);
  const recentSearches = useRecents((r) => r.searches);
  const recent = useMemo(() => recentSearches.flatMap((x) => recentRow(x)).slice(0, 6), [recentSearches, version]);   // eslint-disable-line react-hooks/exhaustive-deps

  const loading = !transit.network.routes.size;
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    // un grupo: título y filas pegadas (la primera y la última llevan las esquinas redondas)
    const group = (title: string, rows: (ListRowProps & { key: string })[], more?: { action: string; onAction(): void; a11y?: string }) => {
      if (!rows.length) return;
      if (title) out.push({ key: "h" + title, t: "head", title, ...more });
      rows.forEach(({ key, ...row }, i) => out.push({ key: title + key, t: "row", row: { ...row, first: i === 0, last: i === rows.length - 1 } }));
    };
    const routeRow = (r: Route) => {
      const codes = routeCodes(r), sub = [systemFullLabel(r.system), codes.length > 1 ? codes.join(" y ") : "", routeVariant(r) ?? ""].filter(Boolean).join(" · ");
      return { key: r.id, route: r, title: r.longName ? routeTitle(r) : SYSTEM_LABEL[r.system], sub, match: q, onPress: () => openRoute(r.id), a11y: `Ruta ${r.shortName}, ${sub}${r.longName ? `, ${routeTitle(r)}` : ""}` };
    };
    const stopRow = (s: StopRow) => ({ key: s.key, symbol: s.symbol, tint: s.tint, title: s.name, sub: s.detail, match: q, onPress: () => openStop(s.id, s.ids) });
    const placeRow = (pl: PlanPlace, i: number) => ({ key: `${pl.name}${i}`, title: pl.name.split(" · ")[0]!, sub: pl.detail, match: q, go: "trip" as const, onPress: () => goTo(pl), a11y: `Cómo llegar a ${pl.name}${pl.detail ? `, ${pl.detail}` : ""}` });
    const enBus = { key: "enbus", symbol: "bus.fill" as SFSymbol, title: "¿En qué bus vas?", sub: "Lo encontramos con tu ubicación", onPress: () => router.push("/enbus"), a11y: "¿En qué bus vas? Encontrarlo con mi ubicación" };
    const cerca = { key: "cerca", symbol: "location.fill" as SFSymbol, tint: "#3b82f6", title: "Paradas cerca de mí", sub: "Con los buses que vienen", onPress: () => router.push("/cerca") };

    if (q.length < 2) {
      if (kind === "todo") group("", [enBus, cerca]);
      if (kind === "rutas") group("", [enBus]);
      if (kind === "paradas") group("", [cerca]);
      if (kind === "todo") {
        group("RECIENTES", recent.map((x) => ({ key: x.key, route: x.route, symbol: x.symbol, tint: x.tint, title: x.title, sub: x.sub, go: x.item.k === "place" ? "trip" as const : "open" as const, onPress: () => (x.item.k === "route" ? openRoute(x.item.id) : x.item.k === "stop" ? openStop(x.item.id, x.item.ids) : goTo(x.item.place)) })),
          { action: "Borrar", onAction: () => useRecents.getState().clearSearches(), a11y: "Borrar las búsquedas recientes" });
      }
      if (kind === "todo" || kind === "paradas") group("TUS PARADAS", stops.map(stopRow));
      if (kind === "paradas" && !stops.length) out.push({ key: "np", t: "note", text: "Escribe el nombre de la parada, estación o portal, o el código que sale en el paradero." });
      if (kind === "lugares") {
        group("RECIENTES", recentPlaces.map((p, i) => ({ ...placeRow(p, i), match: undefined })), { action: "Borrar", onAction: () => useRecents.getState().clearPlaces(), a11y: "Borrar los lugares recientes" });
        out.push({ key: "nl", t: "note", text: "Escribe un lugar («cc andino») o una dirección («calle 72 # 10-34») y te decimos cómo llegar." });
      }
      // un solo número o letra ya filtra las rutas («7», «B»)
      if (kind === "rutas" || (kind === "todo" && q)) { if (loading) out.push({ key: "nc", t: "note", text: "Cargando rutas…" }); else group(q ? "RUTAS" : "TODAS LAS RUTAS", (kind === "rutas" ? routes : routes.slice(0, 5)).map(routeRow), kind === "todo" && routes.length > 5 ? { action: `Ver las ${routes.length}`, onAction: () => setKind("rutas"), a11y: `Ver las ${routes.length} rutas` } : undefined); }
      return out;
    }

    if (busQuery && kind === "todo") {
      group("BUSES", buses.map((v) => {
        const r = transit.routeOf(v), head = transit.sequenceForDisplay(v)?.shape.headsign;
        return { key: v.id, route: r, symbol: "bus.fill" as SFSymbol, tint: SYSTEM_COLOR[v.system], title: [v.label, v.plate].filter(Boolean).join(" · "), sub: head ? `Hacia ${head}` : r ? routeTitle(r) : SYSTEM_LABEL[v.system], match: q, onPress: () => router.push({ pathname: "/bus/[id]", params: { id: v.id } }), a11y: `Bus ${v.plate ?? v.label}, ruta ${r?.shortName ?? ""}` };
      }));
      if (!buses.length && !loading) out.push({ key: "nb", t: "note", text: `Ningún bus con «${q}» está enviando su ubicación ahora. Puede que haya terminado su recorrido o que TransMilenio no esté recibiendo su señal.`, link: { label: "¿Vas en ese bus? Te seguimos con tu ubicación ›", a11y: "Voy en ese bus: seguirme con mi ubicación", go: () => router.push("/enbus") } });
    }
    const all = kind === "todo";
    const more = (n: number, max: number, to: Kind, what: string) => (all && n > max ? { action: n >= 40 ? "Ver todas" : `Ver las ${n}`, onAction: () => setKind(to), a11y: `Ver las ${n} ${what}` } : undefined);
    const addRoutes = () => { if (all || kind === "rutas") group("RUTAS", (all ? routes.slice(0, 4) : routes).map(routeRow), more(routes.length, 4, "rutas", "rutas")); };
    const addStops = (list = stops) => { if (all || kind === "paradas") group("PARADAS Y ESTACIONES", (all ? list.slice(0, 5) : list).map(stopRow), more(list.length, 5, "paradas", "paradas")); };
    const addPlaces = () => { if (all || kind === "lugares") group("LUGARES · CÓMO LLEGAR", (all ? places.slice(0, 4) : places).map(placeRow), all && places.length > 4 ? { action: "Ver más", onAction: () => setKind("lugares"), a11y: "Ver más lugares" } : undefined); };
    // si se escribió el número de una ruta, las rutas van de primeras; si es un nombre («suba», «andino»), primero paradas y lugares
    const code = q.toLowerCase().replace(/\s+/g, "");
    if (routes[0] && routeCodes(routes[0]).some((x) => x.toLowerCase().startsWith(code))) {
      // con «b1» también coinciden códigos de paraderos («304B10»): en «Todo» solo salen las paradas que lo llevan en el nombre
      addRoutes(); addStops(all ? stops.filter((s) => matchParts(s.name, q).some((x) => x.hit)) : stops); addPlaces();
    } else { addStops(); addPlaces(); addRoutes(); }
    if (!out.length) {
      const elsewhere = kind === "rutas" ? stops.length + places.length : kind === "paradas" ? routes.length + places.length : kind === "lugares" ? routes.length + stops.length : 0;
      out.push({ key: "none", t: "note", text: loading ? "Cargando rutas y paradas…" : `No encontramos «${q}»${all ? ". Prueba con otro nombre, un número de ruta o el código del paradero." : " aquí."}`, link: elsewhere ? { label: "Buscar en todo ›", a11y: "Buscar en todo", go: () => setKind("todo") } : undefined });
    }
    return out;
  }, [version, q, kind, routes, stops, places, buses, recent, recentPlaces, loading, busQuery]);   // eslint-disable-line react-hooks/exhaustive-deps

  // al cambiar de pestaña o de búsqueda, la lista vuelve arriba
  const list = useRef<FlatList<Item>>(null);
  useEffect(() => { list.current?.scrollToOffset({ offset: 0, animated: false }); }, [q, kind]);

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.bg }]} edges={["top"]}>
      <Text style={[type.largeTitle, styles.title, { color: c.text }]} accessibilityRole="header">Buscar</Text>
      <View style={[styles.search, { backgroundColor: c.card, shadowColor: c.shadow }]}>
        <SymbolView name="magnifyingglass" tintColor={c.muted} size={17} />
        <TextInput selectionColor={c.accent} cursorColor={c.accent} underlineColorAndroid="transparent"
          value={query} onChangeText={setQuery} placeholder={PLACEHOLDER[kind]} placeholderTextColor={c.muted}
          autoCorrect={false} autoCapitalize="none" returnKeyType="search"
          accessibilityLabel="Buscar una ruta, parada, estación, lugar o bus" style={[type.body, styles.input, { color: c.text }]}
        />
        {/* X propia: la del sistema solo existe en iPhone */}
        {query ? <Tap onPress={() => setQuery("")} haptic={false} accessibilityRole="button" accessibilityLabel="Borrar lo escrito"><SymbolView name="xmark.circle.fill" tintColor={c.muted} size={18} /></Tap> : null}
      </View>
      <View style={styles.segments}>
        <GlassSegments<Kind> variant="plain" value={kind} onChange={setKind}
          items={[{ key: "todo", label: "Todo" }, { key: "rutas", label: "Rutas" }, { key: "paradas", label: "Paradas" }, { key: "lugares", label: "Lugares" }]} />
      </View>
      <FlatList<Item>
        ref={list} data={items} keyExtractor={(x) => x.key}
        keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled"
        contentContainerStyle={[PAGE, { paddingHorizontal: space[5], paddingTop: space[1], paddingBottom: space[10] * 3 }]}
        renderItem={({ item: x }) => x.t === "head" ? <ListHead title={x.title} action={x.action} onAction={x.onAction} a11y={x.a11y} />
          : x.t === "row" ? <ListRow {...x.row} />
          : (
            <View style={styles.note}>
              <Text style={[type.body, { color: c.muted, textAlign: "center" }]}>{x.text}</Text>
              {x.link ? <Tap onPress={x.link.go} accessibilityRole="button" accessibilityLabel={x.link.a11y}><Text style={[type.headline, { color: c.accent, textAlign: "center" }]}>{x.link.label}</Text></Tap> : null}
            </View>
          )}
        initialNumToRender={14} windowSize={9}
      />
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
  note: { gap: space[3], marginTop: space[6], marginHorizontal: space[3] },
  segments: { marginHorizontal: space[5], marginBottom: space[3] },
});
