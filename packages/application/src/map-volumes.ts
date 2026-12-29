import type { Feature, FeatureCollection, Polygon } from "geojson";

/** Buses en 3D (vista 3D del mapa, de cerca): cada bus se arma con cajas (`fill-extrusion`) en metros reales, giradas según su rumbo.
 *  Lo usan la web y la app con una sola capa `fill-extrusion` que lee la altura (`h`), la base (`b`) y el color (`c`) de cada pieza:
 *  así no hacen falta capas propias ni modelos, y se ve igual en los dos. Mismo diseño que el bus de arriba (`busTop.ts`): carrocería del
 *  color del sistema, vidrios oscuros, techo más claro y, en la troncal, dos cuerpos unidos por un fuelle negro. */

/** Desde este zoom se ven los buses con volumen (más lejos, el dibujo plano de siempre: a 12 m de largo un bus con volumen se pierde). */
export const BUS_3D_MIN_ZOOM = 16.5;
/** Tamaño del bus plano según el acercamiento, igual en la web y en la app: [zoom, puntos por unidad del dibujo] (el cuerpo mide 11 unidades de
 *  ancho y el articulado ~58 de largo). De lejos es más grande que en la calle, para que se vea; desde 19 mide lo que mide de verdad.
 *  La app los pintaba al doble que la web y en una troncal llena quedaban unos encima de otros (el dueño, 2026-12-29). */
export const BUS_FLAT_SCALE: readonly (readonly [zoom: number, scale: number])[] = [[11.8, 0.42], [13, 0.5], [15, 0.8], [17, 1], [18, 1.15], [19, 2.1], [20, 4.2]];
export function busFlatScale(zoom: number): number {
  const p = BUS_FLAT_SCALE, i = p.findIndex(([z]) => zoom <= z);
  if (i <= 0) return i === 0 ? p[0]![1] : p[p.length - 1]![1];
  const [z0, s0] = p[i - 1]!, [z1, s1] = p[i]!;
  return s0 + ((s1 - s0) * (zoom - z0)) / (z1 - z0);
}
/** Hasta cuántos buses en pantalla se dibujan con todo el detalle (ruedas redondas con rin, techo curvo, ventanas con marcos, luces, espejos y letrero: ~65–100 piezas por bus).
 *  Con más, van con menos piezas (~20–30) para no cargar el teléfono. */
export const BUS_3D_DETAIL_MAX = 14;

export interface BusVolumeInput {
  id: string;
  lon: number;
  lat: number;
  /** Rumbo en grados desde el norte, en sentido del reloj; `null` si no se sabe (se pone de lado, como el dibujo plano). */
  heading: number | null;
  /** Sin rumbo: hacia dónde se pone de lado (true = oeste). */
  left?: boolean;
  /** Color del sistema. */
  color: string;
  /** Segundo color de la pintura: la parte de adelante (duales: gris adelante, rojo el resto). */
  roof?: string;
  /** Articulado de la troncal (dos cuerpos y fuelle). */
  long?: boolean;
  /** Dato viejo: el bus se ve desteñido (la opacidad de `fill-extrusion` no puede cambiar por bus). */
  stale?: boolean;
}
export interface BusVolumeProps { id: string; /** color */ c: string; /** base (m) */ b: number; /** altura (m) */ h: number; /** 1 = vidrio (va en una capa translúcida aparte) */ g?: number }

/** Medidas en metros. Padrón (alimentador, zonal, dual): ~12 × 2,55 m. Articulado de la troncal: ~18,3 m (11,2 + fuelle 0,9 + 6,2). */
export const BUS_DIMENSIONS = { width: 2.55, std: 12, front: 11.2, gap: 0.9, rear: 6.2 } as const;
/** Pintura de los duales: hasta dónde llega el gris del frente, como parte del largo del cuerpo (corte en diagonal: más largo del lado
 *  izquierdo). La misma proporción que el dibujo de arriba (`busTop.ts`). */
export const DUAL_CUT = { left: 0.56, right: 0.4 } as const;
/** Alturas (m). La carrocería va baja (30 cm del suelo, como un bus de verdad). */
const Z = { bodyBase: 0.3, belt: 1.3, windshieldBase: 1.05, glassTop: 2.3, roof1: 2.6, roof2: 2.82, roofTop: 2.95, acTop: 3.2 } as const;
/** Ruedas: 1 m de diámetro, asoman 10 cm a cada lado. Una pieza de `fill-extrusion` solo tiene paredes verticales, así que el círculo de
 *  la rueda se arma con rebanadas a distintas alturas, cada una del largo de la cuerda del círculo a esa altura (redonda vista de lado). */
const WHEEL_OUT = 0.1, WHEEL_W = 0.4, WHEEL_R = 0.5, HUB = "#9aa1ab";
const chord = (y: number) => 2 * Math.sqrt(Math.max(0, WHEEL_R * WHEEL_R - (y - WHEEL_R) ** 2));
const WHEEL_SLICES_FULL: [number, number][] = [[0, 0.1], [0.1, 0.28], [0.28, 0.72], [0.72, 0.9], [0.9, 1]];
const WHEEL_SLICES_LITE: [number, number][] = [[0, 0.18], [0.18, 0.82], [0.82, 1]];
/** Desde este zoom se ofrece el botón «3D»: el mismo en que los buses ya se ven con volumen (más lejos, todo en 3D con buses planos no
 *  se veía bien). */
/** Desde aquí sale el botón 3D (y se inclina el mapa si está encendido): cuando ya TODO tiene volumen (buses, estaciones, semáforos,
 *  árboles, edificios), con un pequeño margen. Pedido del dueño (2026-12-22): «el botón debe salir cuando todo esté en 3D». */
export const VIEW_3D_MIN_ZOOM = BUS_3D_MIN_ZOOM + 0.3;      // los buses son lo último en tener volumen (una prueba lo vigila)
/** Con el 3D encendido, al alejarse por debajo de esto el mapa vuelve a plano (y al acercarse otra vez a `VIEW_3D_MIN_ZOOM`, a 3D):
 *  así el 3D solo se ve donde los buses ya tienen volumen. El margen evita que parpadee justo en el borde. */
// el 3D se apaga justo donde los buses dejan de tener volumen (antes medio punto más lejos: se veía el mapa inclinado con buses planos)
export const VIEW_3D_OFF_ZOOM = BUS_3D_MIN_ZOOM;
/** ¿Se ve el 3D a este acercamiento? `was`: si se estaba viendo (margen para que no cambie de ida y vuelta en el borde). */
export function deep3d(was: boolean, zoom: number): boolean {
  return was ? zoom >= VIEW_3D_OFF_ZOOM : zoom >= VIEW_3D_MIN_ZOOM;
}

/** El acercamiento que hay que pedirle al mapa del iPhone para que, al cambiar la inclinación de `from` a `to` grados, el que se ve no cambie.
 *  Allá la cámara conserva su altura, no el acercamiento: al inclinarla 58° se alejaba sola 0,92 y el 3D, que se apaga de lejos, volvía a plano. */
export function zoomKeepingTilt(zoom: number, from: number, to: number): number {
  const cos = (deg: number) => Math.cos((Math.min(80, Math.max(0, deg)) * Math.PI) / 180);
  return zoom + Math.log2(cos(from) / cos(to));
}
const WHEEL = "#1b1f27", BELLOWS = "#1b1f27", LAMP = "#fff4d6", TAIL = "#ff3b3b", MIRROR = "#15171c", SIGN_BOX = "#0b0c0f", SIGN_LIGHT = "#ffb21e", STRIPE = "#f4f5f7";

/** Mezcla dos colores #rrggbb (t = 0 da `a`, t = 1 da `b`). */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseHex(a), pb = parseHex(b);
  if (!pa || !pb) return a;
  const ch = (i: number) => Math.round(pa[i]! + (pb[i]! - pa[i]!) * t).toString(16).padStart(2, "0");
  return `#${ch(0)}${ch(1)}${ch(2)}`;
}
function parseHex(h: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(h.trim());
  if (!m) return null;
  const s = m[1]!.length === 3 ? m[1]!.split("").map((x) => x + x).join("") : m[1]!;
  return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
}

/** Arma las piezas de todos los buses. `dark`: apariencia oscura (vidrios un poco más claros para que se distingan del fondo).
 *  `detail` (por defecto sí): ruedas redondas con rin y techo en tres capas; sin él, menos piezas por bus (para cuando hay muchos en pantalla).
 *
 *  Con detalle lleva además ventanas con marcos, luces, espejos, franjas del techo y rejilla del aire; el letrero ámbar va siempre.
 *
 *  El bus no es una caja: la nariz y la cola van redondeadas vistas desde arriba, el techo se curva (tres capas cada vez más angostas), el
 *  frente se inclina hacia atrás al subir (parabrisas), lleva parachoques oscuros y las ruedas son redondas con su rin. */
export function busVolumes(buses: readonly BusVolumeInput[], opts: { dark?: boolean; detail?: boolean } = {}): FeatureCollection<Polygon, BusVolumeProps> {
  const features: Feature<Polygon, BusVolumeProps>[] = [];
  const glass = opts.dark ? "#2a3340" : "#1c2430", detail = opts.detail !== false;
  const slices = detail ? WHEEL_SLICES_FULL : WHEEL_SLICES_LITE;
  for (const bus of buses) {
    if (!Number.isFinite(bus.lon) || !Number.isFinite(bus.lat)) continue;
    const deg = bus.heading != null && Number.isFinite(bus.heading) ? bus.heading : bus.left ? 270 : 90;
    const r = (deg * Math.PI) / 180, fe = Math.sin(r), fn = Math.cos(r);          // hacia adelante (este, norte)
    const kx = 1 / (111_320 * Math.cos((bus.lat * Math.PI) / 180)), ky = 1 / 110_540;
    const put = (pts: [number, number][], c: string, b: number, h: number) => features.push(ringFeature(bus.id, bus.lon, bus.lat, kx, ky, fe, fn, pts, c, b, h));
    const color = bus.stale ? mixHex(bus.color, opts.dark ? "#3a3d44" : "#c9ccd2", 0.6) : bus.color;
    const top = bus.roof ? (bus.stale ? mixHex(bus.roof, opts.dark ? "#3a3d44" : "#c9ccd2", 0.6) : bus.roof) : null;
    const roof = mixHex(color, "#ffffff", 0.1), ac = mixHex(color, "#ffffff", 0.24), bumper = mixHex(color, "#000000", 0.4), grille = mixHex(color, "#000000", 0.35);
    const W = BUS_DIMENSIONS.width, H = W / 2;
    /** Un cuerpo de `a0` (cola) a `a1` (nariz), con cada extremo redondeado `rB` / `rF` m visto desde arriba. */
    const body = (a0: number, a1: number, rF: number, rB: number, nose: boolean, tail: boolean, axles: number[]) => {
      // ruedas: rebanadas del círculo (se dibujan antes: la carrocería tapa su parte de adentro) y el rin al centro
      for (const ax of axles) for (const side of [-1, 1]) {
        const x = side * (H + WHEEL_OUT - WHEEL_W / 2);
        for (const [y0, y1] of slices) { const len = chord((y0 + y1) / 2); put(rect(ax - len / 2, ax + len / 2, x - WHEEL_W / 2, x + WHEEL_W / 2), WHEEL, y0, y1); }
        if (detail) put(rect(ax - 0.19, ax + 0.19, x + side * 0.16 - 0.06, x + side * 0.16 + 0.06), HUB, 0.33, 0.67);
      }
      const f = nose ? 1 : 0, t = tail ? 1 : 0;      // cuánto se echan atrás las capas de arriba en cada extremo (solo en nariz y cola de verdad)
      // dos colores (duales): el frente va gris hasta una línea en diagonal vista desde arriba, igual en el costado y en el techo
      const len = a1 - a0, cl = a1 - len * DUAL_CUT.left, cr = a1 - len * DUAL_CUT.right, two = nose && !!top;
      const split = (b0: number, b1: number, w: number, z0: number, z1: number, back: string, front: string, r0 = rF, r1 = rB) => {
        const p = pill(b0, b1, w, r0, r1);
        if (!two) { put(p, back, z0, z1); return; }
        put(clipSide(p, cl, cr, H, false), back, z0, z1); put(clipSide(p, cl, cr, H, true), front, z0, z1);
      };
      const topRoof = top ? mixHex(top, "#ffffff", 0.15) : roof;
      split(a0, a1, H, Z.bodyBase, Z.belt, color, top ?? color);                                                          // carrocería
      // vidrios, un poco hundidos; adelante se echan atrás al subir (parabrisas inclinado): con detalle, en tres escalones
      const steps: [number, number, number][] = nose && detail ? [[Z.belt, 1.63, 0.12], [1.63, 1.97, 0.3], [1.97, Z.glassTop, 0.48]] : [[Z.belt, Z.glassTop, 0.3]];
      for (const [z0, z1, back] of steps) put(pill(a0 + 0.04 * t, a1 - back * f, H - 0.07, rF, rB), glass, z0, z1);
      split(a0 + 0.1 * t, a1 - 0.62 * f, H, Z.glassTop, Z.roof1, color, top ?? color);                                     // sobre las ventanas, el color entero;
      split(a0 + 0.18 * t, a1 - 0.72 * f, H - 0.1, Z.roof1, Z.roof2, roof, topRoof);                                       // luego el techo, en capas que se angostan
      if (detail) {                                                                                                        // (borde curvo) y se echan atrás
        split(a0 + 0.32 * t, a1 - 0.86 * f, H - 0.26, Z.roof2, Z.roofTop, roof, topRoof, Math.max(0.2, rF - 0.2), Math.max(0.2, rB - 0.2));
        // marcos entre las ventanas (la carrocería sigue hasta el techo)
        const w0 = a0 + (tail ? 0.75 : 0.35), w1 = a1 - (nose ? 1.5 : 0.35), n = Math.max(2, Math.round((w1 - w0) / 1.75));
        for (const side of [-1, 1]) for (let i = 0; i <= n; i++) {
          const y = w0 + ((w1 - w0) * i) / n, x = side * (H - 0.045);
          put(rect(y - 0.07, y + 0.07, x - 0.045, x + 0.045), two && y > (side < 0 ? cl : cr) ? top! : color, Z.belt, Z.glassTop);
        }
        // franjas blancas a los lados del techo, como en el dibujo de arriba
        for (const side of [-1, 1]) put(rect(a0 + 0.6, a1 - (nose ? 2.1 : 0.5), side * (H - 0.4) - 0.035, side * (H - 0.4) + 0.035), STRIPE, Z.roofTop, Z.roofTop + 0.015);
      }
      if (nose) {
        put(pill(a1 - 0.5, a1 + 0.03, H - 0.22, Math.max(0.2, rF - 0.15), 0.05), glass, Z.windshieldBase, Z.belt + 0.01);  // parabrisas: baja más que los vidrios de los lados
        put(pill(a1 - 0.4, a1 + 0.025, H - 0.03, rF, 0.05), top ? mixHex(top, "#000000", 0.4) : bumper, Z.bodyBase, 0.5);                              // parachoques
        if (detail) for (const side of [-1, 1]) put(rect(a1 - 0.42, a1 + 0.045, side * (H - 0.5) - 0.24, side * (H - 0.5) + 0.24), LAMP, 0.62, 0.8);      // luces
        // letrero electrónico: una franja negra sobre el parabrisas, con la luz ámbar delgada solo al frente (como en la calle)
        put(rect(a1 - 1.12, a1 - 0.6, -0.98, 0.98), SIGN_BOX, Z.glassTop, Z.roofTop + 0.03);
        if (detail) put(rect(a1 - 0.66, a1 - 0.585, -0.78, -0.42), SIGN_LIGHT, 2.52, 2.72);
        put(rect(a1 - 0.66, a1 - 0.585, -0.28, 0.78), SIGN_LIGHT, 2.52, 2.72);
        if (detail) for (const side of [-1, 1]) put(rect(a1 - 0.98, a1 - 0.8, side * (H + 0.06) - 0.17, side * (H + 0.06) + 0.17), MIRROR, 1.6, 2.15);      // espejos
      }
      if (tail) {
        put(pill(a0 - 0.025, a0 + 0.4, H - 0.03, 0.05, rB), bumper, Z.bodyBase, 0.5);
        if (detail) for (const side of [-1, 1]) put(rect(a0 - 0.04, a0 + 0.4, side * (H - 0.5) - 0.13, side * (H - 0.5) + 0.13), TAIL, 0.72, 1.12);      // luces de atrás
      }
    };
    /** Aire acondicionado sobre el techo, con su rejilla. */
    const acUnit = (y: number) => {
      put(pill(y - 1.3, y + 1.3, 0.7, 0.3, 0.3), ac, Z.roofTop - (detail ? 0 : 0.13), Z.acTop);
      if (detail) for (let i = 0; i < 4; i++) put(rect(y - 0.86 + i * 0.5, y - 0.68 + i * 0.5, -0.46, 0.46), grille, Z.acTop, Z.acTop + 0.015);
    };
    if (!bus.long) {
      const L = BUS_DIMENSIONS.std;
      body(-L / 2, L / 2, 0.8, 0.5, true, true, [L / 2 - 2.6, -L / 2 + 3.1]);
      acUnit(-L * 0.16);
    } else {
      const { front: F, gap: G, rear: R } = BUS_DIMENSIONS, L = F + G + R;
      const f0 = L / 2 - F, r1 = -L / 2 + R;
      body(f0, L / 2, 0.8, 0.12, true, false, [L / 2 - 2.5, f0 + 2.2]);
      put(rect(r1 - 0.15, f0 + 0.15, -(H - 0.18), H - 0.18), BELLOWS, 0.5, Z.roof1 + 0.2);                                   // fuelle
      body(-L / 2, r1, 0.12, 0.5, false, true, [-L / 2 + 2.2]);
      acUnit(f0 + F * 0.36); acUnit(-L / 2 + R * 0.5);
    }
  }
  return { type: "FeatureCollection", features };
}

/** Rectángulo en (adelante, derecha). */
const rect = (a0: number, a1: number, x0: number, x1: number): [number, number][] => [[a1, x0], [a1, x1], [a0, x1], [a0, x0]];
/** Rectángulo de `a0` a `a1` y medio ancho `h`, con las esquinas de adelante redondeadas `rF` m y las de atrás `rB` m (3 tramos por esquina). */
function pill(a0: number, a1: number, h: number, rF: number, rB: number): [number, number][] {
  const lim = Math.min(h, (a1 - a0) / 2), f = Math.min(rF, lim), b = Math.min(rB, lim), out: [number, number][] = [];
  const arc = (ca: number, cx: number, rad: number, from: number) => { for (let i = 0; i <= 3; i++) { const t = ((from + i * 30) * Math.PI) / 180; out.push([ca + rad * Math.cos(t), cx + rad * Math.sin(t)]); } };
  arc(a1 - f, -h + f, f, -90);      // adelante-izquierda → nariz
  arc(a1 - f, h - f, f, 0);         // nariz → adelante-derecha
  arc(a0 + b, h - b, b, 90);        // atrás-derecha
  arc(a0 + b, -h + b, b, 180);      // atrás-izquierda
  return out;
}
/** La parte de una figura convexa que queda adelante (`front`) o atrás de la diagonal que va de `cl` (borde izquierdo, x = −h) a `cr` (derecho). */
function clipSide(pts: [number, number][], cl: number, cr: number, h: number, front: boolean): [number, number][] {
  const d = ([a, x]: [number, number]) => (a - (cl + ((cr - cl) * (x + h)) / (2 * h))) * (front ? 1 : -1), out: [number, number][] = [];
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length]!, dp = d(p), dq = d(q);
    if (dp >= 0) out.push(p);
    if (dp * dq < 0) { const k = dp / (dp - dq); out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]); }
  });
  return out;
}
/** Una pieza con la forma `pts` (en metros: adelante, derecha) alrededor de (lon, lat). (fe, fn) es el vector «adelante» en (este, norte);
 *  la derecha de la marcha es (fn, −fe). Siete decimales (~1 cm) bastan y aligeran los datos. */
function ringFeature(id: string, lon: number, lat: number, kx: number, ky: number, fe: number, fn: number, pts: [number, number][], c: string, b: number, h: number): Feature<Polygon, BusVolumeProps> {
  const r7 = (v: number) => Math.round(v * 1e7) / 1e7;
  const ring = pts.map(([al, rt]) => [r7(lon + (al * fe + rt * fn) * kx), r7(lat + (al * fn - rt * fe) * ky)] as [number, number]);
  ring.push(ring[0]!);
  return { type: "Feature", properties: { id, c, b, h }, geometry: { type: "Polygon", coordinates: [ring] } };
}

/** Una caja como polígono: centro a `along` m hacia adelante y `across` m a la derecha de (lon, lat), `len` de largo y `w` de ancho, con
 *  las esquinas achaflanadas `ch` m (el bus redondeado de arriba). (fe, fn) es el vector «adelante» en (este, norte). */
function boxFeature(id: string, lon: number, lat: number, kx: number, ky: number, fe: number, fn: number,
  along: number, across: number, len: number, w: number, ch: number, c: string, b: number, h: number): Feature<Polygon, BusVolumeProps> {
  const a0 = along - len / 2, a1 = along + len / 2, x0 = across - w / 2, x1 = across + w / 2, k = Math.min(ch, len / 3, w / 3);
  const pts: [number, number][] = k > 0
    ? [[a1, x0 + k], [a1, x1 - k], [a1 - k, x1], [a0 + k, x1], [a0, x1 - k], [a0, x0 + k], [a0 + k, x0], [a1 - k, x0]]
    : [[a1, x0], [a1, x1], [a0, x1], [a0, x0]];
  // (adelante, derecha) → (este, norte): la derecha de la marcha es (fn, -fe). Siete decimales (~1 cm) bastan y aligeran los datos.
  const r6 = (v: number) => Math.round(v * 1e7) / 1e7;
  const ring = pts.map(([al, rt]) => [r6(lon + (al * fe + rt * fn) * kx), r6(lat + (al * fn - rt * fe) * ky)] as [number, number]);
  ring.push(ring[0]!);
  return { type: "Feature", properties: { id, c, b, h }, geometry: { type: "Polygon", coordinates: [ring] } };
}

/** Desde este zoom se ven los semáforos con volumen (hay muchos: más lejos sigue el ícono plano). */
export const SIGNAL_3D_MIN_ZOOM = 16;
export interface SignalVolumeInput {
  lon: number; lat: number;
  /** Solo en el modo de pruebas: el color estimado de ahora (la tapa de la caja). Al público, nunca. */ color?: string | null;
  /** Poste en «L» (ver signal-arms.ts): pie del poste y brazo sobre la calle. Sin él, el poste recto con la caja arriba. */
  arm?: { lon: number; lat: number; fe: number; fn: number; len: number; /** Sentido del tráfico (este, norte): la luz mira hacia los carros que llegan. */ te?: number; tn?: number } | null;
}
const POLE = "#3a3f47", HEAD = "#1e2127", SIGNAL_TOP = 5.3;
/** Alto de la parte encendida (modo de pruebas). */
const LIT_H = 0.45;
/** Poste en «L»: alto del poste, del brazo y de cada cara (colgando del brazo). */
const L_POLE_TOP = 6.4, ARM_LOW = 6.0, ARM_HIGH = 6.25, FACE_TOP = 6.0, FACE_LOW = 4.85;

/** Semáforos en 3D, sin luces de color (decisión del proyecto: el color en vivo no se muestra al público). Casi todos los de Bogotá son
 *  de poste en «L»: poste gris oscuro en el andén, brazo sobre los carriles y una o dos caras negras colgando (una en la punta y otra a
 *  media vía si el brazo es largo). Si no se sabe hacia dónde va la calle, poste recto con la caja arriba. En el modo de pruebas la
 *  tapa de las caras puede llevar el color estimado. */
export function signalVolumes(points: readonly SignalVolumeInput[]): FeatureCollection<Polygon, BusVolumeProps> {
  const features: Feature<Polygon, BusVolumeProps>[] = [];
  for (const p of points) {
    if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
    const a = p.arm;
    if (a && Number.isFinite(a.lon) && Number.isFinite(a.lat) && Number.isFinite(a.fe) && Number.isFinite(a.fn) && a.len > 0) {
      const kx = 1 / (111_320 * Math.cos((a.lat * Math.PI) / 180)), ky = 1 / 110_540;
      // algo más grueso que uno real para que se vea desde el aire
      features.push(boxFeature("", a.lon, a.lat, kx, ky, a.fe, a.fn, 0, 0, 0.5, 0.5, 0, POLE, 0, L_POLE_TOP));
      features.push(boxFeature("", a.lon, a.lat, kx, ky, a.fe, a.fn, a.len / 2, 0, a.len, 0.3, 0, POLE, ARM_LOW, ARM_HIGH));
      const faces = a.len >= 4.5 ? [a.len - 0.35, a.len * 0.5] : [a.len - 0.35];
      for (const at of faces) {
        // cara de frente a los carros: angosta a lo largo del brazo, más ancha de lado a lado
        features.push(boxFeature("", a.lon, a.lat, kx, ky, a.fe, a.fn, at, 0, 0.5, 0.55, 0, HEAD, FACE_LOW, FACE_TOP));
        // la luz, en la cara que ven los carros que llegan (del lado contrario a su marcha)
        if (p.color) features.push(boxFeature("", a.lon, a.lat, kx, ky, a.fe, a.fn, at, (a.te ?? 0) * a.fn - (a.tn ?? 0) * a.fe > 0 ? -0.33 : 0.33, 0.5, 0.16, 0, p.color, FACE_TOP - LIT_H - 0.3, FACE_TOP - 0.1));
      }
      continue;
    }
    const kx = 1 / (111_320 * Math.cos((p.lat * Math.PI) / 180)), ky = 1 / 110_540;
    features.push(boxFeature("", p.lon, p.lat, kx, ky, 0, 1, 0, 0, 0.45, 0.45, 0, POLE, 0, SIGNAL_TOP - 0.2));
    features.push(boxFeature("", p.lon, p.lat, kx, ky, 0, 1, 0, 0, 0.9, 0.9, 0, HEAD, 3.6, p.color ? SIGNAL_TOP - LIT_H : SIGNAL_TOP));
    if (p.color) features.push(boxFeature("", p.lon, p.lat, kx, ky, 0, 1, 0, 0, 0.9, 0.9, 0, p.color, SIGNAL_TOP - LIT_H, SIGNAL_TOP));
  }
  return { type: "FeatureCollection", features };
}

/** Desde este zoom se levantan las estaciones de la troncal (las mismas formas planas de `buildStationGeometry`). */
export const STATION_3D_MIN_ZOOM = 15;      // como los edificios: la estación plana se pintaba encima de ellos entre el 15 y el 15,6

/** Estaciones de la troncal en 3D, con la arquitectura de las de TransMilenio: plataforma elevada (~0,9 m) de concreto, cerramiento de
 *  vidrio a los lados (va en una capa translúcida: `g = 1`), estructura de acero gris con postes y una cubierta plana gris que sobresale
 *  un poco, con el color de su línea en una franja a la altura de las puertas y en el borde de la cubierta. Solo los vagones tienen
 *  techo: el pasillo que los une es un pasadizo gris descubierto con barandas bajas. `colorOf` da el color de cada línea (A, B, C…) según la apariencia.
 *  Las piezas son cajas de 4 lados (no cápsulas redondeadas): más parecidas a las reales y livianas para el mapa. */
/** Ancho real de un vagón en 3D (m). */
export const WAGON_WIDTH_3D = 4.8;
export function stationVolumes(
  g: { bases: FeatureCollection<Polygon>; capsules: FeatureCollection<Polygon>; links: FeatureCollection<Polygon>; plazas?: FeatureCollection<Polygon> },
  colorOf: (line: string) => string, opts: { dark?: boolean } = {},
): FeatureCollection<Polygon, BusVolumeProps> {
  const features: Feature<Polygon, BusVolumeProps>[] = [];
  const dark = !!opts.dark;
  const C = {
    platform: dark ? "#555a64" : "#c3c8cf",      // concreto
    steel: dark ? "#8a919c" : "#9aa1ab",        // estructura y postes
    roof: dark ? "#6b717c" : "#e6e8eb",         // cubierta
    glass: dark ? "#8fb0cf" : "#b9d6ec",
    paving: dark ? "#4a4d55" : "#cfcbc6",      // adoquín de la plaza
    brick: dark ? "#7a4a3e" : "#b56a50",       // borde de las materas
    grass: dark ? "#3d5a3a" : "#9bbf6e",
  };
  // sin la base ovalada (el contorno de toda la estación): en 3D sobraba (pedido del dueño). La del mapa plano sigue ahí, invisible, para tocarla
  // alturas: la cubierta va a 5,0–5,3 m porque OpenStreetMap trae la cubierta de muchas estaciones como un edificio de 5 m (fundido con
  // los demás edificios): así la nuestra queda encima y se reconoce
  const PLAT = 0.9, GLASS = 3.3, BAND0 = 2.75, BAND1 = 3.25, ROOF0 = 5.0, ROOF1 = 5.3;
  const build = (poly: Polygon, id: string, line: string) => {
    const ob = orientedBox(poly);
    if (!ob) return;
    // ancho real de un vagón (~4,8 m): el dibujo plano lo hace de 9 m para verlo y tocarlo, y en 3D se salía sobre los carriles (Calle 72)
    const { lon, lat, fe, fn, len } = ob, w = Math.min(ob.w, WAGON_WIDTH_3D);
    const kx = 1 / (111_320 * Math.cos((lat * Math.PI) / 180)), ky = 1 / 110_540;
    const box = (along: number, across: number, l: number, ww: number, c: string, b: number, h: number, glassy = false) => {
      const f = boxFeature(id, lon, lat, kx, ky, fe, fn, along, across, l, ww, 0, c, b, h);
      if (glassy) f.properties.g = 1;
      features.push(f);
    };
    box(0, 0, len, w, C.platform, 0.25, PLAT);                                            // plataforma
    // cerramiento de vidrio a los dos lados y en las puntas (paneles delgados, se ve el interior)
    for (const side of [-1, 1]) box(0, side * (w / 2 - 0.15), len, 0.3, C.glass, PLAT, GLASS, true);
    for (const end of [-1, 1]) box(end * (len / 2 - 0.15), 0, 0.3, w - 0.6, C.glass, PLAT, GLASS, true);
    // postes de la estructura: a cada lado, en las puntas y cada ~7,5 m
    {
      const n = Math.max(1, Math.round(len / 7.5));
      for (let i = 0; i <= n; i++) {
        const a = -len / 2 + 0.3 + ((len - 0.6) * i) / n;
        for (const side of [-1, 1]) box(a, side * (w / 2 - 0.2), 0.4, 0.4, C.steel, PLAT, ROOF0);
      }
    }
    const col = colorOf(line);
    // franja horizontal del color de la línea alrededor del vagón, a la altura de lo alto de las puertas (como en las estaciones reales):
    // un poco más gruesa que el vidrio para que se vea por fuera
    for (const side of [-1, 1]) box(0, side * (w / 2 - 0.15), len + 0.04, 0.4, col, BAND0, BAND1);
    for (const end of [-1, 1]) box(end * (len / 2 - 0.15), 0, 0.4, w - 0.2, col, BAND0, BAND1);
    // cubierta plana que sobresale ~0,7 m a cada lado, con la franja del color de la línea en los bordes largos
    box(0, 0, len + 1.2, w + 0.9, C.roof, ROOF0, ROOF1);
    for (const side of [-1, 1]) box(0, side * (w / 2 + 0.3), len + 1.2, 0.4, col, ROOF0 - 0.1, ROOF1 + 0.05);
  };
  // el pasillo entre vagones: pasadizo gris descubierto (sin techo, sin vidrio ni color de línea), con barandas bajas a los lados
  for (const f of g.links.features) {
    const ob = orientedBox(f.geometry), id = String(f.properties?.all ?? "");
    if (!ob) continue;
    const kx = 1 / (111_320 * Math.cos((ob.lat * Math.PI) / 180)), ky = 1 / 110_540;
    features.push(boxFeature(id, ob.lon, ob.lat, kx, ky, ob.fe, ob.fn, 0, 0, ob.len, ob.w, 0, C.platform, 0.25, PLAT));
    for (const side of [-1, 1]) features.push(boxFeature(id, ob.lon, ob.lat, kx, ky, ob.fe, ob.fn, 0, side * (ob.w / 2 - 0.08), ob.len, 0.12, 0, C.steel, PLAT, PLAT + 1.1));
  }
  // plaza de las estaciones grandes (Tv. 86, Héroes…): adoquín y materas con borde de ladrillo y pasto (los árboles los pone `plazaTrees`)
  for (const f of g.plazas?.features ?? []) {
    const ob = orientedBox(f.geometry), id = String(f.properties?.all ?? "");
    if (!ob) continue;
    const kx = 1 / (111_320 * Math.cos((ob.lat * Math.PI) / 180)), ky = 1 / 110_540;
    const at = (along: number, across: number, l: number, ww: number, c: string, b: number, h: number) => features.push(boxFeature(id, ob.lon, ob.lat, kx, ky, ob.fe, ob.fn, along, across, l, ww, 0, c, b, h));
    at(0, 0, ob.len, ob.w, C.paving, 0, 0.12);
    for (const p of plazaPlanters(ob.len, ob.w)) {
      at(p.along, p.across, p.l, p.w, C.brick, 0.12, 0.6);
      at(p.along, p.across, p.l - 0.6, p.w - 0.6, C.grass, 0.12, 0.62);
    }
  }
  for (const f of g.capsules.features) build(f.geometry, String(f.properties?.ids ?? ""), String(f.properties?.l ?? ""));
  return { type: "FeatureCollection", features };
}

/** Materas de una plaza de `len` × `w` m (en metros desde su centro): en fila por el medio, de ~14 m con 6 m de paso entre ellas,
 *  dejando ~4 m libres junto a cada fila de vagones. */
export function plazaPlanters(len: number, w: number): { along: number; across: number; l: number; w: number }[] {
  const pw = Math.min(10, w - 8);
  if (pw < 3 || len < 20) return [];
  const pl = 14, gap = 6, n = Math.max(1, Math.floor((len - 6 + gap) / (pl + gap)));
  const total = n * pl + (n - 1) * gap, out: { along: number; across: number; l: number; w: number }[] = [];
  for (let i = 0; i < n; i++) out.push({ along: -total / 2 + pl / 2 + i * (pl + gap), across: 0, l: pl, w: pw });
  return out;
}
/** Árboles de las plazas: uno por matera, en su centro (se suman a los demás árboles del 3D). */
export function plazaTrees(plazas: FeatureCollection<Polygon>): { lon: number; lat: number; h: number; crown: number }[] {
  const out: { lon: number; lat: number; h: number; crown: number }[] = [];
  for (const f of plazas.features) {
    const ob = orientedBox(f.geometry);
    if (!ob) continue;
    const kx = 1 / (111_320 * Math.cos((ob.lat * Math.PI) / 180)), ky = 1 / 110_540;
    for (const p of plazaPlanters(ob.len, ob.w)) out.push({ lon: ob.lon + p.along * ob.fe * kx, lat: ob.lat + p.along * ob.fn * ky, h: 8, crown: 6 });
  }
  return out;
}

/** La caja que contiene una forma alargada (vagón o pasillo): centro, dirección del lado largo (este, norte) y medidas en metros. */
export function orientedBox(poly: Polygon): { lon: number; lat: number; fe: number; fn: number; len: number; w: number } | null {
  const ring = poly.coordinates[0];
  if (!ring || ring.length < 4) return null;
  const lat0 = ring[0]![1]!, lon0 = ring[0]![0]!, kx = 111_320 * Math.cos((lat0 * Math.PI) / 180), ky = 110_540;
  const pts = ring.slice(0, -1).map(([x, y]) => [(x! - lon0) * kx, (y! - lat0) * ky] as const);
  // la caja más chica que la contiene, probando la dirección de cada lado (antes se tomaba la diagonal entre los dos puntos más lejanos:
  // en una forma ancha, como la plaza de Tv. 86, las materas salían giradas)
  let best = Infinity, fe = 1, fn = 0, u0 = 0, u1 = 0, v0 = 0, v1 = 0;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i]![0] - pts[i - 1]![0], dy = pts[i]![1] - pts[i - 1]![1], L = Math.hypot(dx, dy);
    if (L < 0.2) continue;
    const ex = dx / L, ey = dy / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, y] of pts) { const u = x * ex + y * ey, v = x * ey - y * ex; a0 = Math.min(a0, u); a1 = Math.max(a1, u); b0 = Math.min(b0, v); b1 = Math.max(b1, v); }
    const area = (a1 - a0) * (b1 - b0);
    if (area < best - 1e-6) {
      best = area;
      // el lado largo manda
      if (a1 - a0 >= b1 - b0) { fe = ex; fn = ey; u0 = a0; u1 = a1; v0 = b0; v1 = b1; }
      else { fe = -ey; fn = ex; u0 = -b1; u1 = -b0; v0 = a0; v1 = a1; }
    }
  }
  if (!Number.isFinite(best) || u1 - u0 < 0.5) return null;
  const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, cx = cu * fe + cv * fn, cy = cu * fn - cv * fe;
  return { lon: lon0 + cx / kx, lat: lat0 + cy / ky, fe, fn, len: u1 - u0, w: v1 - v0 };
}

/** Filtro de los edificios en 3D (capa `building` de OpenMapTiles): fuera las piezas que OpenStreetMap marca como «no levantar» y los
 *  techos bajos que flotan (marquesinas, puentes peatonales y los techos de las estaciones de TransMilenio, que si no taparían la
 *  estación que dibujamos nosotros). */
export const BUILDINGS_3D_FILTER = ["all",
  ["!=", ["get", "hide_3d"], true],
  ["!", ["all", [">", ["coalesce", ["get", "render_min_height"], 0], 0], ["<", ["coalesce", ["get", "render_height"], 0], 12]]],
] as const;

