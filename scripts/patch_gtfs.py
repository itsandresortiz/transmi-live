#!/usr/bin/env python3
"""Correcciones al GTFS.zip de TransMilenio ANTES de reducirlo (red, horarios y primeros/últimos viajes salen ya corregidos).

Recorridos que TransMilenio cambió pero solo publicó para algunos días: los viajes de la ruta vieja (con sus horas de salida y sus días)
pasan a seguir las paradas y el trazado de la ruta nueva. Se conservan su código y el de sus viajes, para que los buses en vivo que
TransMilenio siga reportando con la ruta vieja caigan sobre el recorrido nuevo.

Caso de origen (19-dic-2026, troncal Av. 68): el cartel oficial dice que desde el 19 de diciembre la F19 (lunes a sábado) y la C19
(lunes a viernes y sábado) van por la Cra. 68 y la Calle 26 y dejan de parar en Distrito Grafiti, CDS - Cra. 32, Ricaurte y De La Sabana,
pero el GTFS trae el recorrido nuevo solo para el sábado (rutas 14175 y 14193) y el viejo de lunes a viernes (14049 y 14050).

También los cierres temporales de vagones (STOP_CHANGES) y las rutas suspendidas unos días (SUSPENDED), que TransMilenio anuncia pero no trae
en el GTFS. Se corrigen aquí, antes de reducirlo, para que la red y las horas de paso digan lo mismo (si solo se cambia la red, el vagón
cerrado sigue mostrando horas programadas). El aviso para la gente va en TEMP_NOTICES (packages/infrastructure/src/gtfs/patches.ts).

Uso: python3 scripts/patch_gtfs.py GTFS.zip GTFS-corregido.zip
"""
import csv, io, statistics, sys, zipfile
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

# (ruta vieja, ruta nueva, hasta cuándo se aplica, por qué). Si TransMilenio ya corrigió (la vieja no existe o ya para igual), no hace nada.
# (2026-12-21) Vacía: TransMilenio ya publica la C19 (14193) y la F19 (14175) por la Av. 68 de lunes a sábado; las viejas 14049/14050 salieron
# del GTFS. Formato de cada entrada: (ruta vieja, ruta nueva, vigente hasta AAAA-MM-DD, por qué).
REROUTES = []

# Cierres temporales de vagones: (ruta, parada que deja de atender, parada que la reemplaza o None si solo se la salta, primer día, último día).
# Fechas AAAA-MM-DD de Bogotá, ambas incluidas; fuera de ellas no hacen nada. Una ruta con un código por sentido solo cambia en el que para ahí.
# Calle 53 - Universidad Manuela Beltrán, sentido norte-sur (cartel oficial, 28-dic-2026): 74430 = vagón 1, 74432 = vagón 2, 74434 = vagón 3.
STOP_CHANGES = [
    ("8", "74434", "74432", "2026-12-28", "2027-01-06"),
    ("J24", "74434", "74430", "2026-12-28", "2027-01-06"),
    ("K23", "74434", None, "2026-12-28", "2027-01-06"),
    ("H15", "74430", "74434", "2027-01-07", "2027-01-11"),
    ("H27", "74430", "74434", "2027-01-07", "2027-01-11"),
    ("H20", "74430", "74432", "2027-01-07", "2027-01-11"),
]

# Rutas que no salen unos días: (ruta, primer día, último día). Siguen en la red (se pueden buscar y ver), pero sin horario: las quita
# build_schedule.py. Mismo cartel: la B23-K23 no opera en temporada, aunque el GTFS la trae los sábados 2 y 9 de enero.
# Cartel «Una pequeña pausa y volvemos» (29-dic-2026): C73-J73, H76-J76 y B55-D55 (solo días hábiles) paran del 28 al 31-dic y del 4 al 8-ene.
# TransMilenio ya las quitó del GTFS; quedan aquí por si las vuelve a publicar antes de que salgan a la calle.
SUSPENDED = [("B23", "2026-12-28", "2027-01-09"), ("K23", "2026-12-28", "2027-01-09"),
             *((r, "2026-12-28", "2027-01-08") for r in ("C73", "J73", "H76", "J76", "B55", "D55"))]


def bogota_today():
    """El workflow corre en hora universal: de noche en Bogotá allá ya es el día siguiente."""
    return (datetime.now(timezone.utc) - timedelta(hours=5)).date().isoformat()


def suspended(today=None):
    """Nombres de las rutas que hoy no operan."""
    today = today or bogota_today()
    return {r for r, a, b in SUSPENDED if a <= today <= b}


def secs(t):
    h, m, s = t.split(":")
    return int(h) * 3600 + int(m) * 60 + int(s)


def hms(x):
    return f"{x // 3600:02d}:{x % 3600 // 60:02d}:{x % 60:02d}"


def read(z, name):
    hit = [n for n in z.namelist() if n.split("/")[-1] == name]
    if not hit: return None, []
    with z.open(hit[0]) as f:
        r = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", newline=""))
        return r.fieldnames, list(r)


def stream(z, name):
    """stop_times.txt pesa cientos de MB: se recorre fila por fila (sin cargarlo entero en memoria)."""
    hit = [n for n in z.namelist() if n.split("/")[-1] == name]
    with z.open(hit[0]) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", newline=""))


def main(src, dst, today=None):
    today = today or bogota_today()
    zin = zipfile.ZipFile(src)
    rt_cols, routes = read(zin, "routes.txt")
    route_ids = {r["route_id"] for r in routes}
    active = [(o, n, why) for o, n, until, why in REROUTES if today <= until and o in route_ids and n in route_ids]
    tr_cols, trips = read(zin, "trips.txt")
    short = {r["route_id"]: r["route_short_name"] for r in routes}
    known = {s["stop_id"] for s in read(zin, "stops.txt")[1]}
    changes = {(r, a): b for r, a, b, since, until in STOP_CHANGES if since <= today <= until and (b is None or b in known)}
    changed_routes, change_of, done = {r for r, _ in changes}, {}, Counter()
    for t in trips:
        if short.get(t["route_id"]) in changed_routes: change_of[t["trip_id"]] = short[t["route_id"]]
    if not active and not change_of:
        print("sin correcciones de recorrido vigentes")
        zin.close()
        if src != dst:
            import shutil; shutil.copyfile(src, dst)
        return

    old_of = {o: n for o, n, _ in active}
    trips_by_route = defaultdict(list)
    for t in trips: trips_by_route[t["route_id"]].append(t)
    times = defaultdict(list)
    want_new = {t["trip_id"] for n in old_of.values() for t in trips_by_route[n]}
    want_old = {t["trip_id"] for o in old_of for t in trips_by_route[o]}
    st_cols = None
    for r in stream(zin, "stop_times.txt"):
        st_cols = st_cols or list(r.keys())
        if not active: break
        if r["trip_id"] in want_new or r["trip_id"] in want_old: times[r["trip_id"]].append(r)

    # plantilla de la ruta nueva: el recorrido más común (paradas en orden), con el tiempo típico desde la salida a cada parada
    template = {}
    for o, n, why in active:
        pats = Counter()
        for t in trips_by_route[n]:
            rr = sorted(times[t["trip_id"]], key=lambda x: int(x["stop_sequence"]))
            if rr: pats[(tuple(x["stop_id"] for x in rr), t["shape_id"])] += 1
        if not pats: continue
        (stops, shape), _ = pats.most_common(1)[0]
        offs = []
        for t in trips_by_route[n]:
            rr = sorted(times[t["trip_id"]], key=lambda x: int(x["stop_sequence"]))
            if tuple(x["stop_id"] for x in rr) != stops: continue
            t0 = secs(rr[0]["arrival_time"])
            offs.append([secs(x["arrival_time"]) - t0 for x in rr])
        template[o] = (stops, shape, [round(statistics.median(c)) for c in zip(*offs)])
        print(f"{why}: {len(trips_by_route[o])} viajes de {o} pasan a las {len(stops)} paradas de {n}")

    # los viajes de la ruta vieja: mismas horas de salida y mismos días, paradas y trazado nuevos
    new_rows = []
    for o, (stops, shape, off) in template.items():
        for t in trips_by_route[o]:
            rr = sorted(times[t["trip_id"]], key=lambda x: int(x["stop_sequence"]))
            if not rr: continue
            t0 = secs(rr[0]["departure_time"] or rr[0]["arrival_time"])
            t["shape_id"] = shape
            for i, (s, d) in enumerate(zip(stops, off)):
                row = {c: "" for c in st_cols}
                row.update(trip_id=t["trip_id"], arrival_time=hms(t0 + d), departure_time=hms(t0 + d), stop_id=s, stop_sequence=str(i + 1))
                if "timepoint" in row: row["timepoint"] = "0"
                new_rows.append(row)
    drop = {t["trip_id"] for o in template for t in trips_by_route[o]}

    def moved(row):
        """Pasa la parada al vagón que la reemplaza; False si hoy la ruta se la salta."""
        key = (change_of.get(row["trip_id"]), row["stop_id"])
        if key not in changes: return True
        done[key] += 1
        if changes[key] is None: return False
        row["stop_id"] = changes[key]
        return True

    def csv_bytes(cols, rows):
        buf = io.StringIO(); w = csv.DictWriter(buf, fieldnames=cols, lineterminator="\n", extrasaction="ignore")
        w.writeheader(); w.writerows(rows)
        return buf.getvalue().encode("utf-8")

    tmp = dst + ".tmp"
    with zipfile.ZipFile(tmp, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            base = info.filename.split("/")[-1]
            if base == "trips.txt": zout.writestr(info.filename, csv_bytes(tr_cols, trips))
            elif base == "stop_times.txt":
                with zout.open(info.filename, "w", force_zip64=True) as raw:
                    f = io.TextIOWrapper(raw, encoding="utf-8", newline="")
                    w = csv.DictWriter(f, fieldnames=st_cols, lineterminator="\n", extrasaction="ignore")
                    w.writeheader()
                    for r in stream(zin, "stop_times.txt"):
                        if r["trip_id"] not in drop and moved(r): w.writerow(r)
                    w.writerows(r for r in new_rows if moved(r))
                    f.flush(); f.detach()
            else: zout.writestr(info, zin.read(info))
    zin.close()
    for (r, a), b in changes.items(): print(f"cambio temporal: {r} {a} → {b or 'se la salta'}: {done[(r, a)]} pasadas")
    import os; os.replace(tmp, dst)


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
