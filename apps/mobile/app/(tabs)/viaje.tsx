import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { downText } from "@/lastService";
import { ActivityIndicator, BackHandler, Keyboard, PanResponder, Platform, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { StatusBar } from "expo-status-bar";
import { useAccessibility } from "@/accessibility";
import { FeedStatus } from "@/ui/FeedStatus";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router, useIsFocused } from "expo-router";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { SymbolView } from "@/ui/Symbol";
import * as Haptics from "expo-haptics";
import { type PlaceIndex, TRAVEL_CHOICES, alertView, describePoint, destinationNotices, type Itinerary, type PlanPlace, type RideLeg, type TransferPoint, normalizePlace, placeToPlan, sameSpot, searchPlanPlaces, tidyName, stopParts, transferDetail, transferNext, transfersOf, tripGeometry } from "@transmi/application";
import { TransitMap, type TransitMapHandle } from "@/map/TransitMap";
import { placeText } from "@/trip";
import { NextBus } from "@/ui/NextBus";
import { usePlaceIndex } from "@/lugaresOficiales";
import { SYSTEM_LABEL } from "@transmi/domain";
import { transit } from "@/composition-root";
import { geocode } from "@/geocode";
import { locateMe, locateQuietly } from "@/location";
import { useNow, useTransitVersion } from "@/hooks";
import { durText, hm, isRide, isWalk, meters, mins, transfersText } from "@/planner/format";
import { nowMode, sorted, usePlanner, type When } from "@/planner/store";
import { useSaved } from "@/favorites";
import { useRecents } from "@/recents";
import { Card, Chip, PrimaryButton, RoundButton, Skeleton, Tap, PAGE, enterRow, smoothLayout } from "@/ui/kit";
import { TripBar, legColor } from "@/ui/TripBar";
import { TripBanner } from "@/ui/TripBanner";
import { allowAlerts } from "@/notify";
import { tipOnce } from "@/tips";
import { useTrip } from "@/trip";
import { RouteBadge } from "@/ui/RouteBadge";
import { SYSTEM_COLOR, lift, radius, space, type, useColors } from "@/ui/theme";

type Field = "origin" | "dest";

export default function Viaje() {
  const c = useColors();
  const p = usePlanner();
  useTransitVersion();
  const [editing, setEditing] = useState<Field | null>(null);
  const [text, setText] = useState("");
  // «Elegir en el mapa»: la hoja se esconde y queda el mapa completo con un pin fijo en el centro
  const [picking, setPicking] = useState<Field | null>(null);
  // al tocar un campo se ve lo que ya tenía (seleccionado: si escribes, lo reemplazas). Mientras no escribas nada se muestran «Recientes»,
  // no resultados de búsqueda para ese nombre; antes se borraba todo al tocar y, sin escribir, volvía a aparecer
  const [typed, setTyped] = useState(false);
  const q = typed ? text.trim() : "";
  const [remote, setRemote] = useState<PlanPlace[]>([]);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  // la primera vez que se abre «Cómo llegar»: hoja de consejo
  const tabFocused = useIsFocused();
  useEffect(() => { if (tabFocused) void tipOnce("plan", 600); }, [tabFocused]);

  const local = useMemo(() => (q.length >= 2 ? searchPlanPlaces(transit, q, 6) : []), [q]);   // eslint-disable-line react-hooks/exhaustive-deps
  // lugares oficiales de Bogotá (Catastro), buscados en el teléfono al instante y sin señal: centros comerciales, colegios, hospitales…
  const placeIx = usePlaceIndex();
  const [near, setNear] = useState<{ lat: number; lon: number } | null>(null);
  useEffect(() => { if (editing) void locateMe().then((m) => setNear(m ?? null)).catch(() => undefined); }, [editing]);   // eslint-disable-line react-hooks/exhaustive-deps
  const official = useMemo(() => (placeIx && q.length >= 2 ? placeIx.search(q, near, 5).map((pl) => placeToPlan(transit, pl)) : []), [placeIx, q, near]);   // eslint-disable-line react-hooks/exhaustive-deps

  // direcciones y lugares (Photon / OpenStreetMap): cuando la persona deja de escribir un momento
  useEffect(() => {
    setRemote([]);
    if (q.length < 3) { setBusy(false); return; }
    const id = ++seq.current, ctl = new AbortController();
    setBusy(true);
    const t = setTimeout(() => { void locateQuietly().then((me) => geocode(q, me, ctl.signal)).then((r) => { if (id === seq.current) setRemote(r); }).catch(() => undefined).finally(() => { if (id === seq.current) setBusy(false); }); }, 380);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const saveAs = usePlanner((st) => st.saveAs);
  const saved = useSaved();
  // desde «Guardar casa / trabajo» de Inicio: se abre el buscador del destino y lo que se elija se guarda
  useEffect(() => { if (saveAs) { setEditing("dest"); setText(""); } }, [saveAs]);
  // si otra pantalla pone el destino o el origen («Cómo llegar a esta parada», «Casa», «Buscar otra opción»), se muestran los resultados,
  // no lo que quedó a medio escribir en el buscador
  const placed = useRef({ dest: p.dest, origin: p.origin });
  useEffect(() => {
    if (placed.current.dest === p.dest && placed.current.origin === p.origin) return;
    placed.current = { dest: p.dest, origin: p.origin };
    setEditing(null); setText(""); setPicking(null);
    if (usePlanner.getState().saveAs) usePlanner.getState().setSaveAs(null);
  }, [p.dest, p.origin]);
  const recents = useRecents((r) => r.places);
  const choose = (place: PlanPlace, field: Field | null = editing) => {
    useRecents.getState().addPlace(place);
    if (field === "origin") p.setOrigin(place);
    else {
      p.setDest(place);
      if (saveAs) { saved.setPlace(saveAs, place); usePlanner.getState().setSaveAs(null); void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); }
    }
    setEditing(null); setText(""); Keyboard.dismiss();
  };
  const pickOnMap = () => { setPicking(editing); setEditing(null); setText(""); Keyboard.dismiss(); };
  const stopPicking = () => { const f = picking; setPicking(null); if (saveAs) setEditing(f); };      // guardando casa o trabajo se vuelve al buscador
  const useMe = () => { p.setOrigin(null); setEditing(null); setText(""); Keyboard.dismiss(); };
  // Al elegir un lugar el campo puede seguir con el cursor puesto: si la persona vuelve a escribir o borra ahí mismo,
  // no llega un «foco» nuevo, así que la búsqueda se reabre también con el primer cambio de texto.
  // Si la persona toca un campo y cierra el teclado sin escribir nada, vuelven las opciones del viaje (antes quedaba la pantalla vacía).
  const leave = (f: Field) => () => { if (!q && !saveAs) setEditing((e) => (e === f ? null : e)); };
  const typeIn = (f: Field) => (t: string) => { if (editing !== f) setEditing(f); setText(t); setTyped(true); };
  const focus = (f: Field, current: string) => () => { setEditing(f); setText(current); setTyped(false); };
  const clear = () => { setText(""); setTyped(true); };

  // la opción que se ve en el mapa
  const selected = !editing && p.dest ? sorted(p.results, p.sortBy)[p.sel] : undefined;
  const sheet = useSheet(editing ? 2 : null);
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.screen, { backgroundColor: c.bg }]}>
      {tabFocused ? <StatusBar style={c.dark ? "light" : "dark"} /> : null}
      <PlanMap it={picking ? null : selected ?? null} bottom={sheet.height}
        pick={picking ? { field: picking, saveAs, from: (picking === "origin" ? p.origin : saveAs ? null : p.dest)?.position ?? null, places: placeIx, onCancel: stopPicking, onDone: (pl) => { const f = picking; setPicking(null); choose(pl, f); } } : null} />
      {picking ? null : <View pointerEvents="none" style={[styles.feed, { top: insets.top + space[2] }]}><FeedStatus light /></View>}
      <Animated.View style={[styles.sheet, { backgroundColor: c.bg, display: picking ? "none" : "flex" }, sheet.style]}>
        <View {...sheet.pan} style={styles.grab} accessible accessibilityRole="adjustable" accessibilityLabel="Tamaño de la lista"
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]} onAccessibilityAction={(e) => sheet.step(e.nativeEvent.actionName === "increment" ? 1 : -1)}>
          <Tap onPress={() => sheet.step(sheet.snap === 2 ? -2 : 1)} accessibilityLabel={sheet.snap === 2 ? "Bajar la lista para ver el mapa" : "Subir la lista"} style={styles.grabTap}>
            <View style={[styles.handle, { backgroundColor: c.line }]} />
          </Tap>
        </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={[PAGE, { paddingTop: 0, paddingBottom: insets.bottom + space[10] * 3 }]}>
        <Text style={[type.headline, styles.title, { color: c.text }]} accessibilityRole="header">¿Cómo llegar?</Text>
        <View style={{ paddingHorizontal: space[5] }}><TripBanner /></View>
        {saveAs ? (
          <View style={styles.pad}>
            <Card style={{ gap: space[1], borderWidth: 1.5, borderColor: c.accent }} >
              <Text style={[type.headline, { color: c.text }]}>{saveAs === "home" ? "¿Dónde queda tu casa?" : "¿Dónde queda tu trabajo?"}</Text>
              <Text style={[type.body, { color: c.muted }]}>Busca la dirección, una estación o una parada y la guardamos para llegar con un toque.</Text>
              <Tap onPress={() => { usePlanner.getState().setSaveAs(null); setEditing(null); }} accessibilityRole="button" accessibilityLabel="Cancelar"><Text style={[type.caption, { color: c.accent, fontSize: 14 }]}>Cancelar</Text></Tap>
            </Card>
          </View>
        ) : null}

        <View style={styles.pad}>
          <Card style={styles.fields}>
            <FieldRow dot="#3b82f6" label="Desde" value={p.origin?.name ?? "Mi ubicación"} active={editing === "origin"} text={text} onFocus={focus("origin", p.origin?.name ?? "")} onClear={clear} onChange={typeIn("origin")} onBlur={leave("origin")} />
            <View style={[styles.sep, { backgroundColor: c.line }]} />
            <FieldRow dot={c.accent} label="Hasta" value={p.dest?.name ?? ""} placeholder="¿A dónde vas?" active={editing === "dest"} text={text} onFocus={focus("dest", saveAs ? "" : p.dest?.name ?? "")} onClear={clear} onChange={typeIn("dest")} onBlur={leave("dest")} />
            <Tap onPress={() => void p.swap()} accessibilityRole="button" accessibilityLabel="Intercambiar origen y destino" style={[styles.swap, { backgroundColor: c.ink }]}>
              <SymbolView name="arrow.up.arrow.down" tintColor={c.onInk} size={16} />
            </Tap>
          </Card>
        </View>

        {editing ? (
          <View style={styles.pad}>
            {editing === "origin" ? <Row symbol="location.fill" title="Mi ubicación" sub="Usar donde estoy ahora" onPress={useMe} /> : null}
            {!q ? <Row symbol="mappin" title="Elegir en el mapa" sub="Mueve el mapa hasta el punto exacto" onPress={pickOnMap} /> : null}
            {!q && recents.length ? <RecentPlaces places={recents} onPick={choose} /> : null}
            {local.map((r) => <Row key={`l${r.name}${r.position.lat}`} symbol={r.kind === "Portal" ? "building.2.fill" : r.kind === "Estación" ? "tram.fill" : "signpost.right.fill"} tint={r.kind === "Paradero" ? SYSTEM_COLOR.zonal : SYSTEM_COLOR.troncal} title={r.name} sub={r.detail} onPress={() => choose(r)} />)}
            {official.map((r) => <Row key={`o${r.name}${r.position.lat}`} symbol="mappin.circle.fill" tint={c.accent} title={r.name} sub={r.detail} onPress={() => choose(r)} />)}
            {remote.filter((r) => !official.some((o) => sameName(o.name, r.name) || sameSpot(o, r))).map((r) => <Row key={`r${r.name}${r.position.lat}`} symbol="mappin.circle.fill" title={r.name.split(" · ")[0]!} sub={r.detail ?? `Dirección o lugar · ${r.name.split(" · ").slice(1).join(" · ") || "Bogotá"}`} onPress={() => choose(r)} />)}
            {busy ? <ActivityIndicator style={{ marginTop: space[3] }} /> : null}
            {q.length >= 3 && !busy && !official.length && !remote.length && downText().offline ? <Text style={[type.caption, { color: c.muted, padding: space[3] }]}>Sin conexión: ahora no se pueden buscar direcciones.</Text> : null}
            {q.length >= 3 && !busy && !local.length && !official.length && !remote.length ? <Text style={[type.body, { color: c.muted, padding: space[3] }]}>No encontramos «{q}». Prueba con una estación, una calle con número o un lugar conocido, o búscalo tú en el mapa.</Text> : null}
            {q.length >= 3 && !busy && !local.length && !official.length && !remote.length ? <Row symbol="mappin" title="Elegir en el mapa" sub="Mueve el mapa hasta el punto exacto" onPress={pickOnMap} /> : null}
          </View>
        ) : p.dest ? (
          <>
            <SavePlace dest={p.dest} />
            <WhenRow when={p.when} onChange={p.setWhen} />
            <View style={[styles.pad, { marginBottom: space[4] }]}>
              <Text style={[type.caption, { color: c.muted, marginBottom: space[2] }]}>Viajar en</Text>
              {/* una sola elección, como se dice al viajar: «en TransMilenio» o «en SITP» (zonal, dual y alimentador) */}
              <View style={styles.chips}>
                {TRAVEL_CHOICES.map((m) => <Chip key={m.key} label={m.short} selected={p.modes === m.key} dot={m.key === "todos" ? undefined : SYSTEM_COLOR[m.key === "transmilenio" ? "troncal" : "zonal"]} onPress={() => p.setModes(m.key)} />)}
              </View>
            </View>
            <Results />
          </>
        ) : (
          <View style={styles.pad}>
            {/* lo que buscaste hace poco: un toque y sale el viaje, sin escribirlo otra vez */}
            {recents.length ? <RecentPlaces places={recents.slice(0, 4)} onPick={(pl) => { useRecents.getState().addPlace(pl); p.setDest(pl); }} /> : null}
          </View>
        )}
      </ScrollView>
      </Animated.View>
    </View>
  );
}

/** Alturas de la hoja sobre el mapa: baja (se ve el viaje), media y alta (al escribir). Se arrastra desde la manija o se toca. */
function useSheet(force: 0 | 1 | 2 | null) {
  const { height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { reduceMotion } = useAccessibility();
  const snaps = useMemo(() => [Math.round(H * 0.36), Math.round(H * 0.58), Math.round(H - insets.top - space[8])], [H, insets.top]);
  const [snap, setSnap] = useState<0 | 1 | 2>(1);
  const h = useSharedValue(snaps[1]!);
  const go = (i: 0 | 1 | 2) => {
    setSnap(i);
    h.value = reduceMotion ? withTiming(snaps[i]!, { duration: 0 }) : withSpring(snaps[i]!, { damping: 22, stiffness: 220, mass: 0.8 });
  };
  useEffect(() => { if (force != null) go(force); else if (snap === 2) go(1); }, [force]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { go(snap); }, [snaps]);   // eslint-disable-line react-hooks/exhaustive-deps
  const start = useRef(0);
  const pan = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderGrant: () => { start.current = h.value; },
    onPanResponderMove: (_, g) => { h.value = Math.max(snaps[0]! - 40, Math.min(snaps[2]!, start.current - g.dy)); },
    onPanResponderRelease: (_, g) => {
      const target = h.value - g.vy * 180;      // un tirón rápido llega a la siguiente altura
      let best: 0 | 1 | 2 = 0;
      snaps.forEach((v, i) => { if (Math.abs(v - target) < Math.abs(snaps[best]! - target)) best = i as 0 | 1 | 2; });
      if (best < 2) Keyboard.dismiss();
      go(best);
    },
  }), [snaps]);   // eslint-disable-line react-hooks/exhaustive-deps
  const style = useAnimatedStyle(() => ({ height: h.value }));
  return { snap, height: snaps[snap]!, style, pan: pan.panHandlers, step: (d: number) => go(Math.max(0, Math.min(2, snap + d)) as 0 | 1 | 2) };
}

/** El mapa a pantalla completa detrás de la hoja: el viaje elegido (caminata punteada, recorrido de cada bus, dónde subir y bajar y los
 *  buses de esas rutas en vivo), encuadrado en la parte que deja libre la hoja. */
function PlanMap({ it, bottom, pick }: { it: Itinerary | null; bottom: number; pick: Omit<PickProps, "map" | "moves" | "moving"> | null }) {
  const map = useRef<TransitMapHandle>(null);
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const shape = it ? it.legs.map((l) => (isRide(l) ? `${l.routeId}:${l.board.id}>${l.alight.id}` : "w")).join("|") : "";
  const version = transit.network.shapes.size;
  const geo = useMemo(() => (it ? tripGeometry(transit, it, placeText) : null), [shape, version]);   // eslint-disable-line react-hooks/exhaustive-deps
  const routeIds = useMemo(() => (it ? it.legs.flatMap((l) => (isRide(l) ? [l.routeId] : [])) : []), [shape]);   // eslint-disable-line react-hooks/exhaustive-deps
  const { height: H } = useWindowDimensions();
  const located = useRef(false);
  // eligiendo un punto: cada vez que el mapa se queda quieto se mira qué hay bajo el pin
  const [moves, setMoves] = useState(0), [moving, setMoving] = useState(false);
  const picking = !!pick;
  const onView = useCallback(() => { setMoving(false); setMoves((n) => n + 1); }, []);
  const onMoveStart = useCallback(() => setMoving(true), []);
  const fit = (manual = false) => {
    if (picking) return;
    // con la hoja alta casi no queda mapa: un margen más grande que el mapa mismo no es un encuadre válido (no se intenta)
    if (bottom > H * 0.7) return;
    const pts = geo ? geo.legs.flatMap((l) => l.line) : [];
    if (pts.length > 1) map.current?.fit(pts, 56, bottom - insets.bottom);
    else if (manual || !located.current) { located.current = true; void locateMe().then((m) => { if (m) map.current?.flyTo(m.lat, m.lon, 14.5); }).catch(() => undefined); }
  };
  useEffect(() => { const t = setTimeout(fit, 450); return () => clearTimeout(t); }, [geo, bottom, picking]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <TransitMap ref={map} compact active={focused} trip={geo} onlyRoutes={geo ? routeIds : []} showSignals={false} attributionPosition={{ top: insets.top + 56, left: 8 }}
        onView={picking ? onView : undefined} onMoveStart={picking ? onMoveStart : undefined}
        // eligiendo un punto, tocar una parada lleva el pin hasta ella en vez de abrir su ficha
        onBus={(bid) => { if (!picking) router.push({ pathname: "/bus/[id]", params: { id: bid } }); }}
        onStop={(sid) => { if (!picking) { router.push({ pathname: "/stop/[id]", params: { id: sid } }); return; } const s = transit.stopById(sid); if (s) map.current?.flyTo(s.position.lat, s.position.lon, 17); }} />
      {pick ? <PickPoint {...pick} map={map} moves={moves} moving={moving} /> : (
      <View style={[styles.mapBtn, { bottom: bottom + space[3] }]}><RoundButton symbol={geo ? "viewfinder" : "location.fill"} label={geo ? "Encuadrar el viaje en el mapa" : "Ir a mi ubicación"} onPress={() => fit(true)} size={44} light /></View>
      )}
    </>
  );
}

interface PickProps {
  field: Field; saveAs: "home" | "work" | null;
  /** Lo que ya había en ese campo: el mapa arranca ahí (si no, donde estás). */
  from: { lat: number; lon: number } | null;
  places: PlaceIndex | null; map: RefObject<TransitMapHandle | null>; moves: number; moving: boolean;
  onCancel(): void; onDone(p: PlanPlace): void;
}
/** Elegir un punto en el mapa: el pin se queda en el centro y lo que se mueve es el mapa (el dedo no tapa el sitio, como al tocar). */
function PickPoint({ field, saveAs, from, places, map, moves, moving, onCancel, onDone }: PickProps) {
  const c = useColors(), insets = useSafeAreaInsets(), { reduceMotion } = useAccessibility();
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [spot, setSpot] = useState<PlanPlace | null>(null);
  const seen = useRef(moves);
  seen.current = moves;
  // `first`: al abrir. Si la ubicación tarda y la persona ya movió el mapa, no se le quita de donde lo puso
  const toMe = (first = false) => { const at = seen.current; void locateMe().then((m) => { if (m && !(first && seen.current !== at)) map.current?.flyTo(m.lat, m.lon, 16.5); }).catch(() => undefined); };
  useEffect(() => { if (from) map.current?.flyTo(from.lat, from.lon, 16.5); else toMe(true); }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!size) return;
    let on = true;
    void map.current?.pointAt(size.w / 2, size.h / 2).then((at) => { if (on && at) setSpot(describePoint(transit, places, at)); });
    return () => { on = false; };
  }, [moves, size, places]);   // eslint-disable-line react-hooks/exhaustive-deps
  const focused = useIsFocused();
  useEffect(() => { if (!focused) return; const sub = BackHandler.addEventListener("hardwareBackPress", () => { onCancel(); return true; }); return () => sub.remove(); }, [onCancel, focused]);
  // el pin se levanta un poco mientras el mapa se mueve y cae al soltar
  const up = useSharedValue(0);
  useEffect(() => { up.value = reduceMotion ? 0 : moving ? withTiming(1, { duration: 120 }) : withSpring(0, { damping: 14, stiffness: 260 }); }, [moving, reduceMotion, up]);
  const pin = useAnimatedStyle(() => ({ transform: [{ translateY: -up.value * 12 }] }));
  const what = saveAs === "home" ? "Tu casa" : saveAs === "work" ? "Tu trabajo" : field === "origin" ? "Punto de partida" : "Destino";
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} onLayout={(e) => { const { width: w, height: h } = e.nativeEvent.layout; setSize((s) => (s && s.w === w && s.h === h ? s : { w, h })); }}>
      <View pointerEvents="none" style={styles.pinWrap} accessible={false}>
        <Animated.View style={[styles.pin, pin]}>
          <View style={[styles.pinHead, { backgroundColor: c.accent }]}><View style={styles.pinHole} /></View>
          <View style={[styles.pinStem, { backgroundColor: c.accent }]} />
        </Animated.View>
        <View style={styles.pinFoot} />
      </View>
      <View style={[styles.pickX, { top: insets.top + space[2] }]}><RoundButton symbol="xmark" label="Cancelar y volver" onPress={onCancel} size={44} light /></View>
      <View pointerEvents="box-none" style={[styles.pickBox, { bottom: insets.bottom + space[3] }]}>
        <View style={{ alignSelf: "flex-end" }}><RoundButton symbol="location.fill" label="Ir a mi ubicación" onPress={() => toMe()} size={44} light /></View>
        <Card style={{ gap: space[3] }}>
          <View accessible accessibilityLiveRegion="polite" style={{ opacity: moving ? 0.5 : 1 }}>
            <Text style={[type.eyebrow, { color: c.muted }]}>{what.toUpperCase()}</Text>
            <Text style={[type.headline, { color: c.text, fontSize: 20, lineHeight: 26 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{spot?.name ?? "Mueve el mapa"}</Text>
            <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{spot?.detail ?? "Pon el pin en el punto exacto"}</Text>
          </View>
          <PrimaryButton label="Elegir este punto" disabled={!spot || moving} onPress={() => { if (spot) onDone(spot); }} />
        </Card>
      </View>
    </View>
  );
}

function FieldRow({ dot, label, value, placeholder, active, text, onFocus, onClear, onChange, onBlur }: { dot: string; label: string; value: string; placeholder?: string; active: boolean; text: string; onFocus(): void; /** La X: borra lo escrito sin salir del campo. */ onClear(): void; onChange(t: string): void; onBlur(): void }) {
  const c = useColors();
  return (
    <View style={styles.field}>
      <View style={[styles.fdot, { backgroundColor: dot }]} />
      <View style={{ flex: 1 }}>
        <Text style={[type.caption, { color: c.muted }]}>{label}</Text>
        <TextInput selectionColor={c.accent} cursorColor={c.accent} underlineColorAndroid="transparent" accessibilityLabel={label} value={active ? text : value} placeholder={active ? "Escribe un lugar, estación o dirección" : placeholder} placeholderTextColor={c.muted} onFocus={onFocus} onBlur={onBlur} onChangeText={onChange}
          selectTextOnFocus autoCorrect={false} returnKeyType="search" style={[type.headline, { color: c.text, paddingVertical: 2 }]} />
      </View>
      {/* X propia (la del sistema solo existe en iPhone y no se veía junto al botón de intercambiar) */}
      {active && text ? (
        <Tap onPress={onClear} haptic={false} accessibilityRole="button" accessibilityLabel={`Borrar ${label.toLowerCase()}`} style={styles.clearX}>
          <SymbolView name="xmark.circle.fill" tintColor={c.muted} size={18} />
        </Tap>
      ) : null}
      <View style={{ width: 44 }} />
    </View>
  );
}

function Row({ symbol, title, sub, tint, onPress }: { symbol: React.ComponentProps<typeof SymbolView>["name"]; title: string; sub?: string; /** Color del círculo del icono (rojo: TransMilenio; azul: paradero). */ tint?: string; onPress(): void }) {
  const c = useColors();
  return (
    <Tap onPress={onPress} accessibilityRole="button" accessibilityLabel={sub ? `${title}, ${sub}` : title} style={styles.sugg}>
      <View style={[styles.sico, { backgroundColor: tint ?? c.cardAlt }]}><SymbolView name={symbol} tintColor={tint ? "#ffffff" : c.text} size={16} /></View>
      <View style={{ flex: 1 }}><Text style={[type.headline, { color: c.text }]} numberOfLines={1}>{title}</Text>{sub ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{sub}</Text> : null}</View>
    </Tap>
  );
}

/** Lugares buscados hace poco (los de «Cómo llegar» y los que se abrieron desde Buscar), con «Borrar» para quien no quiera dejarlos. */
function RecentPlaces({ places, onPick }: { places: PlanPlace[]; onPick(p: PlanPlace): void }) {
  const c = useColors();
  return (
    <View>
      <View style={styles.recentHead}>
        <Text style={[type.eyebrow, { color: c.muted }]} accessibilityRole="header">RECIENTES</Text>
        <Tap onPress={() => { void Haptics.selectionAsync(); useRecents.getState().clearPlaces(); }} accessibilityRole="button" accessibilityLabel="Borrar las búsquedas recientes" hitSlop={10}>
          <Text style={[type.caption, { color: c.accent, fontSize: 14 }]}>Borrar</Text>
        </Tap>
      </View>
      {places.map((r) => <Row key={`h${r.name}${r.position.lat}`} symbol="clock.arrow.circlepath" title={r.name.split(" · ")[0]!} sub={r.detail ?? (r.name.includes(" · ") ? r.name.split(" · ").slice(1).join(" · ") : undefined)} onPress={() => onPick(r)} />)}
    </View>
  );
}

/** «Guardar como casa / trabajo» para el destino que se está viendo. */
function SavePlace({ dest }: { dest: PlanPlace }) {
  const c = useColors();
  const saved = useSaved();
  const same = (p: PlanPlace | null) => !!p && Math.abs(p.position.lat - dest.position.lat) < 1e-5 && Math.abs(p.position.lon - dest.position.lon) < 1e-5;
  const slots = (["home", "work"] as const).filter((s) => !same(saved[s]));
  if (!slots.length) return null;
  return (
    <View style={[styles.pad, { flexDirection: "row", gap: space[4] }]}>
      {slots.map((s) => <Tap key={s} onPress={() => saved.setPlace(s, dest)} accessibilityRole="button" accessibilityLabel={`Guardar como ${s === "home" ? "casa" : "trabajo"}`}><Text style={[type.caption, { color: c.accent, fontSize: 14 }]}>Guardar como {s === "home" ? "casa" : "trabajo"}</Text></Tap>)}
    </View>
  );
}

const clock = (d: Date) => d.toLocaleTimeString("es-CO", { hour: "numeric", minute: "2-digit" });

function WhenRow({ when, onChange }: { when: When; onChange(w: When): void }) {
  const c = useColors();
  const [time, setTime] = useState(() => { const d = new Date(Date.now() + 3600_000); d.setMinutes(0, 0, 0); return d; });
  const apply = (mode: "depart" | "arrive", t: Date) => { const at = t.getTime() < Date.now() - 60_000 ? t.getTime() + 86_400_000 : t.getTime(); onChange({ mode, at }); };
  return (
    <View style={styles.pad}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -space[5] }} contentContainerStyle={[styles.chips, { paddingHorizontal: space[5] }]}>
        <Chip label="Salir ahora" selected={when.mode === "now"} onPress={() => onChange({ mode: "now" })} />
        <Chip label="Salir a las…" selected={when.mode === "depart"} onPress={() => apply("depart", time)} />
        <Chip label="Llegar a las…" selected={when.mode === "arrive"} onPress={() => apply("arrive", time)} />
      </ScrollView>
      {when.mode !== "now" ? (
        <View style={styles.pickerRow}>
          <Text style={[type.body, { color: c.muted }]}>{when.mode === "depart" ? "Hora de salida" : "Hora de llegada"}</Text>
          {Platform.OS === "android" ? (
            // en Android el reloj es una ventana: se abre solo al tocar (montado en la pantalla se reabría solo y no dejaba salir)
            <Tap onPress={() => DateTimePickerAndroid.open({ value: time, mode: "time", onChange: (e, d) => { if (e.type === "set" && d) { setTime(d); apply(when.mode as "depart" | "arrive", d); } } })}
              accessibilityRole="button" accessibilityLabel={`Cambiar la hora: ${clock(time)}`} style={[styles.timeBtn, { backgroundColor: c.cardAlt }]}>
              <Text style={[type.headline, { color: c.text }]}>{clock(time)}</Text>
            </Tap>
          ) : (
            <DateTimePicker value={time} mode="time" display="compact" locale="es-CO" onChange={(_, d) => { if (d) { setTime(d); apply(when.mode as "depart" | "arrive", d); } }} />
          )}
        </View>
      ) : null}
    </View>
  );
}

function Results() {
  const c = useColors();
  const p = usePlanner();
  const now = useNow() / 1000;
  const list = sorted(p.results, p.sortBy);
  const noService = p.when.mode === "now" && nowMode() === "none";
  // si apagaste medios de transporte («Viajar en»), sin resultados se dice cuáles: suele ser la razón
  const only = p.modes === "todos" ? null : p.modes === "transmilenio" ? "TransMilenio" : "SITP";
  // «Salir ahora» con resultados de hace rato: los tiempos y los buses en vivo ya no valen. Se recalcula al volver a la pestaña y cada minuto.
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused || p.when.mode !== "now") return;
    const again = () => { const st = usePlanner.getState(); if (st.dest && !st.busy && st.results && Date.now() - st.plannedAt > 60_000) void st.plan(true); };
    again();
    const t = setInterval(again, 30_000);
    return () => clearInterval(t);
  }, [focused, p.when.mode]);

  // avisos de la parada a la que vas (p. ej. una estación que funciona en un solo sentido): explican un camino raro
  const notices = useMemo(() => destinationNotices(transit, p.dest, p.results), [p.dest, p.results]);
  if (p.here && p.dest) return (
    <View style={styles.pad}>
      <Card style={{ flexDirection: "row", alignItems: "center", gap: space[3] }}>
        <SymbolView name="checkmark.circle.fill" tintColor={c.accent} size={28} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: c.text }]}>Ya estás aquí</Text>
          <Text style={[type.body, { color: c.muted }]}>{p.dest.name.split(" · ")[0]} queda a pocos pasos de donde sales. Elige otro destino o cambia el punto de partida.</Text>
        </View>
      </Card>
    </View>
  );
  if (p.busy && !p.results) return (
    // la forma de las tarjetas que vienen, latiendo, en vez de solo una frase
    <View style={[styles.pad, { gap: space[3] }]} accessible accessibilityLabel="Buscando cómo llegar">
      {[0, 1].map((i) => <Card key={i} style={{ gap: space[3] }}><Skeleton width="40%" height={28} /><Skeleton height={30} round={9} /><Skeleton width="70%" height={14} /></Card>)}
    </View>
  );
  if (!p.results) return null;
  if (!list.length && p.lost) return (
    <View style={styles.pad}>
      <Card>
        <Text style={[type.headline, { color: c.text }]}>No pudimos ubicarte</Text>
        <Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>Toca «Desde» y escribe de dónde sales, o enciende la ubicación del teléfono y permítele a la app usarla.</Text>
        <Tap onPress={() => void p.plan()} accessibilityRole="button" style={{ marginTop: space[3] }}><Text style={[type.headline, { color: c.accent }]}>Intentar de nuevo</Text></Tap>
      </Card>
    </View>
  );
  if (!list.length) return (
    <View style={styles.pad}>
      <Card>
        <Text style={[type.headline, { color: c.text }]}>{noService ? "Ahora no hay buses en servicio" : "No encontramos una forma de llegar"}</Text>
        <Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>{noService
          ? "TransMilenio no está reportando buses en este momento. Elige «Salir a las…» o «Llegar a las…» y una hora (por ejemplo, mañana 5:00 a. m.) para ver las rutas que funcionan a esa hora."
          : only ? `Solo estás buscando en ${only}. Toca «Todos» arriba para ver más opciones.`
          : "Prueba moviendo el origen o el destino unos metros, o cambiando la hora."}</Text>
      </Card>
    </View>
  );
  return (
    <>
      {/* sin botones para ordenar (pedido del dueño, 2026-12-21): siempre va primero la mejor opción */}
      <View style={[styles.pad, { gap: space[3], marginTop: space[3] }]}>
        {nowMode() === "schedule" && p.when.mode === "now" ? <Text style={[type.caption, { color: c.muted }]}>Sin buses en vivo: tiempos según horarios.</Text> : null}
        {notices.map(({ alert, index }) => { const v = alertView(transit, alert); return (
          <Tap key={index} still onPress={() => router.push("/avisos")} accessibilityRole="button" accessibilityLabel={`Aviso: ${v.title}. ${v.body}`}>
            <Card style={{ gap: space[1] }}>
              <Text style={[type.caption, { color: alert.effect === "noService" ? "#dc2626" : "#d97706" }]}>{v.tag}</Text>
              <Text style={[type.headline, { color: c.text }]} numberOfLines={2}>{v.title}</Text>
              <Text style={[type.body, { color: c.muted }]} numberOfLines={5}>{v.body}</Text>
            </Card>
          </Tap>
        ); })}
        {/* las opciones entran una tras otra y, al abrir una, las de abajo bajan con un resorte en vez de saltar */}
        {list.map((it, i) => <Animated.View key={i} entering={enterRow(i)} layout={smoothLayout}><TripCard it={it} open={i === p.sel} onPress={() => p.select(i)} now={now} /></Animated.View>)}
        <Text style={[type.caption, { color: c.muted }]}>Tiempos estimados con los buses en vivo o el horario; pueden cambiar. Caminatas en línea recta con un margen por las calles.</Text>
      </View>
    </>
  );
}


/** Un paso del viaje, igual que en el viaje que sigues (`app/trip.tsx`): a la izquierda el icono o la ruta y la línea que lleva al paso
 *  siguiente, del color del bus; a la derecha qué hacer. */
function Step({ icon, line, children }: { icon: ReactNode; line?: string; children: ReactNode }) {
  return (
    <View style={styles.step}>
      <View style={styles.lane}>
        <View style={styles.laneIcon}>{icon}</View>
        {line ? <View style={[styles.laneLine, { backgroundColor: line }]} /> : null}
      </View>
      <View style={{ flex: 1, paddingBottom: line ? space[4] : 0 }}>{children}</View>
    </View>
  );
}

/** El paso del trasbordo: en qué estación, de qué vagón a cuál, cuánto caminas y qué bus tomas. */
function TransferStep({ t }: { t: TransferPoint }) {
  const c = useColors();
  const same = t.boardStation === t.station, title = transferNext(t), detail = transferDetail(t, !same);
  return (
    <Step line={c.line} icon={<View style={[styles.swapDot, { backgroundColor: c.accent + "22" }]}><SymbolView name="arrow.triangle.swap" tintColor={c.accent} size={14} /></View>}>
      <View accessible accessibilityLabel={`Trasbordo. ${title}. ${detail}`}>
        <Text style={[type.eyebrow, { color: c.accent }]}>TRASBORDO</Text>
        <Text style={[type.headline, { color: c.text }]}>{title}</Text>
        {detail ? <Text style={[type.caption, { color: c.muted }]}>{detail}</Text> : null}
      </View>
    </Step>
  );
}

/** Dónde te bajas: paso propio al final de la línea de la ruta, con la estación en grande (dentro de los datos del bus se perdía). */
function AlightStep({ l }: { l: RideLeg }) {
  const c = useColors(), color = legColor(l.system, c.dark), { station, wagon } = stopParts(l.alight.name);
  const detail = [wagon, `${l.stops} ${l.stops === 1 ? "parada" : "paradas"}`, durText(l.rideSeconds)].filter(Boolean).join(" · ");
  return (
    <Step line={c.line} icon={<View style={[styles.alightDot, { borderColor: color, backgroundColor: c.card }]} />}>
      <View accessible accessibilityLabel={`Bájate en ${station}. ${detail}`}>
        <Text style={[type.eyebrow, { color: c.muted }]}>BÁJATE EN</Text>
        <Text style={[type.headline, { color: c.text, fontSize: 21, lineHeight: 26, fontWeight: "800" }]}>{station}</Text>
        <Text style={[type.caption, { color: c.muted }]}>{detail}</Text>
      </View>
    </Step>
  );
}

function TripCard({ it, open, onPress, now }: { it: Itinerary; open: boolean; onPress(): void; now: number }) {
  const c = useColors();
  const first = it.legs.find(isRide), firstAt = it.legs.findIndex(isRide);
  // dónde se cambia de bus: se dice en la tarjeta (sin abrirla) y como paso propio en el detalle
  const tps = useMemo(() => transfersOf(transit, it), [it]);
  const tpAt = new Map(tps.map((t) => [t.legIndex, t] as [number, TransferPoint]));
  const transferWalks = new Set(tps.map((t) => t.legIndex - 1));
  const chain = it.legs.map((l) => (isRide(l) ? `ruta ${l.shortName}` : `caminas ${mins(l.seconds)} min`)).join(", ");
  return (
    <Tap still accessible={!open} onPress={onPress} accessibilityRole="button" accessibilityState={{ expanded: open }}
      accessibilityLabel={`${durText(it.seconds)}, llegas ${hm(it.arriveAt)}, ${chain}, ${transfersText(it.transfers)}${tps.length ? `, trasbordo en ${tps.map((t) => t.station).join(" y en ")}` : ""}`}>
      <Card style={[{ gap: space[3], borderWidth: 1.5, borderColor: open ? c.accent : "transparent" }]}>
        {/* como en el viaje iniciado: rótulo pequeño, el dato grande (cuánto tardas), a qué hora llegas y la tira de tramos */}
        <View style={styles.tripTop}>
          <View style={{ flex: 1 }}>
            {it.tags.length ? <Text style={[type.eyebrow, { color: it.tags.includes("Más rápida") ? c.accent : c.muted }]}>{it.tags.join(" · ").toUpperCase()}</Text> : null}
            <Text style={[type.title, { color: c.text, fontSize: 28, lineHeight: 34, fontVariant: ["tabular-nums"] }]}>{durText(it.seconds)}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Text style={[type.eyebrow, { color: c.muted }]}>LLEGAS</Text>
            <Text style={[type.headline, { color: c.text, lineHeight: 34, fontVariant: ["tabular-nums"] }]}>{hm(it.arriveAt)}</Text>
          </View>
        </View>
        <TripBar it={it} transfers={transferWalks} />
        <Text style={[type.caption, { color: c.muted }]}>
          {open ? `Sales ${hm(it.departAt)} · ` : ""}{first ? `${transfersText(it.transfers)} · ${it.walkMeters < 10 ? "sin caminar" : `${meters(it.walkMeters)} a pie`}` : `Caminando · ${meters(it.walkMeters)}`}
        </Text>
        {first && !open ? <NextBus leg={first} now={now} /> : null}
        {/* abierta, el trasbordo ya sale como paso */}
        {tps.length && !open ? (
          <View style={styles.tpLine}>
            <SymbolView name="arrow.triangle.swap" tintColor={c.accent} size={14} />
            <Text style={[type.caption, { color: c.text, flex: 1, fontWeight: "600" }]} numberOfLines={2}>Trasbordo en {tps.map((t) => (t.boardStation !== t.station ? `${t.station} (sigue en ${t.boardStation})` : t.station)).join(" y en ")}</Text>
          </View>
        ) : null}
        {open ? <TicketCut /> : null}
        {open ? (
          <View>
            <Text style={[type.eyebrow, { color: c.muted, marginBottom: space[3] }]} accessibilityRole="header">PASO A PASO</Text>
            {it.legs.map((l, i) => isWalk(l) ? (
              // la caminata entre dos buses es el trasbordo: se dice dónde y entre qué vagones
              tpAt.get(i + 1) ? <TransferStep key={i} t={tpAt.get(i + 1)!} /> :
              <Step key={i} line={c.line} icon={<SymbolView name="figure.walk" tintColor={c.muted} size={20} />}>
                <Text style={[type.headline, { color: c.text }]}>Camina {durText(l.seconds)}</Text>
                <Text style={[type.caption, { color: c.muted }]}>{meters(l.meters)} hasta {l.toName}</Text>
              </Step>
            ) : (
              <View key={i}>
                {tpAt.get(i) && i > 0 && !isWalk(it.legs[i - 1]!) ? <TransferStep t={tpAt.get(i)!} /> : null}
                <Tap still onPress={() => router.push({ pathname: "/stop/[id]", params: { id: l.board.id, route: l.routeId } })} accessibilityRole="button" accessibilityLabel={`${l.shortName}${l.headsign ? ` hacia ${l.headsign}` : ""}. Sube en ${l.board.name}, baja en ${l.alight.name}. Ver el bus en vivo y sus paradas`}>
                  <Step line={legColor(l.system, c.dark)} icon={transit.routeById(l.routeId) ? <RouteBadge route={transit.routeById(l.routeId)!} /> : <SymbolView name="bus.fill" tintColor={c.muted} size={20} />}>
                    <Text style={[type.headline, { color: c.text }]}>{l.headsign ? `Hacia ${tidyName(l.headsign)}` : `${SYSTEM_LABEL[l.system]} ${l.shortName}`}</Text>
                    <Text style={[type.caption, { color: c.muted }]}>Sube en {l.board.name}</Text>
                    {i === firstAt ? <NextBus leg={l} now={now} compact /> : <Text style={[type.caption, { color: c.muted }]}>Pasa cada ~{mins(l.headwaySeconds)} min · espera aprox. {durText(l.waitSeconds)}</Text>}
                    {l.lowFrequency ? <Text style={[type.caption, { color: "#d97706" }]}>Pasa con poca frecuencia (cada ~{mins(l.headwaySeconds)} min).</Text> : null}
                    <Text style={[type.caption, { color: c.accent, marginTop: 2 }]}>Ver el bus en vivo y sus paradas ›</Text>
                  </Step>
                </Tap>
                <AlightStep l={l} />
              </View>
            ))}
            <Step icon={<SymbolView name="mappin.circle.fill" tintColor={c.accent} size={22} />}><Text style={[type.headline, { color: c.text, minHeight: 30, lineHeight: 30 }]}>Llegas a las {hm(it.arriveAt)}</Text></Step>
            {first ? <View style={{ marginTop: space[4] }}><PrimaryButton label="Seguir este viaje" symbol="bell.fill" a11y="Seguir este viaje: te avisamos cuándo subir, cuándo bajar y qué sigue" onPress={() => { void allowAlerts(); useTrip.getState().start(it, usePlanner.getState().dest); router.push("/trip"); }} /></View> : null}
          </View>
        ) : null}
      </Card>
    </Tap>
  );
}

/** El corte del tiquete: una muesca a cada lado y la línea punteada. */
function TicketCut() {
  const c = useColors(), hole = { backgroundColor: c.bg, borderColor: c.accent };
  return (
    <View style={styles.cut} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <View style={styles.notch}><View style={[styles.hole, hole, { right: 0 }]} /></View>
      <View style={styles.dashes}>{Array.from({ length: 24 }, (_, i) => <View key={i} style={{ width: 6, height: 1.5, borderRadius: 1, backgroundColor: c.line }} />)}</View>
      <View style={styles.notch}><View style={[styles.hole, hole, { left: 0 }]} /></View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  title: { paddingHorizontal: space[5], marginBottom: space[2] },
  pad: { paddingHorizontal: space[5], marginTop: space[3] },
  fields: { padding: 0, paddingVertical: space[2] },
  field: { flexDirection: "row", alignItems: "center", gap: space[3], paddingHorizontal: space[4], paddingVertical: space[2] },
  fdot: { width: 12, height: 12, borderRadius: 6 },
  sep: { height: StyleSheet.hairlineWidth, marginLeft: space[10] },
  clearX: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  swap: { position: "absolute", right: space[3], top: "50%", marginTop: -20, width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space[2] },
  sugg: { flexDirection: "row", alignItems: "center", gap: space[3], paddingVertical: space[3] },
  sico: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space[2] },
  timeBtn: { paddingHorizontal: space[3], paddingVertical: space[2], borderRadius: radius.md },
  pickerRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space[3] },
  tripTop: { flexDirection: "row", gap: space[3] },
  // el corte sale hasta el borde de la tarjeta (margen interior + borde de 1,5) y cada muesca tapa el borde
  cut: { height: 22, marginHorizontal: -(space[4] + 1.5), flexDirection: "row", alignItems: "center" },
  notch: { width: 11, height: 22, overflow: "hidden" },
  hole: { position: "absolute", width: 22, height: 22, borderRadius: 11, borderWidth: 1.5 },
  dashes: { flex: 1, flexDirection: "row", justifyContent: "space-between", overflow: "hidden", marginHorizontal: space[2] },
  step: { flexDirection: "row", alignItems: "stretch", gap: space[3] },
  lane: { width: 56, alignItems: "center" },
  laneIcon: { minHeight: 30, alignItems: "center", justifyContent: "center" },
  laneLine: { flex: 1, width: 3, borderRadius: 2, marginVertical: 4, minHeight: 12 },
  alightDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 5 },
  swapDot: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  tpLine: { flexDirection: "row", alignItems: "center", gap: space[2] },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, borderTopLeftRadius: 28, borderTopRightRadius: 28, borderCurve: "continuous", ...lift(-2, 16, 0.18) },
  grab: { alignItems: "center", paddingTop: space[2], paddingBottom: space[1] },
  grabTap: { paddingHorizontal: space[8], paddingVertical: space[2] },
  handle: { width: 40, height: 5, borderRadius: 3 },
  feed: { position: "absolute", left: space[4], right: space[4], alignItems: "flex-start" },
  // la punta del pin queda justo en el centro del mapa
  pinWrap: { position: "absolute", left: "50%", top: "50%", width: 40, height: 52, marginLeft: -20, marginTop: -52, alignItems: "center" },
  pin: { alignItems: "center", zIndex: 1 },
  pinHead: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", ...lift(3, 8, 0.3) },
  pinHole: { width: 12, height: 12, borderRadius: 6, backgroundColor: "#ffffff" },
  pinStem: { width: 3, height: 18, marginTop: -1, borderBottomLeftRadius: 2, borderBottomRightRadius: 2 },
  pinFoot: { position: "absolute", bottom: -3, width: 10, height: 6, borderRadius: 5, backgroundColor: "rgba(0,0,0,0.35)" },
  pickX: { position: "absolute", left: space[4] },
  pickBox: { position: "absolute", left: space[4], right: space[4], gap: space[3] },
  mapBtn: { position: "absolute", right: space[4] },
});

/** ¿Es el mismo lugar por el nombre? (OpenStreetMap suele traer el mismo centro comercial que Catastro: se muestra una vez). */
function sameName(a: string, b: string): boolean {
  const x = normalizePlace(a), y = normalizePlace(b.split(" · ")[0]!);
  return x === y || x.endsWith(y) || y.endsWith(x);
}
