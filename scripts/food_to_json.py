#!/usr/bin/env python3
"""
Stáhne restaurace, kavárny a rychlé občerstvení v ČR z OpenStreetMap (služba Overpass)
a uloží je do data/food.json. Aplikace pak u každé nabíječky ukáže, co je v okolí.

Spuštění (jednou, a pak třeba jednou za měsíc):
    python3 scripts/food_to_json.py

Výsledek: data/food.json  ->  {"at": "YYYY-MM-DD", "count": N, "rows": [[lon, lat, "název", "typ"], ...]}
"""
import json
import os
import sys
import urllib.parse
import urllib.request
from datetime import date

OVERPASS = "https://overpass-api.de/api/interpreter"
QUERY = """
[out:json][timeout:900];
area["ISO3166-1"="CZ"][admin_level=2]->.cz;
(
  node["amenity"~"^(restaurant|cafe|fast_food)$"](area.cz);
);
out body;
"""

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "data", "food.json")


def main():
    print("Stahuji z Overpass (může to trvat několik minut)…")
    body = urllib.parse.urlencode({"data": QUERY}).encode("utf-8")
    req = urllib.request.Request(OVERPASS, data=body, headers={
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "c10-charging-app-data-script/1.0",
    })
    with urllib.request.urlopen(req, timeout=960) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    rows = []
    for el in data.get("elements", []):
        if el.get("type") != "node" or "lat" not in el or "lon" not in el:
            continue
        tags = el.get("tags", {})
        name = tags.get("name") or ""
        kind = tags.get("amenity") or ""
        rows.append([round(el["lon"], 6), round(el["lat"], 6), name, kind])

    if not rows:
        sys.exit("Nic nestaženo – zkontroluj připojení k internetu.")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"at": date.today().isoformat(), "count": len(rows), "rows": rows}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Uloženo {len(rows)} míst do {OUT} ({os.path.getsize(OUT) // 1024} kB)")


if __name__ == "__main__":
    main()
