/** Bus visto desde atrás para la escena de «Voy en este bus» de la app. No es otro dibujo: es el mismo modelo 3D del mapa de la web
 *  (`bus-geometry.ts` y `paintMaterial`), visto con LA MISMA cámara que usa la vía en apps/mobile/src/ui/RideScene.tsx (perspectiva 600,
 *  suelo inclinado 56° sobre su borde inferior): así calza exactamente con la calle. Corre dentro de un navegador (tools/bus-sprites.ts).
 *  Además de la imagen devuelve dónde ponerla en la escena. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BUS_DIMENSIONS, mixHex } from "@transmi/application";
import { GROUPS, articulatedBus, standardBus } from "../apps/web/src/map/bus-geometry";
import { paintMaterial } from "../apps/web/src/map/bus-models";

const D = 600, TILT = (56 * Math.PI) / 180;
/** Centro del carril derecho, dónde queda la cola y cuántas unidades de la escena mide un metro (el bus ocupa 66 a lo ancho). */
const LANE = 50, TAIL = 46, U = 66 / BUS_DIMENSIONS.width;

/** Punto del suelo (x a lo ancho, s hacia adelante, h de alto) → pantalla: x desde el centro, y hacia arriba desde el borde inferior. */
function project(x: number, s: number, h: number) {
  const y = s * Math.cos(TILT) + h * Math.sin(TILT), z = -s * Math.sin(TILT) + h * Math.cos(TILT), k = D / (D - z);
  return { x: x * k, y: y * k };
}

let renderer: THREE.WebGLRenderer | null = null;
function renderRear(color: string, long: boolean, ratio: number, front?: string) {
  const L = long ? BUS_DIMENSIONS.front + BUS_DIMENSIONS.gap + BUS_DIMENSIONS.rear : BUS_DIMENSIONS.std, nose = TAIL + L * U;
  // la caja que encierra al bus en pantalla, con margen para los espejos y la sombra
  const pts = [LANE - 48, LANE + 50].flatMap((x) => [TAIL - 18, nose + 14].flatMap((s) => [0, 3.4 * U].map((h) => project(x, s, h))));
  const left = Math.floor(Math.min(...pts.map((p) => p.x))), right = Math.ceil(Math.max(...pts.map((p) => p.x)));
  const bottom = Math.floor(Math.min(...pts.map((p) => p.y))), top = Math.ceil(Math.max(...pts.map((p) => p.y)));
  const width = right - left, height = top - bottom;

  const scene = new THREE.Scene(), sky = new THREE.HemisphereLight(0xffffff, 0x8a8f99, 1.9), sun = new THREE.DirectionalLight(0xffffff, 1.9);
  sky.position.set(0, 0, 1); sun.position.set(-0.35, -0.7, 1);      // el sol detrás de quien mira: la cara de atrás queda clara
  const bus = new THREE.Group(), parts = long ? articulatedBus() : standardBus();
  for (const g of GROUPS) {
    const geo = mergeGeometries(parts[g])!;
    const mat = g === "shade" ? new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })
      : g === "fixed" ? new THREE.MeshLambertMaterial({ vertexColors: true }) : paintMaterial(L / 2, false);
    geo.setAttribute("frontColor", new THREE.InstancedBufferAttribute(new Float32Array(front ? new THREE.Color(front).toArray() : [-1, -1, -1]), 3));
    const m = new THREE.InstancedMesh(geo, mat, 1);
    m.setMatrixAt(0, new THREE.Matrix4()); m.setColorAt(0, new THREE.Color(g === "body" ? color : g === "roof" ? mixHex(color, "#ffffff", 0.12) : "#ffffff"));
    m.frustumCulled = false; bus.add(m);
  }
  bus.scale.setScalar(U); bus.position.set(LANE, TAIL + (L * U) / 2, 0);
  scene.add(sky, sun, bus);

  // la cámara está a 600 del borde inferior de la escena, mirando el suelo a 56°; el recorte es justo la caja de la imagen
  const cam = new THREE.PerspectiveCamera(), n = 50, k = n / D;
  cam.up.set(0, Math.cos(TILT), Math.sin(TILT)); cam.position.set(0, -Math.sin(TILT) * D, Math.cos(TILT) * D); cam.lookAt(0, 0, 0);
  cam.projectionMatrix.makePerspective(left * k, right * k, top * k, bottom * k, n, 3000);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();

  renderer ??= new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setClearColor(0x000000, 0); renderer.setSize(width * ratio * 2, height * ratio * 2, false); renderer.render(scene, cam);
  // al doble y reducido: bordes más limpios
  const out = document.createElement("canvas"); out.width = width * ratio; out.height = height * ratio;
  const c = out.getContext("2d")!; c.imageSmoothingQuality = "high"; c.drawImage(renderer.domElement, 0, 0, out.width, out.height);
  return { png: out.toDataURL("image/png"), meta: { left, bottom, width, height, nose: Math.round(nose) } };
}
(window as unknown as { renderRear: typeof renderRear }).renderRear = renderRear;
