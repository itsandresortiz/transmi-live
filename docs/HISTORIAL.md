# Historial de buses: formato, versiones y cómo recuperarlo

Desde el 26 de diciembre de 2026 TransMi LIVE guarda a qué hora pasó cada bus por cada parada. Este documento basta para leer esos datos sin
el código del proyecto y para llevarlos a otro sitio.

**No son datos oficiales.** TransMilenio publica dónde está cada bus cada 30–60 s; las horas de llegada y salida se calculan entre esos puntos.
El único dato oficial es el retraso, tal como lo informaba TransMilenio en ese momento.

## Cómo saber si un día quedó bien
- **Cuadro de control:** GitHub → Releases → borrador `historia-AAAA-MM`. Una fila por día: ✅ bueno, o ⚠️ con el motivo.
- **Si algo falla llega un aviso:** el proceso «Vigilancia de datos» revisa cada 30 min y abre un issue `salud-datos`.

| Estado | Significa |
| --- | --- |
| bueno | Todo cuadra y faltan como mucho 10 min de datos entre 4 a. m. y 11 p. m. |
| con huecos | Faltan entre 10 y 60 min |
| incompleto | Falta más de una hora |
| revisar | Algo no cuadra: pasos perdidos, repetidos (más de 1 por mil), horas imposibles o un resumen distinto de sus pasos. Los parciales se conservan |

## Dónde está
Archivos adjuntos a un borrador de versión por mes. Un borrador solo lo ve quien puede escribir en el repositorio: **no publicarlo ni borrarlo**.
El «día» va de 3 a. m. a 3 a. m. de Bogotá (UTC−5). Todas las horas van en segundos desde 1970 (UTC). Todo es JSON comprimido con gzip.

| Archivo | Contenido | Se conserva |
| --- | --- | --- |
| `pasos-DIA.jsonl.gz` | **El dato principal**: los viajes con sus pasos | siempre |
| `resumen-DIA.json.gz` | Por recorrido y hora (se puede recalcular con `pasos`) | siempre |
| `calidad-DIA.json.gz` | Control del día (se puede recalcular) | siempre |
| `avisos-DIA.json.gz` | Avisos de TransMilenio, con primera y última vez vistos | siempre |
| `red-DIA-huella.json.gz` | Rutas, paradas y trazados, cuando cambian | siempre |
| `horario-DIA-huella.json.gz` | Horarios programados, cuando cambian | siempre |
| `puntos-DIA.jsonl.gz` | **Las observaciones originales** de todos los buses, sin interpretar | 400 días |
| `semaforos-DIA-huella.json.gz` | Dónde está cada semáforo (datos abiertos de Movilidad y OpenStreetMap), cuando cambia | siempre |
| `p-…`, `t-…` | Parciales de 30 min de `pasos` y `puntos`; se borran al cerrar bien el día | horas |
| `turno.json.gz` | Por dónde iba cada bus al cambiar de proceso | se reescribe |

## `pasos-DIA.jsonl.gz`
**Primera línea, encabezado:** `v` (versión), `day`, `from`/`to`, `quality` (cuentas de la grabación), `parts` (cada pedazo grabado: `from`, `to`,
`quality`, `resumed` = buses que siguió del turno anterior, `silences` = ratos sin datos nuevos de TransMilenio), `removed` (repetidos que se
quitaron al unir), `shapes` (clave de recorrido → códigos de sus paradas, en orden) y `alerts`.

**Las demás, un viaje por línea:** `{"b": bus, "k": recorrido, "v": viaje, "t": hora base, "p": [...]}`
- `k` = `ruta|sentido|trazado`. Si las paradas de una ruta cambiaron a mitad del día, la segunda lista termina en `@2`.
- `p` va de a seis números por paso:

| # | Dato | |
| --- | --- | --- |
| 1 | parada | lugar en `shapes[k]`, desde 0 |
| 2 | llegada | segundos desde la referencia, o `null` si no se vio llegar |
| 3 | estancia | segundos en la zona de la parada (±30 m), o `null` en la última parada |
| 4 | margen | segundos entre los dos reportes usados: el error máximo |
| 5 | quieto | segundos que de verdad se le vio detenido allí |
| 6 | retraso oficial | segundos (negativo = adelantado), o `null` |

La referencia del primer paso es `t`; la de cada paso siguiente, la salida del anterior (o su llegada, si no hay salida). Leerlo en Python:

```python
import gzip, json

def leer(archivo):
    with gzip.open(archivo, "rt") as f:
        shapes = json.loads(next(f))["shapes"]
        for linea in f:
            x = json.loads(linea)
            ref = x["t"]
            for j in range(0, len(x["p"]), 6):
                i, a, d, margen, quieto, retraso = x["p"][j:j + 6]
                llega = None if a is None else ref + a
                sale = None if d is None else (ref if llega is None else llega) + d
                ref = sale if sale is not None else llega
                yield x["b"], x["k"], shapes[x["k"]][i], llega, sale, margen, quieto, retraso
```

## Los demás
- **`resumen`**: `hours["ruta|sentido|trazado|hora"]` con `n` pasos, `buses`, `every`/`every90` (cada cuánto pasa: mediana y peor 10 %, s),
  `intervals`, `bunched` (buses pegados), `holes` (esperas de más del doble de lo normal), `late` (retraso oficial: mejor 10 %, mediana y peor 10 %),
  `lateN`, y `real`/`planned` (segundos reales y programados de los mismos tramos).
- **`calidad`**: `verdict`, `reasons`, `buses`, `passes`, `journeys` (`full` ≥ 90 % de sus paradas, `half` ≥ 50 %, `short`), `busesFull` (%),
  `duplicates`, `overlaps` (un bus en dos viajes a la vez), `inconsistent`, `both`/`noArrival`/`noDeparture`, `gap` (margen), `delay` (%),
  `hours` (lo mismo hora a hora), `holes`, `missing` (s), `lost`, `summaryOff` y `bytes` por archivo.

## `puntos-DIA.jsonl.gz`: lo observado, sin interpretar
Todo lo demás se puede volver a calcular con este archivo y la `red` de esa fecha. Incluye lo que el cálculo de los pasos descarta (desvíos,
saltos, buses sin ruta conocida).

**Encabezado:** `v`, `source` (de dónde salió), `algo` (versión del cálculo de los pasos ese día), `day`, `from`, `to`, `batches` (de cada lote:
hora en que TransMilenio lo armó y hora en que lo recibimos) y `fleet` (bus → código visible del bus; las placas no se guardan).

**Cada línea**, un rato de un bus en un mismo viaje:

| Campo | Qué es |
| --- | --- |
| `b`, `r`, `v` | bus, ruta y viaje, tal como los informa TransMilenio |
| `h` | hora programada de salida del viaje («04:55:00») |
| `t`, `y`, `x` | primera observación: hora **original del bus**, latitud y longitud × 100.000 |
| `p` | de a tres: segundos, y cambio de latitud y de longitud (× 100.000; 1 ≈ 1,1 m) desde la observación anterior |
| `q` | de a tres: desde qué observación (0 = la primera), última parada informada y su número de orden (−1 si no venía) |

Observado y calculado no se mezclan:

| Variable | ¿Observada? | Cómo se obtiene |
| --- | --- | --- |
| Hora, posición, ruta, viaje, última parada | Sí | Directo del archivo |
| Metros sobre el recorrido, distancia al recorrido | No | Proyectar el punto sobre el trazado de `red` |
| Velocidad, dirección, frenadas | No | Diferencia entre observaciones (cada ~30 s: es un promedio, no la velocidad del instante) |
| Cruce cercano | No | `semaforos` y calles de esa fecha |
| Precisión del GPS | **No existe** | TransMilenio no la informa; la distancia al recorrido da una idea |

## Versiones
Cada archivo dice su versión en `v`. Un cambio que obligue a leer distinto sube el número y se anota aquí; los archivos viejos no se reescriben.

| Versión | Desde | Cambio |
| --- | --- | --- |
| 1 | 2026-12-26 | Primera. Solo en los parciales de esa madrugada; sus `puntos` traen metros sobre el recorrido (`k`, `s`) en vez del lugar |
| 2 | 2026-12-26 | Encabezado con `parts` y `removed`, recorridos `@2` y archivo `calidad`. `puntos` pasa a guardar la observación original. Los pasos se leen igual que en la 1 |

**Versión del cálculo** (`algo`, en `pasos` y `puntos`): 1 = zona de ±30 m e interpolación entre reportes (`PASSES_ALGO` en `stop-passes.ts`).

## Sacar una copia o mudarse a otro almacenamiento
Con una llave de GitHub que tenga permiso de escritura en el repositorio (sin él no se ven los borradores), puesta en `GITHUB_TOKEN`:

```bash
npx tsx tools/historia.ts descargar ~/historial-transmi
```

```bash
npx tsx tools/historia.ts verificar ~/historial-transmi
```

- `descargar` baja todos los meses (o uno: `… ~/historial-transmi 2026-12`), comprueba la huella SHA-256 de cada archivo y escribe `indice.json`.
  Se puede repetir: solo baja lo nuevo. `verificar` revisa la copia sin internet.
- También se pueden bajar a mano desde el borrador, en la página del repositorio.
- **Para mudarse:** copiar esa carpeta al sitio nuevo (cualquier almacén de archivos sirve), pasar allí `verificar`, y cambiar solo
  `tools/historia-store.ts`, que es la única pieza que sabe de GitHub (buscar, leer, guardar y borrar archivos).
- **Sin copia aparte, GitHub es el único lugar donde vive la historia.** Conviene bajar una copia al mes.
