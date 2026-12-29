import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, type RefObject } from "react";
import { BackHandler, useWindowDimensions } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { screenFrom, STATION_TAG_ZOOM, type StationBubble as Bubble } from "@transmi/application";
import type { TransitMapHandle } from "@/map/TransitMap";
import { useBusWatch } from "@/busWatch";
import { StationBubble } from "@/ui/StationBubble";

export interface MapCam { lat: number; lon: number; zoom: number; bearing: number; pitch: number }
export interface StationTag { bubble: Bubble; full: boolean; /** La que se tocó: va aunque se mire de lejos. */ picked: boolean }
export interface StationTagsHandle { move(v: MapCam): void }
interface Props {
  tags: readonly StationTag[]; map: RefObject<TransitMapHandle | null>; cam: RefObject<MapCam | null>;
  /** Cambia cada vez que el mapa queda quieto. */ settled: unknown;
  onOpen(t: StationTag): void; onBell(b: Bubble): void; onClose(): void;
}

/** Las burbujas de las estaciones y portales a la vista. Van encima del mapa (el vidrio de Apple no existe dentro de él) y se mueven con
 *  la cámara: mientras se desliza se calcula su sitio, y con el mapa quieto el propio mapa lo corrige. */
export const StationTags = forwardRef<StationTagsHandle, Props>(function StationTags({ tags, map, cam, settled, onOpen, onBell, onClose }, ref) {
  const pins = useRef(new Map<string, (v: MapCam) => void>()).current;
  useImperativeHandle(ref, () => ({ move: (v) => pins.forEach((f) => f(v)) }), [pins]);
  const picked = tags.some((t) => t.picked);
  useEffect(() => {
    if (!picked) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => { onClose(); return true; });
    return () => sub.remove();
  }, [picked, onClose]);
  return <>{tags.map((t) => <Pin key={tagKey(t.bubble)} t={t} pins={pins} map={map} cam={cam} settled={settled} onOpen={onOpen} onBell={onBell} />)}</>;
});

const tagKey = (b: Bubble) => `${b.stopIds[0] ?? b.stopId}|${b.one ? b.stopId : ""}`;

function Pin({ t, pins, map, cam, settled, onOpen, onBell }: Pick<Props, "map" | "cam" | "settled" | "onOpen" | "onBell"> & { t: StationTag; pins: Map<string, (v: MapCam) => void> }) {
  const { width, height } = useWindowDimensions();
  const watch = useBusWatch((s) => s.w);
  const pos = useSharedValue({ x: 0, y: 0, on: false }), fix = useRef<{ x: number; y: number } | null>(null);
  const { lat, lon } = t.bubble.at, id = tagKey(t.bubble), picked = t.picked;
  const at = useMemo(() => ({ lat, lon }), [lat, lon]);
  const place = useCallback((v: MapCam) => screenFrom(v, v.zoom, v.bearing, v.pitch, height)(at), [at, height]);
  useEffect(() => {
    pins.set(id, (v) => {
      if (!fix.current) return;
      const q = place(v);
      pos.value = { x: q.x + fix.current.x, y: q.y + fix.current.y, on: picked || v.zoom >= STATION_TAG_ZOOM - 0.2 };      // al alejar vuelve el nombre del mapa
    });
    return () => { pins.delete(id); };
  }, [pins, id, place, picked, pos]);
  useEffect(() => {
    let gone = false;
    const v = cam.current;
    void map.current?.screenOf(at.lat, at.lon).then((p) => {
      if (gone || !p || !v || cam.current !== v) return;      // si el mapa ya se movió otra vez, esa medida es vieja: llega otra al soltar
      const q = place(v);
      fix.current = { x: p.x - q.x, y: p.y - q.y };
      pos.value = { ...p, on: true };
    });
    return () => { gone = true; };
  }, [settled, at, place, map, cam, pos]);
  return <StationBubble bubble={t.bubble} full={t.full} watching={!!watch && t.bubble.stopIds.includes(watch.stopId)} pos={pos} width={width} onOpen={() => onOpen(t)} onBell={() => onBell(t.bubble)} />;
}
