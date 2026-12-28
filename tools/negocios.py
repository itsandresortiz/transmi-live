#!/usr/bin/env python3
"""Negocios y sitios de Bogotá de Overture Maps (datos abiertos, licencias CDLA-Permissive 2.0 y Apache 2.0; aportes de Meta, Microsoft,
Foursquare y otros) para el buscador de destinos. El archivo del mundo pesa ~13 GB: solo se leen los pedazos que tocan Bogotá (~65 MB).
Deja una lista cruda que limpia y une `tools/lugares.ts`.

Uso: python3 tools/negocios.py <salida.json>     (necesita `pip install pyarrow requests`)
"""
import io, json, re, sys, time
from concurrent.futures import ThreadPoolExecutor

import pyarrow.parquet as pq
import requests

BASE = "https://overturemaps-us-west-2.s3.amazonaws.com/"
W, S, E, N = -74.25, 4.45, -73.98, 4.85      # Bogotá y Soacha
COLS = ["bbox", "names", "basic_category", "confidence", "addresses", "operating_status"]


def get(url, **kw):
    err = None
    for k in range(5):
        if k: time.sleep(2 ** k)
        try:
            r = requests.get(url, timeout=60, **kw)
            r.raise_for_status()
            return r
        except requests.RequestException as e: err = e
    raise SystemExit(f"no se pudo bajar: {err}")


class Remote(io.RawIOBase):
    """Un archivo remoto que se lee por pedazos."""
    def __init__(self, key, size): self.url, self.size, self.pos = BASE + key, size, 0
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off + (0, self.pos, self.size)[whence]
        return self.pos
    def read(self, n=-1):
        if n < 0: n = self.size - self.pos
        if n <= 0: return b""
        b = get(self.url, headers={"Range": f"bytes={self.pos}-{self.pos + n - 1}"}).content
        self.pos += len(b)
        return b


def read_file(item):
    f = pq.ParquetFile(Remote(*item), pre_buffer=True)
    m = f.metadata
    col = {m.row_group(0).column(j).path_in_schema: j for j in range(m.num_columns)}
    out = []
    for i in range(m.num_row_groups):
        st = lambda n: m.row_group(i).column(col[n]).statistics
        if st("bbox.xmin").min > E or st("bbox.xmax").max < W or st("bbox.ymin").min > N or st("bbox.ymax").max < S: continue
        for r in f.read_row_group(i, columns=COLS).to_pylist():
            b, name = r["bbox"], (r["names"] or {}).get("primary")
            if not name or not (W <= b["xmin"] <= E and S <= b["ymin"] <= N): continue
            if (r["operating_status"] or "open") != "open": continue
            addr = ((r["addresses"] or [{}])[0] or {}).get("freeform") or ""
            out.append([name, r["basic_category"] or "", round(b["xmin"], 6), round(b["ymin"], 6), round(r["confidence"] or 0, 3), addr])
    return out


def main(dst):
    rel = sorted(re.findall(r"<Prefix>(release/\d{4}-\d\d-\d\d\.\d+/)</Prefix>", get(f"{BASE}?list-type=2&prefix=release/&delimiter=/").text))[-1]
    x = get(f"{BASE}?list-type=2&prefix={rel}theme=places/type=place/").text
    files = list(zip(re.findall(r"<Key>([^<]+)", x), map(int, re.findall(r"<Size>(\d+)", x))))
    with ThreadPoolExecutor(6) as pool: rows = [r for part in pool.map(read_file, files) for r in part]
    if len(rows) < 50_000: raise SystemExit(f"muy pocos sitios ({len(rows)}): no se publica")
    with open(dst, "w") as f: json.dump({"version": rel.split("/")[1], "l": rows}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(rows)} sitios de Overture {rel}")


if __name__ == "__main__":
    if len(sys.argv) != 2: sys.exit(__doc__)
    main(sys.argv[1])
