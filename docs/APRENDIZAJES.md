# Qué aprende TransMi LIVE y en qué estado está

<!-- Se genera con `npx tsx tools/learning-registry.ts`. No editar a mano: cambiar tools/learning-registry.ts. -->

TransMi LIVE no solo consulta los datos de TransMilenio: construye conocimiento propio viendo cómo se mueve la ciudad. Este registro separa lo que ya se usa de lo que todavía se está probando.

## Política para todo aprendizaje nuevo

1. **Recopilar** datos, sin cambiar nada de lo que ve el usuario.
2. **Experimentar** aparte, sobre lo guardado.
3. **Validar** con datos que no se usaron para aprender: precisión medida, nivel de confianza y que mejore lo que la app ya hace.
4. **Pedir el sí del dueño**, con los resultados a la vista.
5. Solo entonces se **activa**.

Juntar cierta cantidad de datos abre una revisión; nunca activa nada. El registro es la llave: si aquí no dice «activo», o queda algo de su lista sin comprobar, se publica apagado y la app no lo usa.

Los que ya estaban activos antes de esta política (tiempos reales entre paradas, corrección de segundos por franja) siguen encendidos, con la evidencia que tenían.

**Observado** = se midió en la calle · **Calculado** = una cuenta sobre lo observado · **Inferido** = se deduce algo que nadie midió.

## Activos

Cambian lo que ve el usuario.

### Tiempos reales entre paradas (observado)

Cuánto tardan de verdad los buses en cada tramo, por tipo de día y franja (`hop-stats`).

- **Efecto:** Llegadas, «Cómo llegar», «Voy en este bus» y el avance de los buses en el mapa.
- **Evidencia:** ≈27.000 llegadas en hora pico (2026-11-17): el error típico bajó de 90/122/178 s a 51/63/100 s a 1/2/3 paradas. Avance en el mapa (2026-11-24, 130.606 comparaciones): de 182 m a 118 m.
- **Aprobado:** Anterior al registro: se encendió el 2026-11-17 con su medida
- **Vigilar:** Volver a medir por franja; en pico de la tarde quedaba un adelanto de 29 s.
- **Dónde se enciende o apaga:** `profile.json.gz` → `use`

### Corrección de segundos por franja (calculado)

Segundos que se suman a la próxima parada y a las demás para quitar el adelanto medido.

- **Efecto:** Llegadas.
- **Evidencia:** Medida en las cinco franjas entre el 2026-11-27 y el 2026-12-22 (madrugada: 31.471 pronósticos, sesgo 0/−3/−1 s).
- **Aprobado:** Anterior al registro: se ajustó con cada medida, la última el 2026-12-22
- **Vigilar:** Volver a medir si cambian los horarios. Se apaga junto con los tiempos por tramo.
- **Dónde se enciende o apaga:** `HOP_SPLIT_NEXT` y `HOP_SPLIT_LATER` en `tools/hopstats.ts`

## En prueba

Se miden o se guardan. No cambian lo que ve el usuario.

### Orden de paradas aprendido (observado)

Si los buses muestran, varios días, un orden distinto al oficial, se propone corregir la ruta.

- **Efecto:** Ninguno por sí solo: cada corrección espera el sí del dueño, una por una. Las aprobadas cambian las paradas de esa ruta.
- **Evidencia:** 3 semanas de buses (2026-12-16): no contradicen el dato oficial en ninguna ruta, ni con umbrales flojos. Aún no se ha visto una corrección real.
- **Falta:** Estuvo activo del 2026-12-16 al 2026-12-26 sin corregir nada; el dueño pidió que cada corrección espere su sí. Al aparecer una se abre un aviso en GitHub; se revisa en la calle o con la información oficial.
- **Dónde se enciende o apaga:** `APPROVED_STOP_FIXES` en `tools/learning-registry.ts`, una línea por corrección

### Trasbordos de los usuarios (observado)

Segundos caminando y lado de salida, anónimos, de quienes aceptan compartir.

- **Efecto:** Ninguno: se siguen recibiendo y guardando, pero el lado y los minutos que ve el usuario salen solo del plano de la estación. Activo, cambiaría «Sal a la izquierda/derecha» y los minutos del trasbordo.
- **Evidencia:** Sin validar en la calle: el GPS dentro de una estación puede fallar 20–30 m. Estuvo activo del 2026-12-22 al 2026-12-26 sin llegar a cambiar nada (0 trasbordos publicados en la red); el dueño lo pasó a prueba.
- **Falta:** Todo lo de la lista y el sí del dueño. Con 5 viajes en un trasbordo empieza la primera revisión; no lo activa. Límites de los datos: no llevan hora ni persona, así que no se puede separar hora pico de valle, ni saber si 5 viajes son de la misma persona (pedir días distintos).
- **Antes de activarlo:**
  - [ ] Validar uno por uno los primeros trasbordos registrados.
  - [ ] Comprobar en la estación que la izquierda y la derecha son las correctas.
  - [ ] Verificar que los segundos caminando son razonables frente a la distancia y a una medida con reloj.
  - [ ] Evaluar con viajes de días que no se usaron para aprender, contra lo que la app ya dice sin aprender.
  - [ ] Comprobar que funciona en varias estaciones (vagones seguidos, puente, portales) y condiciones (entre semana y fin de semana).
  - [ ] Tener la precisión medida (aciertos del lado, error en segundos) y un nivel de confianza por trasbordo.
- **Dónde se enciende o apaga:** `tools/network-dto.ts` (no entran a la red si no está activo)

### Espera en semáforos medidos a mano (inferido)

El ciclo de los semáforos medidos con el cronómetro, comparado con los buses que se detienen y arrancan ahí.

- **Efecto:** Sumaría la espera en rojo a las llegadas.
- **Evidencia:** 5 semáforos medidos y ninguno confirmado por los buses. En la Cra. 102B Bis con Calle 145, 68 % de los detenidos caen en el rojo y por azar sería 61 %.
- **Falta:** Que los buses lo confirmen, medir que las llegadas mejoran en días no vistos, y el sí del dueño. Antes del 2026-12-26 se encendía solo al confirmarse; ya no.
- **Dónde se enciende o apaga:** `aprendizaje.json` → `use`

### Color del semáforo ahora (inferido)

El color que debería tener un semáforo medido, según su ciclo.

- **Efecto:** Se ve solo en el modo de pruebas del dueño.
- **Evidencia:** Coincidió con la calle en un cruce (inicio del rojo a ≤0,7 s, 2026-11-17).
- **Falta:** No es para el público: alguien podría guiarse por la app para cruzar.

### Llegada y salida real en cada parada (calculado)

A qué hora llegó y salió cada bus de cada parada según su GPS, con su margen de error.

- **Efecto:** Ninguno: solo se guarda.
- **Evidencia:** Grabando desde el 2026-12-26; falta auditar el primer día completo.
- **Falta:** 30 días buenos antes de construir algo encima.

### Retraso oficial guardado (observado)

Cada valor de retraso que informa TransMilenio y cuándo.

- **Efecto:** La ficha del bus dice «Salió N min tarde» directo del dato oficial; nada se aprende ni se calcula con él.
- **Evidencia:** Sábado 2026-12-26: solo describe la salida; a mitad del viaje difiere 543 s de lo observado.
- **Falta:** Repetir la medida un día laboral.

## Hipótesis

Ideas por comprobar. No hay nada funcionando.

### Aprender el ciclo de los semáforos con los buses (inferido)

Que los buses detenidos bastan para saber el ciclo de un semáforo que nadie ha medido.

- **Qué cambiaría:** Llegadas y explicación de demoras.
- **Evidencia:** Solo una simulación: 1–5 semanas por franja si el ciclo es fijo; ~290 de 1.526 cruces tienen 20 observaciones por hora.
- **Falta:** Piloto en 10 cruces medidos por el dueño, tras 30 días buenos de historial.

### Cuánto recupera o pierde un bus (inferido)

Que el ritmo de un bus frente a lo normal de su ruta, tramo y franja anuncia cómo va a seguir.

- **Qué cambiaría:** Llegadas de ese bus.
- **Evidencia:** Primer indicio en contra (sábado 2026-12-26): el ritmo reciente casi no predice el siguiente (correlación 0,12–0,19; menos de 3 % de mejora). Solo 61 viajes comparables.
- **Falta:** Evaluarlo con 30 días buenos.

### Ver buses que solo reportan los usuarios (observado)

Que las posiciones compartidas por quienes van en el bus completan las que TransMilenio no envía.

- **Qué cambiaría:** Buses de más en el mapa.
- **Evidencia:** Construido y nunca encendido.
- **Falta:** Decisión del dueño (la pospuso el 2026-12-21).
- **Dónde se enciende o apaga:** `shareLive` y `sharedRidesUrl` en la configuración de cada app

### Efecto de la lluvia, cierres y eventos (inferido)

Que la ciudad se mueve distinto, de forma predecible, en esos días.

- **Qué cambiaría:** Llegadas y avisos.
- **Evidencia:** Ninguna todavía.
- **Falta:** Encontrar una fuente abierta de lluvia y eventos.

## Descartados

Se midieron y no sirvieron. Se anotan para no repetirlos.

### Huellas de semáforos no medidos (inferido)

En qué parte de una vuelta de 90 o 120 s se amontonan los buses detenidos.

- **Qué hacía:** Sumaba esperas a las llegadas.
- **Evidencia:** Medidas en hora valle (2026-11-27): no mejoran las llegadas.
- **Nota:** Solo volver a abrir si en hora pico mejoran. El archivo se sigue publicando apagado, y el informe de cruces de la web las muestra como estimación.
- **Dónde se enciende o apaga:** `huellas.json` → `use`

### Tiempos aprendidos en cada teléfono (observado)

Cada teléfono aprendía por su cuenta cuánto tarda cada ruta.

- **Qué hacía:** Llegadas.
- **Evidencia:** 2026-11-11: dos teléfonos mostraban tiempos distintos (125 s de diferencia típica) y erraba más que el valor fijo.
- **Nota:** Reemplazado por los tiempos entre paradas, iguales para todos.
- **Dónde se enciende o apaga:** `TravelTimes.apply`

## Correcciones de paradas aprobadas

Ninguna.

## Supuestos en uso sin medir

Números que la app ya usa y nadie ha comprobado. No son aprendizajes; se listan para no tomarlos por hechos.

| Supuesto | Dónde | Cómo comprobarlo |
| --- | --- | --- |
| Un bus tarda 2 min en dar la vuelta en la cabecera y salir por la ruta de regreso. | `TURNAROUND_S` · llegadas en portales y primeras paradas | Con el historial de pasos: última llegada de una ruta contra la salida del mismo bus en la siguiente. |
| El lado de salida («a la izquierda/derecha») se deduce de la posición de los vagones. | `exitTurn` · trasbordos | Comprobarlo en estaciones reales o con los trasbordos compartidos. |
| Las cabinas del TransMiCable se mueven según la frecuencia oficial, no por GPS. | `cable.ts` · mapa | No hay datos en vivo del cable; se muestran como frecuencia. |
