#!/usr/bin/env python3
"""Převod registru veřejných dobíjecích stanic MPO (XLSX) na data/stations.json.

Použití:  python3 scripts/mpo_to_json.py data/Seznam_verDS_RRRR_MM_DD_v00.xlsx data/stations.json
Vyžaduje: pip install openpyxl

Formát výstupu: {"at": "31. 8. 2026", "rows": [[ulice, obec, provozovatel, ccs_kw, ac_kw,
  ac_bez_kabelu (1 = jen zásuvka, 0 = kabel u stojanu, -1 = bez AC), lon, lat, provozni_doba], ...]}
"""
import json, re, sys
import openpyxl

def num(v):
    if isinstance(v, (int, float)):
        return float(v)
    m = re.findall(r"\d+[.,]\d+|\d+", str(v or ""))
    return float(m[0].replace(",", ".")) if m else 0.0

def main(src, dst):
    ws = openpyxl.load_workbook(src, read_only=True, data_only=True).worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    hi = next(i for i, r in enumerate(rows) if str(r[6] or "").upper().startswith("LAT"))
    m = re.search(r"k\s*(\d{1,2}\.\s*\d{1,2}\.\s*\d{4})", str(rows[0][1] or ""))
    out = []
    for r in rows[hi + 1:]:
        if str(r[1] or "").startswith("2. "):  # sekce 2 = stanice pro těžká vozidla
            break
        la, lo = num(r[6]), num(r[7])
        if 12 <= la <= 19.5 and 48 <= lo <= 51.5:
            la, lo = lo, la
        if not (48.4 <= la <= 51.2 and 11.8 <= lo <= 19.1):
            continue
        dc = ac = 0.0
        cab = None
        for k in range(3):  # až 3 konektory po 5 sloupcích od sloupce M
            t, kw, st, c = r[12 + 5 * k], r[13 + 5 * k], r[14 + 5 * k], r[15 + 5 * k]
            if not t:
                continue
            t, st, c, kw = str(t).strip().upper(), str(st or "").upper(), str(c or "").lower(), num(kw)
            if t in ("DC", "UFC") and "CCS" in st:
                dc = max(dc, kw)
            if t == "AC" and "TYP" in st:
                ac = max(ac, kw)
                cab = bool(cab) or ("kabel" in c)
        if not dc and not ac:
            continue
        h = str(r[5] or "").strip()
        if h.replace(" ", "").lower() in ("24/7", "nonstop", ""):
            h = ""
        out.append([str(r[1] or "").strip(), str(r[4] or "").strip(), str(r[9] or "").strip(),
                    round(dc), round(ac, 1), (0 if cab else 1) if ac else -1,
                    round(lo, 5), round(la, 5), h[:40]])
    json.dump({"at": m.group(1) if m else "", "rows": out}, open(dst, "w", encoding="utf-8"),
              ensure_ascii=False, separators=(",", ":"))
    print(f"{len(out)} stanic, z toho {sum(1 for o in out if o[3])} s DC CCS -> {dst}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
