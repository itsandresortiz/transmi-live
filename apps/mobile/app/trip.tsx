import { useEffect, useMemo, useRef, useState } from "react";
import { Alert, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SymbolView } from "@/ui/Symbol";
import { type TransferPoint, boardingNow, compassTarget, hav, guideNow, guideSteps, legProgress, transferDetail, transferTitle, transfersOf, tripGeometry } from "@transmi/application";
import * as Location from "expo-location";
import * as Haptics from "expo-haptics";
import Animated, { FadeInDown, ZoomIn } from "react-native-reanimated";
import { useRide } from "@/ride";
import { TransitMap, type TransitMapHandle } from "@/map/TransitMap";
import { transit } from "@/composition-root";
import { useNow, useTransitVersion } from "@/hooks";
import { hm } from "@/planner/format";
import { rideVehicle } from "@/virtualRide";
import { autoBoard, boardFromTrip, notOnThisBus, placeText, useOtherBuses, useTrip } from "@/trip";
import { useMapFocus } from "@/map/focus";
import { usePlanner } from "@/planner/store";
import { Card, PrimaryButton, RoundButton, SecondaryButton, Tap } from "@/ui/kit";
import { CloseToolbar } from "@/ui/CloseToolbar";
import { TripAlerts } from "@/ui/RouteAlerts";
import { RouteBadge } from "@/ui/RouteBadge";
import { SYSTEM_COLOR, radius, space, type, useColors } from "@/ui/theme";
import { Eta } from "@/ui/Eta";
import { TripRide } from "@/ui/TripRide";
import { NextBus } from "@/ui/NextBus";
import { OtherBusesCard } from "@/ui/OtherBuses";
import { WagonCompass } from "@/ui/WagonCompass";

/** El viaje que estás siguiendo, paso a paso: qué hacer ahora, qué sigue y a qué hora llegas. Los avisos salen aunque cierres esta ventana. */
export default function Trip() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  useTransitVersion();
  const now = useNow() / 1000;
  const it = useTrip((s) => s.it), dest = useTrip((s) => s.dest), guide = useTrip((s) => s.guide), shift = useTrip((s) => s.shift), busId = useTrip((s) => s.busId), place = useTrip((s) => s.place), arrived = useTrip((s) => s.arrived);

  const rideBus = useRide((s) => s.busId), rideAlight = useRide((s) => s.alightId);
  const missed = useOtherBuses((s) => s.missed);      // tu bus pasó y sigues en la parada
  const map = useRef<TransitMapHandle>(null);
  const scroll = useRef<{ scrollTo(o: { y: number; animated?: boolean }): void } | null>(null);
  const [open, setOpen] = useState<Set<number>>(() => new Set());      // tramos en bus con la lista de paradas desplegada
  const [showDone, setShowDone] = useState(false);                     // los pasos hechos van recogidos en una fila
  const { height } = useWindowDimensions();
  // el dibujo del viaje solo cambia si cambia el viaje (o cuando terminan de cargar las rutas, para seguir las calles)
  const version = transit.network.shapes.size;
  const geo = useMemo(() => (it ? tripGeometry(transit, it, placeText) : null), [it, version]);   // eslint-disable-line react-hooks/exhaustive-deps
  const routeIds = useMemo(() => (it ? it.legs.flatMap((l) => (l.kind === "ride" ? [l.routeId] : [])) : []), [it]);
  const fitAll = () => { if (geo) map.current?.fit(geo.legs.flatMap((l) => l.line), 46, 0); };
  useEffect(() => { const id = setTimeout(fitAll, 500); return () => clearTimeout(id); }, [geo]);   // eslint-disable-line react-hooks/exhaustive-deps

  // al abrir la pantalla con la guía ya «en el bus»: de una vez el tablero de a bordo, sin preguntar (el vigilante del viaje hace lo mismo)
  const legNow = it?.legs[guide.leg], ridingNow = legNow?.kind === "ride" && !!rideBus && rideAlight === legNow.alight.id;
  useEffect(() => {
    if (legNow?.kind !== "ride" || guide.phase !== "ride" || ridingNow) return;
    let gone = false;
    // con tu última ubicación: si sigues junto a la parada de subida, no se da por subido
    void (async () => {
      let pos: { lat: number; lon: number } | null = null;
      try { if ((await Location.getForegroundPermissionsAsync()).granted) { const p = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }); if (p) pos = { lat: p.coords.latitude, lon: p.coords.longitude }; } } catch { /* sin ubicación: por la hora */ }
      if (!gone) autoBoard(pos);
    })();
    return () => { gone = true; };
  }, [guide.leg, guide.phase, ridingNow]);   // eslint-disable-line react-hooks/exhaustive-deps
  // tu ubicación (la última conocida, cada 15 s) para ir marcando en la lista las paradas por las que ya pasaste
  const [here, setHere] = useState<{ lat: number; lon: number } | null>(null);
  useEffect(() => {
    if (guide.phase !== "ride" && guide.phase !== "wait") return;      // esperando: para notar si te fuiste lejos de la parada
    let gone = false;
    const read = async () => { try { if (!(await Location.getForegroundPermissionsAsync()).granted) return; const p = await Location.getLastKnownPositionAsync({ maxAge: 60_000 }); if (!gone && p) setHere({ lat: p.coords.latitude, lon: p.coords.longitude }); } catch { /* sin ubicación: por la hora */ } };
    void read();
    const id = setInterval(read, 15_000);
    return () => { gone = true; clearInterval(id); };
  }, [guide.phase]);
  // terminaste el viaje hace poco: «Llegaste» (no la pantalla vacía de «No estás siguiendo ningún viaje»)
  if (!it && arrived && Date.now() - arrived.at < 2 * 3600_000) {
    const done = () => { useTrip.getState().clearArrived(); router.back(); };
    return (
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <CloseToolbar />
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.screen, styles.arrived]}>
          <Animated.View entering={ZoomIn.springify().damping(14)} style={styles.arrivedMark} accessible={false}>
            <SymbolView name="checkmark" tintColor="#fff" size={44} />
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(120).duration(320)} style={{ alignItems: "center" }} accessible accessibilityLabel={`Llegaste a ${arrived.dest}, a las ${hm(arrived.at / 1000)}${arrived.minutes ? `, en ${arrived.minutes} minutos` : ""}`}>
            <Text style={[type.hero, { color: c.text, textAlign: "center" }]}>Llegaste</Text>
            <Text style={[type.title, { color: c.text, textAlign: "center", marginTop: space[2] }]} numberOfLines={3}>{arrived.dest}</Text>
            <Text style={[type.body, { color: c.muted, textAlign: "center", marginTop: space[1] }]}>
              {hm(arrived.at / 1000)}{arrived.minutes ? ` · viaje de ${arrived.minutes} min` : ""}
            </Text>
          </Animated.View>
          <Animated.View entering={FadeInDown.delay(240).duration(320)} style={{ alignSelf: "stretch", gap: space[2], marginTop: space[4] }}>
            <PrimaryButton label="Listo" onPress={done} />
            <SecondaryButton label="Planear otro viaje" symbol="arrow.triangle.turn.up.right.diamond" onPress={() => { useTrip.getState().clearArrived(); router.back(); router.navigate("/viaje"); }} />
          </Animated.View>
        </ScrollView>
      </View>
    );
  }
  if (!it) return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.screen}>
        <Card>
          <Text style={[type.headline, { color: c.text }]}>No estás siguiendo ningún viaje</Text>
          <Text style={[type.body, { color: c.muted, marginTop: space[1] }]}>En «Cómo llegar», elige una opción y toca «Seguir este viaje» para que te avisemos en cada paso.</Text>
        </Card>
        <PrimaryButton label="Ir a Cómo llegar" onPress={() => { router.back(); router.navigate("/viaje"); }} />
      </ScrollView>
    </View>
  );

  // los trasbordos, dichos igual que en «Cómo llegar»: «Trasbordo en NQS - Calle 75» y «Del vagón 2 al vagón 1 · camina 1 min · toma el B12»
  const tpAt = new Map(transfersOf(transit, it).map((t) => [t.legIndex, t] as [number, TransferPoint]));
  const steps = guideSteps(it, placeText).map((s) => {
    const t = s.transfer ? tpAt.get(s.kind === "walk" ? s.leg + 1 : s.leg) : undefined;
    return t && s.kind === "walk" ? { ...s, title: transferTitle(t), detail: transferDetail(t) } : s;
  });
  const nowDo = guideNow(it, guide, placeText);
  const compass = compassTarget(it, guide);
  const mapH = Math.round(Math.min(300, height * 0.3));
  const leg = it.legs[guide.leg];
  // hora que más importa en este momento: cuándo llega el bus (esperando) o cuándo te bajas (a bordo)
  const key = leg?.kind === "ride" ? (guide.phase === "wait" ? leg.departAt : leg.arriveAt) + shift : null;
  // ¿llegó el bus de este tramo? Entonces se ofrece pasar a «Voy en este bus», con la parada de bajada del viaje ya marcada
  const riding = leg?.kind === "ride" && !!rideBus && rideAlight === leg.alight.id;
  const askBoard = leg?.kind === "ride" && !riding && boardingNow(transit, leg, guide.phase, busId, now, shift);
  // hasta qué parada va el tramo actual: con el bus en el que vas (o el del tramo), si no con tu ubicación, si no con la hora
  const busPos = (riding && rideBus ? rideVehicle(rideBus)?.position : undefined) ?? (busId ? transit.fleet.get(busId)?.position : undefined) ?? null;
  const progress = leg?.kind === "ride" ? legProgress(leg, guide.phase, busPos ?? here, now, shift) : { passed: -1, byPosition: false };
  const board = async () => {
    let here: { lat: number; lon: number } | null = null;
    try {
      const p = (await Location.getForegroundPermissionsAsync()).granted ? await Location.getLastKnownPositionAsync({ maxAge: 120_000 }) : null;
      if (p) here = { lat: p.coords.latitude, lon: p.coords.longitude };
    } catch { /* sin ubicación: se usa el bus que venía a tu parada o tu GPS sobre el recorrido */ }
    const id = boardFromTrip(here);
    if (!id) return;
    // todo sigue en esta pantalla: arriba aparece «Vas en el bus» (no se abre otra ventana)
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    scroll.current?.scrollTo({ y: 0, animated: true });
  };
  const end = () => Alert.alert("¿Terminar el viaje?", "Dejaremos de avisarte los pasos de este viaje.", [
    { text: "Seguir", style: "cancel" },
    { text: "Terminar", style: "destructive", onPress: () => { useTrip.getState().stop(); router.back(); } },
  ]);

  // ¿cómo vas contra lo previsto? Arriba, junto a la hora de llegada, para no tener que leer una frase
  const late = Math.round(shift / 60);
  const status = Math.abs(late) < 1 ? { text: "A tiempo", color: "#16a34a" } : late > 0 ? { text: `${late} min tarde`, color: "#d97706" } : { text: `${-late} min antes`, color: "#16a34a" };
  const doneCount = Math.min(guide.leg, steps.length);
  const live = !!busId;
  const route = leg?.kind === "ride" ? transit.routeById(leg.routeId) : undefined;
  const toggleStops = (i: number) => setOpen((o) => { const n = new Set(o); if (n.has(i)) n.delete(i); else n.add(i); return n; });

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <CloseToolbar />
      {/* todo el viaje en el mapa: caminatas punteadas, cada bus con su recorrido, dónde te subes y te bajas, tu ubicación y los buses de esas rutas en vivo */}
      <View style={{ height: mapH, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg, overflow: "hidden" }}>
        <TransitMap ref={map} compact trip={geo} onlyRoutes={routeIds} highlightIds={busId ? [busId] : []} showSignals={false} attributionPosition={{ bottom: 6, left: 8 }}
          onBus={(bid) => router.push({ pathname: "/bus/[id]", params: { id: bid } })} onStop={(sid) => router.push({ pathname: "/stop/[id]", params: { id: sid } })} />
        <View style={styles.mapBtn}><RoundButton symbol="viewfinder" label="Encuadrar todo el viaje en el mapa" onPress={fitAll} size={40} light /></View>
      </View>
      <ScrollView ref={scroll as never} contentContainerStyle={[styles.screen, { paddingBottom: insets.bottom + space[10] * 2 }]} showsVerticalScrollIndicator={false}>
        {/* cabecera: a dónde vas (izquierda) y a qué hora llegas, con cómo vas contra lo previsto (derecha) */}
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={[type.eyebrow, { color: c.muted }]}>VAS HACIA</Text>
            <Text style={[type.largeTitle, { color: c.text, fontSize: 22, lineHeight: 27 }]} numberOfLines={2} accessibilityRole="header">{dest || "tu destino"}</Text>
          </View>
          <View style={{ alignItems: "flex-end" }} accessible accessibilityLabel={`Llegas a las ${hm(it.arriveAt + shift)}. ${status.text}`}>
            <Text style={[type.eyebrow, { color: c.muted }]}>LLEGAS</Text>
            <Text style={[type.title, { color: c.text, fontVariant: ["tabular-nums"] }]}>{hm(it.arriveAt + shift)}</Text>
            <View style={[styles.pill, { backgroundColor: status.color + "22" }]}><Text style={[type.caption, { color: status.color, fontWeight: "700" }]}>{status.text}</Text></View>
          </View>
        </View>

        {/* el viaje de un vistazo: caminatas y buses en orden; lo hecho, tenue y con visto; lo de ahora, marcado */}
        <View style={styles.strip} accessible accessibilityLabel={`Paso ${Math.min(guide.leg + 1, steps.length)} de ${steps.length}`}>
          {it.legs.map((l, i) => {
            const done = i < guide.leg, current = i === guide.leg, r = l.kind === "ride" ? transit.routeById(l.routeId) : undefined;
            const mins = Math.max(1, Math.round(((steps[i]?.end ?? 0) - (steps[i]?.start ?? 0)) / 60));
            return (
              <View key={i} style={styles.stripItem}>
                {i > 0 ? <SymbolView name="chevron.right" tintColor={c.muted} size={10} /> : null}
                <View style={[styles.stripLeg, { opacity: done ? 0.4 : 1, backgroundColor: current ? c.cardAlt : "transparent" }]}>
                  {done ? <SymbolView name="checkmark" tintColor="#16a34a" size={12} /> : null}
                  {l.kind === "ride" ? (r ? <RouteBadge route={r} /> : <Text style={[type.caption, { color: c.text, fontWeight: "700" }]}>{l.shortName}</Text>)
                    : <><SymbolView name={steps[i]?.transfer ? "arrow.triangle.swap" : "figure.walk"} tintColor={current ? c.accent : c.muted} size={15} /><Text style={[type.caption, { color: current ? c.accent : c.muted }]}>{mins}</Text></>}
                </View>
              </View>
            );
          })}
        </View>

        {/* un cierre o novedad en lo que falta del viaje: aparece aunque se publique cuando ya vas en camino */}
        <TripAlerts it={it} leg={guide.leg} />

        {/* AHORA: lo único que hay que hacer en este momento, con la cuenta regresiva en grande. Si ya vas en el bus, el tablero de a bordo */}
        {riding && leg?.kind === "ride" ? (
          <View style={{ gap: space[2] }}>
            <TripRide busId={rideBus!} alightId={leg.alight.id} now={now} step={`PASO ${guide.leg + 1} DE ${steps.length}`} />
            {/* por si la app se equivocó al darte por subido */}
            <Tap onPress={notOnThisBus} accessibilityRole="button" accessibilityLabel={`No voy en el ${leg.shortName}: dejar de seguir este bus`} style={[styles.link, { alignSelf: "center" }]}>
              <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>No voy en este bus</Text>
            </Tap>
          </View>
        ) : (
          <Card style={{ gap: space[2] }}>
            <View style={styles.eyeRow}>
              <Text style={[type.eyebrow, { color: c.accent, flex: 1 }]}>AHORA · PASO {Math.min(guide.leg + 1, steps.length)} DE {steps.length}</Text>
              {key && key > now ? <View style={[styles.pill, { backgroundColor: (live ? "#16a34a" : c.muted) + "22" }]}><Text style={[type.caption, { color: live ? "#16a34a" : c.muted, fontWeight: "700" }]}>{live ? "En vivo" : "Aproximado"}</Text></View> : null}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
              {route && guide.phase === "wait" ? <RouteBadge route={route} /> : null}
              <Text style={[type.title, { color: c.text, flex: 1 }]}>{nowDo.title}</Text>
            </View>
            {key && key > now ? (
              <View>
                <Text style={[type.caption, { color: c.muted }]}>{guide.phase !== "wait" ? "Te bajas en" : missed === guide.leg ? `El siguiente ${leg?.kind === "ride" ? leg.shortName : "bus"} llega en` : "Tu bus llega en"}</Text>
                <Eta at={key} style={[type.number, { color: c.text }]} />
              </View>
            ) : null}
            <Text style={[type.body, { color: c.muted }]}>{nowDo.body}</Text>
            {/* en un trasbordo: flecha hacia el vagón o paradero del siguiente bus, con la brújula del teléfono */}
            {compass ? <WagonCompass target={compass} label={`Hacia ${placeText(compass)}`} /> : null}
            {busId && !askBoard ? <Tap onPress={() => { useMapFocus.getState().set({ followBusId: busId }); router.back(); router.navigate("/mapa"); }} accessibilityRole="button" accessibilityLabel="Ver este bus en el mapa" style={styles.link}>
              <SymbolView name="location.fill" tintColor={c.accent} size={13} /><Text style={[type.caption, { color: c.accent, fontSize: 14, fontWeight: "600" }]}>Ver el bus en el mapa</Text>
            </Tap> : null}
            {/* llegó el bus de este tramo: se pasa a «Voy en este bus» sin salir de aquí, con la parada de bajada del viaje ya marcada */}
            {leg?.kind === "ride" && askBoard ? (
              <View style={[styles.ask, { borderTopColor: c.line }]}>
                <Text style={[type.headline, { color: c.text }]}>{guide.phase === "ride" ? `¿Ya vas en el ${leg.shortName}?` : `Llegó tu bus: ¿ya vas en el ${leg.shortName}?`}</Text>
                <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>Te seguimos dentro del bus y te avisamos para bajarte en {placeText(leg.alight)}.</Text>
                <PrimaryButton label="Voy en este bus" symbol="bus.fill" onPress={() => void board()} a11y={`Ya voy en el ${leg.shortName}: seguir el bus y avisarme para bajarme en ${placeText(leg.alight)}`} />
              </View>
            ) : null}
            {/* esperando un bus pero lejos de su parada (te pasaste del trasbordo, tomaste otro camino): ofrecer otra opción desde donde estás */}
            {leg?.kind === "ride" && guide.phase === "wait" && here && hav(here, leg.board.position) > 500 && place ? (
              <View style={[styles.ask, { borderTopColor: c.line }]}>
                <Text style={[type.headline, { color: c.text }]}>Estás lejos de {placeText(leg.board)}</Text>
                <Text style={[type.caption, { color: c.muted, fontSize: 14 }]}>Si te pasaste o cambiaste de camino, busca otra forma de llegar desde donde estás.</Text>
                <PrimaryButton label="Buscar otra opción" symbol="arrow.triangle.2.circlepath" onPress={() => { usePlanner.getState().setOrigin(null); usePlanner.getState().setDest(place); router.back(); router.navigate("/viaje"); }} a11y="Buscar otra forma de llegar desde donde estás" />
              </View>
            ) : null}
            {/* ya pasó la hora del bus y no te subiste (o no lo notamos): cuándo vienen los siguientes de esa ruta a tu parada */}
            {leg?.kind === "ride" && guide.phase === "wait" && (!key || key <= now) ? (
              <View style={[styles.ask, { borderTopColor: c.line }]}>
                <Text style={[type.headline, { color: c.text }]}>¿Se te pasó? Vienen más {leg.shortName}</Text>
                <NextBus leg={leg} now={now} shift={shift} compact prefix={`El próximo ${leg.shortName}`} />
              </View>
            ) : null}
          </Card>
        )}

        {/* otros buses que vienen a esta estación y te dejan donde mismo */}
        <OtherBusesCard now={now} />

        {/* QUÉ SIGUE: una línea de tiempo con cada paso; los pasos hechos se recogen en una sola fila */}
        <Text style={[type.eyebrow, { color: c.muted, marginTop: space[2] }]}>TODO EL VIAJE</Text>
        <Card style={{ paddingBottom: space[2] }}>
          {doneCount > 0 ? (
            <Tap haptic={false} onPress={() => setShowDone((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: showDone }} style={[styles.doneRow, { borderBottomColor: c.line }]}
              accessibilityLabel={showDone ? "Ocultar los pasos hechos" : `Ver ${doneCount === 1 ? "el paso hecho" : `los ${doneCount} pasos hechos`}`}>
              <SymbolView name="checkmark.circle.fill" tintColor="#16a34a" size={18} />
              <Text style={[type.body, { color: c.muted, flex: 1 }]}>{doneCount === 1 ? "1 paso hecho" : `${doneCount} pasos hechos`}</Text>
              <SymbolView name={showDone ? "chevron.up" : "chevron.down"} tintColor={c.muted} size={11} />
            </Tap>
          ) : null}
          {steps.map((s) => {
            const done = s.leg < guide.leg, current = s.leg === guide.leg;
            if (done && !showDone) return null;
            const l = it.legs[s.leg]!, r = l.kind === "ride" ? transit.routeById(l.routeId) : undefined;
            const rail = r ? SYSTEM_COLOR[r.system] : c.line;
            const all = l.kind === "ride" ? [l.board, ...(l.between ?? []), l.alight] : [], shown = open.has(s.leg);
            const time = done ? `${hm(s.start)} – ${hm(s.end)}` : `${hm(s.start + shift)} – ${hm(s.end + shift)}`;
            const body = (
              <View style={{ flex: 1, paddingBottom: space[4] }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: space[2] }}>
                  <View style={{ flex: 1 }}>
                    {/* el trasbordo se nombra aparte: es donde más se pierde la gente */}
                    {s.transfer ? <Text style={[type.eyebrow, { color: c.accent }]}>TRASBORDO</Text> : null}
                    <Text style={[type.headline, { color: c.text }]}>{s.title}</Text>
                  </View>
                  {current ? <View style={[styles.pill, { backgroundColor: c.accent }]}><Text style={[type.caption, { color: c.onAccent, fontWeight: "700" }]}>Ahora</Text></View> : null}
                </View>
                <Text style={[type.caption, { color: c.muted }]}>{s.detail}</Text>
                <Text style={[type.caption, { color: c.muted, marginTop: 2, fontVariant: ["tabular-nums"] }]}>{time}</Text>
                {/* un bus de un paso que viene después: cuándo pasa el próximo que alcanzas (en vivo si viene uno) y los siguientes. El del paso
                    actual ya lo dice la tarjeta «Ahora» de arriba */}
                {l.kind === "ride" && !done && !current ? <NextBus leg={l} now={now} shift={shift} compact prefix={`El próximo ${l.shortName}`} /> : null}
                {l.kind === "ride" ? (
                  <Tap haptic={false} onPress={() => toggleStops(s.leg)} accessibilityRole="button" accessibilityState={{ expanded: shown }}
                    accessibilityLabel={shown ? "Ocultar las paradas de este bus" : `Ver las ${all.length} paradas de este bus`} style={styles.toggle}>
                    <Text style={[type.caption, { color: c.accent, fontSize: 14 }]}>{shown ? "Ocultar paradas" : `${all.length} paradas`}</Text>
                    <SymbolView name={shown ? "chevron.up" : "chevron.down"} tintColor={c.accent} size={11} />
                  </Tap>
                ) : null}
                {shown ? (
                  <View>
                    {all.map((st, k) => {
                      const edge = k === 0 || k === all.length - 1;
                      // en el tramo de ahora se van marcando las paradas por las que ya pasó el bus (tenues, con visto) y la próxima
                      const passedK = done || (current && k <= progress.passed), nextK = current && progress.passed >= 0 && k === progress.passed + 1;
                      return (
                        <View key={`${st.id}-${k}`} style={[styles.stopRow, { opacity: passedK && !done ? 0.45 : 1 }]}>
                          <View style={styles.rail}>
                            {k > 0 ? <View style={[styles.railLine, { top: 0, bottom: "50%", backgroundColor: rail }]} /> : null}
                            {k < all.length - 1 ? <View style={[styles.railLine, { top: "50%", bottom: 0, backgroundColor: rail }]} /> : null}
                            {passedK && !done ? <View style={[styles.dot, { borderColor: rail, backgroundColor: rail }]} />
                              : <View style={[edge || nextK ? styles.dotBig : styles.dot, { borderColor: rail, backgroundColor: edge ? rail : c.card }]} />}
                          </View>
                          <Text style={[edge || nextK ? type.headline : type.body, { color: edge || nextK ? c.text : c.muted, flex: 1, fontSize: edge || nextK ? 15 : 14 }]} numberOfLines={1}>{placeText(st)}</Text>
                          {nextK && k !== all.length - 1 ? <Text style={[type.caption, { color: c.accent, fontWeight: "700" }]}>Próxima</Text>
                            : edge ? <Text style={[type.caption, { color: c.muted }]}>{k === 0 ? (passedK && current ? "Subiste" : "Subes") : "Bajas"}</Text> : null}
                        </View>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
            const icon = (
              <View style={styles.lane}>
                <View style={styles.icon}>
                  {done ? <SymbolView name="checkmark.circle.fill" tintColor="#16a34a" size={20} />
                    : r ? <RouteBadge route={r} />
                    : s.transfer ? <View style={[styles.swap, { backgroundColor: c.accent + "22" }]}><SymbolView name="arrow.triangle.swap" tintColor={c.accent} size={14} /></View>
                    : <SymbolView name="figure.walk" tintColor={current ? c.accent : c.muted} size={20} />}
                </View>
                {/* la línea que une un paso con el siguiente: del color del bus en los tramos en bus, gris en las caminatas */}
                <View style={[styles.laneLine, { backgroundColor: rail, opacity: done ? 0.4 : 1 }]} />
              </View>
            );
            return (
              <View key={s.leg} style={[styles.step, { opacity: done ? 0.5 : 1 }]}>
                {icon}
                {l.kind === "ride"
                  ? <Tap still style={{ flex: 1 }} onPress={() => router.push({ pathname: "/stop/[id]", params: { id: l.board.id, route: l.routeId } })} accessibilityRole="button" accessibilityLabel={`${s.title}. ${s.detail}. Ver el bus en vivo`}>{body}</Tap>
                  : <View style={{ flex: 1 }} accessible accessibilityLabel={`${s.title}. ${s.detail}`}>{body}</View>}
              </View>
            );
          })}
          <View style={[styles.step, { alignItems: "center" }]}>
            <View style={styles.lane}><View style={styles.icon}><SymbolView name="mappin.circle.fill" tintColor={c.accent} size={22} /></View></View>
            <View style={{ flex: 1, paddingBottom: space[2] }}>
              <Text style={[type.headline, { color: c.text }]} numberOfLines={1}>Llegas a las {hm(it.arriveAt + shift)}</Text>
              {dest ? <Text style={[type.caption, { color: c.muted }]} numberOfLines={1}>{dest}</Text> : null}
            </View>
          </View>
        </Card>

        {place ? <SecondaryButton label="Buscar otra opción desde aquí" symbol="arrow.triangle.2.circlepath" onPress={() => { usePlanner.getState().setOrigin(null); usePlanner.getState().setDest(place); router.back(); router.navigate("/viaje"); }} a11y="Buscar otra forma de llegar desde donde estás" /> : null}
        <Tap onPress={end} accessibilityRole="button" accessibilityLabel="Terminar el viaje y quitar los avisos" style={styles.endBtn}>
          <Text style={[type.headline, { color: c.accent }]}>Terminar viaje</Text>
        </Tap>
        <Text style={[type.caption, { color: c.muted, textAlign: "center" }]}>Te avisamos cuando tu bus esté por llegar, cuando te toque bajar y qué sigue, aunque cierres esta ventana. Con la app cerrada los avisos salen a la hora estimada.</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  swap: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  screen: { padding: space[5], paddingTop: space[4], gap: space[3] },
  arrived: { alignItems: "center", paddingTop: space[10] },
  arrivedMark: { width: 96, height: 96, borderRadius: 48, backgroundColor: "#16a34a", alignItems: "center", justifyContent: "center", marginBottom: space[4] },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space[3] },
  pill: { paddingHorizontal: space[2], paddingVertical: 2, borderRadius: radius.pill, marginTop: 2 },
  strip: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", rowGap: space[2] },
  stripItem: { flexDirection: "row", alignItems: "center", gap: 6, marginRight: 6 },
  stripLeg: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: radius.pill },
  eyeRow: { flexDirection: "row", alignItems: "center", gap: space[2] },
  link: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", minHeight: 32 },
  ask: { gap: space[2], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space[3], marginTop: space[1] },
  doneRow: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 40, marginBottom: space[3], paddingBottom: space[2], borderBottomWidth: StyleSheet.hairlineWidth },
  step: { flexDirection: "row", alignItems: "stretch", gap: space[3] },
  lane: { width: 40, alignItems: "center" },
  icon: { minWidth: 36, minHeight: 30, borderRadius: radius.pill, alignItems: "center", justifyContent: "center", paddingHorizontal: 3 },
  laneLine: { flex: 1, width: 3, borderRadius: 2, marginVertical: 4, minHeight: 12 },
  mapBtn: { position: "absolute", right: 12, bottom: 12 },
  toggle: { flexDirection: "row", alignItems: "center", gap: space[1], alignSelf: "flex-start", minHeight: 32 },
  stopRow: { flexDirection: "row", alignItems: "center", gap: space[3], minHeight: 30 },
  rail: { width: 14, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  railLine: { position: "absolute", width: 3, borderRadius: 2 },
  dot: { width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
  dotBig: { width: 13, height: 13, borderRadius: 7, borderWidth: 2 },
  endBtn: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: space[4] },
});
