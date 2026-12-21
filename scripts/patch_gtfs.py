#!/usr/bin/env python3
"""Correcciones al GTFS.zip de TransMilenio ANTES de reducirlo (red, horarios y primeros/últimos viajes salen ya corregidos).

Recorridos que TransMilenio cambió pero solo publicó para algunos días: los viajes de la ruta vieja (con sus horas de salida y sus días)
pasan a seguir las paradas y el trazado de la ruta nueva. Se conservan su código y el de sus viajes, para que los buses en vivo que
TransMilenio siga reportando con la ruta vieja caigan sobre el recorrido nuevo.

Caso de origen (19-dic-2026, troncal Av. 68): el cartel oficial dice que desde el 19 de diciembre la F19 (lunes a sábado) y la C19
(lunes a viernes y sábado) van por la Cra. 68 y la Calle 26 y dejan de parar en Distrito Grafiti, CDS - Cra. 32, Ricaurte y De La Sabana,
pero el GTFS trae el recorrido nuevo solo para el sábado (rutas 14175 y 14193) y el viejo de lunes a viernes (14049 y 14050).

Uso: python3 scripts/patch_gtfs.py GTFS.zip GTFS-corregido.zip
"""
import csv, io, statistics, sys, zipfile
from collections import Counter, defaultdict
from datetime import date

# (ruta vieja, ruta nueva, hasta cuándo se aplica, por qué). Si TransMilenio ya corrigió (la vieja no existe o ya para igual), no hace nada.
# (2026-12-21) Vacía: TransMilenio ya publica la C19 (14193) y la F19 (14175) por la Av. 68 de lunes a sábado; las viejas 14049/14050 salieron
# del GTFS. Formato de cada entrada: (ruta vieja, ruta nueva, vigente hasta AAAA-MM-DD, por qué).
REROUTES = []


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
    today = today or date.today().isoformat()
    zin = zipfile.ZipFile(src)
    rt_cols, routes = read(zin, "routes.txt")
    route_ids = {r["route_id"] for r in routes}
    active = [(o, n, why) for o, n, until, why in REROUTES if today <= until and o in route_ids and n in route_ids]
    tr_cols, trips = read(zin, "trips.txt")
    if not active:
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
                        if r["trip_id"] not in drop: w.writerow(r)
                    w.writerows(new_rows)
                    f.flush(); f.detach()
            else: zout.writestr(info, zin.read(info))
    zin.close()
    import os; os.replace(tmp, dst)


if __name__ == "__main__":
    if len(sys.argv) != 3: sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
