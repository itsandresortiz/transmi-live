import { useEffect, useState } from "react";
import { AppState } from "react-native";
import * as Haptics from "expo-haptics";
import * as Location from "expo-location";
import { type RideLeg, advanceGuide, busForLeg, guideNow, hav, legTimes, leftStop, liveShift, otherBuses, pendingAlerts, savesText, worthAlert } from "@transmi/application";
import { transit } from "./composition-root";
import { nowMs } from "./clock";
import { cancelTrip, scheduleTrip } from "./notify";
import { autoBoard, declinedLeg, placeText, ridingTripLeg, useOtherBuses, useTrip } from "./trip";
import { useRide } from "./ride";
import { watchTransfer } from "./learnTransfer";
import { rideAlightAt } from "./virtualRide";
import { endTripActivity, showTripActivity } from "../modules/tripactivity/src";
import { SYSTEM_COLOR } from "./ui/theme";

const EVERY_MS = 5000;
/** Hasta cuándo sirve la última ubicación. El GPS solo avisa al moverte 20 m: quieto en la parada o sentado en el bus pasan minutos sin
 *  noticias y, con una ventana corta, el viaje se quedaba «sin ubicación», avanzaba solo por la hora y se daba por terminado antes de tiempo. */
const FRESH_MS = 5 * 60_000;

/** Vigila el viaje de «Cómo llegar» que se está siguiendo: con la app abierta usa tu ubicación y el bus en vivo para saber en qué paso vas
 *  y deja programados los avisos de lo que falta. Con la app en segundo plano los avisos salen a la hora estimada (no se usa la ubicación en segundo plano). */
export function TripWatcher() {
  const it = useTrip((s) => s.it);
  // el viaje guardado se lee del teléfono un instante después de abrir: antes de eso «sin viaje» no significa que terminó
  // (si no, al abrir se borraban los avisos y la pantalla de bloqueo, y se volvían a programar avisos que ya habían sonado)
  const [hydrated, setHydrated] = useState(() => useTrip.persist.hasHydrated());
  useEffect(() => { if (!hydrated) return useTrip.persist.onFinishHydration(() => setHydrated(true)); }, [hydrated]);

  useEffect(() => {
    if (!hydrated) return;
    if (!it) { void cancelTrip(); void endTripActivity(); return; }
    let here: { lat: number; lon: number } | null = null, hereAt = 0, gone = false, lastKey = "", actKey = "", lateFor = -1;
    let late: { id: string; at: number; title: string; body: string } | null = null;
    // «También te sirve»: se mira cada 15 s; con sonido, una vez por tramo y solo si el mismo bus sale mejor dos veces seguidas (una hora que brinca no avisa)
    let other: { id: string; at: number; title: string; body: string } | null = null, otherAt = 0, otherKey = "", otherSeen = "", toldFor = "", left: string | null = null;
    // tramos que hiciste con «Voy en este bus»: ese viaje ya avisó «Prepárate» y «Bájate aquí»; al terminar no se repiten con la hora del plan
    const rode = new Set<number>();
    let sub: Location.LocationSubscription | undefined;
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (!perm.granted || gone) return;
        sub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 20 }, (p) => { here = { lat: p.coords.latitude, lon: p.coords.longitude }; hereAt = Date.now(); });
        if (gone) sub.remove();
      } catch { /* sin ubicación: la guía avanza con la hora prevista */ }
    })();

    // quieto (en un trancón, en la parada) el GPS no avisa nada nuevo (se pidió cada 20 m): se pide una posición nueva cada minuto. Si no, tras
    // 5 min sin noticias la guía se quedaba «sin ubicación», volvía a la hora prevista y te daba por bajado con el bus aún en camino. Con la
    // «última posición conocida» no basta: quieto, el sistema no la renueva y llega vieja.
    let asking = false;
    const refresh = () => {
      if (asking || gone || Date.now() - hereAt < 60_000) return;
      asking = true;
      Location.getForegroundPermissionsAsync()
        .then((p) => (p.granted ? Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false }) : null))
        .then((p) => { if (p && !gone && p.timestamp > hereAt) { here = { lat: p.coords.latitude, lon: p.coords.longitude }; hereAt = p.timestamp; } })
        .catch(() => undefined)
        .finally(() => { asking = false; });
    };

    const tick = () => {
      let st = useTrip.getState();
      if (!st.it) return;
      refresh();
      const now = nowMs() / 1000, leg = it.legs[st.guide.leg];
      const fresh = here && Date.now() - hereAt < FRESH_MS ? here : null;
      // ¿ya vas en este bus con «Voy en este bus»? Entonces el paso es «vas en el bus» y el bus es el que marcaste
      const riding = ridingTripLeg(), mine = riding ? useRide.getState().busId : null;
      if (riding && st.guide.phase === "wait") { st.update({ leg: st.guide.leg, phase: "ride" }, st.shift, mine && !mine.startsWith("gps:") ? mine : st.busId); st = useTrip.getState(); }
      // el bus real de este tramo (el que viene hacia tu parada o en el que vas): su hora corre todos los avisos que faltan
      let shift = st.shift, busId: string | null = null;
      if (leg?.kind === "ride") {
        busId = (mine && !mine.startsWith("gps:") && transit.fleet.get(mine) ? mine : busForLeg(transit, leg, st.guide.phase, fresh, now, st.busId ?? undefined)) ?? null;
        // el bus que esperabas ya pasó y tú sigues en la parada (iba lleno, no paró): se sigue el siguiente y se ofrecen los demás que sirven
        if (st.guide.phase === "wait" && st.busId && busId !== st.busId && leftStop(transit, st.busId, leg.board)) {
          left = st.busId;
          if (!(fresh && hav(fresh, leg.board.position) > 250)) useOtherBuses.setState({ missed: st.guide.leg });
        }
        // yendo en el bus: la hora de bajada es la que ve la persona en «Vas en el bus» (también con su GPS si el bus no reporta)
        const onBoard = mine ? rideAlightAt(mine, leg.alight.id) : null;
        const live = onBoard != null ? Math.round(onBoard - leg.arriveAt) : liveShift(transit, leg, st.guide.phase, busId ?? undefined, nowMs());
        if (live != null) shift = live;
        // el bus que esperas viene bastante más tarde de lo previsto: se avisa una vez por tramo
        if (st.guide.phase === "wait" && live != null && live >= 300 && lateFor !== st.guide.leg && useOtherBuses.getState().missed !== st.guide.leg) {
          lateFor = st.guide.leg;
          // va en la misma lista que los demás avisos: si se programara aparte, la siguiente reprogramación lo borraría antes de sonar
          late = { id: `late-${st.guide.leg}`, at: Date.now() / 1000 + 6, title: `El ${leg.shortName} viene con retraso`, body: `Llega unos ${Math.round(live / 60)} min más tarde de lo previsto. Abre el viaje para ver otra opción.` };
          lastKey = "";
        }
      }
      let g = advanceGuide(it, st.guide, fresh, now, shift);
      // dijiste «No voy en este bus»: la hora sola no te vuelve a subir a ese tramo (sigue «espera el bus» con los próximos);
      // sí se avanza si te subes a mano, si tu ubicación ya se alejó de la parada (tomaste el siguiente) o si llegas a tu parada de bajada
      if (declinedLeg(st.guide.leg) && st.guide.phase === "wait" && g.leg === st.guide.leg && g.phase === "ride" && leg?.kind === "ride" && !(fresh && hav(fresh, leg.board.position) > 250)) g = st.guide;
      // resulta que sí te subiste al que ya había arrancado: vas en ese, no en el siguiente que ya se estaba siguiendo
      if (left && fresh && g.leg === st.guide.leg && g.phase === "ride" && st.guide.phase === "wait") {
        const a = transit.fleet.get(left), b = busId ? transit.fleet.get(busId) : undefined;
        if (a && (!b || hav(fresh, a.position) < hav(fresh, b.position))) { busId = left; shift = liveShift(transit, leg as RideLeg, "ride", left, nowMs()) ?? 0; }
        left = null;
      }
      watchTransfer(it, st.guide.leg, st.guide.phase, g.leg, g.phase);
      if (g.phase === "done") { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); st.finish(); return; }
      if (g.leg !== st.guide.leg || g.phase !== st.guide.phase) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      const moved = g.leg !== st.guide.leg || g.phase !== st.guide.phase;
      // al subir (esperar → en el bus, mismo tramo) se conserva el bus que esperabas: es en el que vas; solo al cambiar de tramo se olvida
      const newLeg = g.leg !== st.guide.leg;
      if (moved || shift !== st.shift || busId !== st.busId) st.update(g, shift, newLeg ? null : moved ? busId ?? st.busId : busId);
      // la guía ya te da por subido: de una vez «Vas en el bus» (seguir el bus y avisar la bajada), sin preguntar
      if (g.phase === "ride" && autoBoard(fresh)) { st = useTrip.getState(); lastKey = ""; }
      if (Date.now() - otherAt >= 14_000 || `${g.leg}${g.phase}` !== otherKey) {
        otherAt = Date.now(); otherKey = `${g.leg}${g.phase}`;
        const cur = useTrip.getState(), found = otherBuses(transit, it, g, nowMs(), cur.shift, cur.busId);
        useOtherBuses.setState({ found });
        // uno por tramo y, si tu bus pasó sin ti, uno más (solo si tu ubicación confirma que sigues en la parada)
        const missed = !!found && useOtherBuses.getState().missed === found.leg, turn = `${found?.leg}${missed ? "-2" : ""}`;
        const top = found?.options[0], good = top && worthAlert(top, now) ? `${found!.leg}|${top.busId}` : "";
        if (good && good === otherSeen && toldFor !== turn && (!missed || (fresh && hav(fresh, top!.board.position) <= 250))) {
          toldFor = turn;
          other = { id: `other-${turn}`, at: Date.now() / 1000 + 4, title: `También te sirve el ${top!.route.shortName}`, body: `Llega en ${Math.max(1, Math.round((top!.boardAt - now) / 60))} min a ${placeText(top!.board)} y ${savesText(top!.saves)}. Abre el viaje para cambiarte.` };
          lastKey = "";
        }
        otherSeen = good;
      }
      const key = `${g.leg}${g.phase}${Math.round(shift / 20)}${riding ? "r" : ""}`;
      if (key !== lastKey) {
        lastKey = key;
        if (late && late.at < Date.now() / 1000) late = null;
        if (other && other.at < Date.now() / 1000) other = null;
        // yendo en el bus con «Voy en este bus», ese viaje ya avisa «Prepárate» y «Bájate aquí» con la hora del bus: no se repiten
        if (riding) rode.add(g.leg);
        if (declinedLeg(g.leg)) rode.delete(g.leg);      // dijiste que no ibas en ese bus: vuelven los avisos del viaje
        const list = pendingAlerts(it, g, placeText, shift).filter((a) => !((riding || rode.has(a.leg)) && a.leg === g.leg && (a.kind === "ready" || a.kind === "off")));
        void scheduleTrip([...list, ...(late ? [late] : []), ...(other ? [other] : [])]);
      }
      // el mismo paso, en la pantalla de bloqueo y la isla dinámica (si el teléfono lo permite y la app trae el widget).
      // Va con su propia marca: si no se pudo mostrar (p. ej. el permiso de avisos aún estaba en pantalla), se reintenta en la siguiente vuelta.
      if (key !== actKey) {
        actKey = key;
        const cur = it.legs[g.leg], nowDo = guideNow(it, g, placeText), times = legTimes(it)[g.leg];
        void showTripActivity(st.dest, {
          title: nowDo.title, detail: nowDo.body,
          badge: cur?.kind === "ride" ? cur.shortName : "", color: cur?.kind === "ride" ? SYSTEM_COLOR[cur.system] : "#e11d2e",
          until: (cur?.kind === "ride" ? (g.phase === "wait" ? cur.departAt : cur.arriveAt) : times?.end ?? 0) + shift,
          untilLabel: cur?.kind === "ride" ? (g.phase === "wait" ? "Llega en" : "Te bajas en") : g.leg === it.legs.length - 1 ? "Llegas en" : "Caminando",
          step: g.leg + 1, steps: it.legs.length, arrive: it.arriveAt + shift, link: "transmilive:///trip",
        }).then((ok) => { if (!ok && actKey === key) actKey = ""; });
      }
    };
    tick();
    const timer = setInterval(() => { if (AppState.currentState === "active") tick(); }, EVERY_MS);
    return () => { gone = true; clearInterval(timer); sub?.remove(); useOtherBuses.setState({ found: null, missed: -1 }); watchTransfer(null, 0, "", 0, ""); };
  }, [it, hydrated]);

  return null;
}

