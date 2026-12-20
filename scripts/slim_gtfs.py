#!/usr/bin/env python3
"""Reduce el GTFS.zip de TransMilenio (~116 MB) a un zip liviano que la app puede cargar.

Conserva: todas las rutas, todos los viajes (solo columnas útiles), todas las paradas,
y para cada ruta y sentido un viaje representativo (el de la secuencia de paradas más común de su trazado
más usado) con su trazado y su secuencia de paradas.

Uso: python3 scripts/slim_gtfs.py GTFS.zip gtfs-lite.zip
"""
import csv, io, sys, zipfile
from collections import Counter

def rows(z, name):
    hit = [n for n in z.namelist() if n.split("/")[-1] == name]
    if not hit:
        return
    with z.open(hit[0]) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig", newline=""))

def writer(cols):
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(cols)
    return buf, w

def main(src, dst):
    zin = zipfile.ZipFile(src)
    out = {}

    cols = ["route_id", "route_short_name", "route_long_name", "route_desc", "route_type", "route_color", "agency_id"]
    buf, w = writer(cols)
    for r in rows(zin, "routes.txt"):
        w.writerow([r.get(c, "") for c in cols])
    out["routes.txt"] = buf

    cols = ["route_id", "trip_id", "trip_headsign", "direction_id", "shape_id"]
    buf, w = writer(cols)
    shape_count = Counter()
    trip_key = {}
    trip_rows = []
    for r in rows(zin, "trips.txt"):
        trip_rows.append([r.get(c, "") for c in cols])
        key = (r["route_id"], r.get("direction_id", ""), r.get("shape_id", ""))
        shape_count[key] += 1
        trip_key[r["trip_id"]] = key

    best = {}
    for (rid, d, sh), n in shape_count.items():
        cur = best.get((rid, d))
        if cur is None or n > cur[0]:
            best[(rid, d)] = (n, sh)
    best_keys = {(rid, d, v[1]) for (rid, d), v in best.items()}

    # El viaje representativo es uno con la secuencia de paradas MÁS COMÚN de ese trazado, no el primero del archivo: el primero a veces es
    # una variante (p. ej. el 8 hacia el norte del domingo, sin Héroes ni Calle 85) y entonces la app creía que la ruta se saltaba esas
    # paradas todos los días (43 de 1.059 rutas, dic-2026). La secuencia se resume en una huella que no depende del orden de las filas.
    M = (1 << 64) - 1
    sig = {}
    for r in rows(zin, "stop_times.txt"):
        t = r["trip_id"]
        if trip_key.get(t) in best_keys:
            sig[t] = (sig.get(t, 0) + hash((int(r["stop_sequence"]), r["stop_id"]))) & M
    pat = {}
    for t, h in sig.items():
        c = pat.setdefault(trip_key[t], {}).setdefault(h, [0, t])
        c[0] += 1
    rep_trips = {max(v.values(), key=lambda c: c[0])[1] for v in pat.values()}
    rep_shapes = {k[2] for k in pat if k[2]}
    # los representativos van primero: el lector de la app (también el de versiones ya publicadas) toma el primer viaje de cada trazado
    for row in trip_rows:
        if row[1] in rep_trips:
            w.writerow(row)
    for row in trip_rows:
        if row[1] not in rep_trips:
            w.writerow(row)
    del trip_rows
    out["trips.txt"] = buf

    cols = ["stop_id", "stop_code", "stop_name", "stop_desc", "stop_lat", "stop_lon"]
    buf, w = writer(cols)
    for r in rows(zin, "stops.txt"):
        w.writerow([r.get(c, "") for c in cols])
    out["stops.txt"] = buf

    cols = ["shape_id", "shape_pt_lat", "shape_pt_lon", "shape_pt_sequence"]
    buf, w = writer(cols)
    for r in rows(zin, "shapes.txt"):
        if r["shape_id"] in rep_shapes:
            w.writerow([r.get(c, "") for c in cols])
    out["shapes.txt"] = buf

    cols = ["trip_id", "stop_id", "stop_sequence"]
    buf, w = writer(cols)
    for r in rows(zin, "stop_times.txt"):
        if r["trip_id"] in rep_trips:
            w.writerow([r.get(c, "") for c in cols])
    out["stop_times.txt"] = buf

    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zo:
        for name, buf in out.items():
            zo.writestr(name, buf.getvalue())
    print({n: len(b.getvalue()) for n, b in out.items()})

if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
