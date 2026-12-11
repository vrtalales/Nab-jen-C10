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

# Několik serverů Overpass – když jeden hlásí 502/504, zkusí se další.
OVERPASS_SERVERS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
# Česká republika rozdělená na 4 části (jihozápad, jihovýchod, severozápad, severovýchod),
# aby jeden dotaz nebyl moc velký.
BOXES = [
    (48.5, 12.0, 50.0, 15.3),   # jih a západ
    (48.5, 15.3, 50.0, 18.9),   # jih a východ
    (50.0, 12.0, 51.2, 15.3),   # sever a západ
    (50.0, 15.3, 51.2, 18.9),   # sever a východ
]
TAGS = '["amenity"~"^(restaurant|cafe|fast_food)$"]'


def query_for(box):
    s, w, n, e = box
    return f"""[out:json][timeout:600];
(
  node{TAGS}({s},{w},{n},{e});
);
out body;
"""

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
OUT = os.path.join(ROOT, "data", "food.json")


def fetch_box(box):
    """Stáhne jednu část ČR; zkouší servery, při chybě čeká a zkouší znovu."""
    import time
    body = urllib.parse.urlencode({"data": query_for(box)}).encode("utf-8")
    last = None
    for attempt in range(3):
        for url in OVERPASS_SERVERS:
            req = urllib.request.Request(url, data=body, headers={
                "Content-Type": "application/x-www-form-urlencoded",
                "User-Agent": "c10-charging-app-data-script/1.0",
            })
            try:
                with urllib.request.urlopen(req, timeout=660) as resp:
                    return json.loads(resp.read().decode("utf-8")).get("elements", [])
            except Exception as e:  # 502/504 nebo výpadek sítě
                last = e
                print(f"  {url.split('/')[2]} nefunguje ({e}), zkouším jiný server…")
        time.sleep(30 * (attempt + 1))
    raise SystemExit(f"Nepodařilo se stáhnout tuto část ČR: {last}. Zkus skript spustit za chvíli znovu.")


def main():
    print("Stahuji z Overpass po 4 částech (může to trvat 5–15 minut)…")
    seen = set()
    rows = []
    for i, box in enumerate(BOXES, 1):
        print(f"Část {i} z {len(BOXES)}…")
        for el in fetch_box(box):
            if el.get("type") != "node" or "lat" not in el or "lon" not in el or el["id"] in seen:
                continue
            seen.add(el["id"])
            tags = el.get("tags", {})
            rows.append([round(el["lon"], 6), round(el["lat"], 6), tags.get("name") or "", tags.get("amenity") or ""])

    if not rows:
        sys.exit("Nic nestaženo – zkontroluj připojení k internetu.")

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump({"at": date.today().isoformat(), "count": len(rows), "rows": rows}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Uloženo {len(rows)} míst do {OUT} ({os.path.getsize(OUT) // 1024} kB)")


if __name__ == "__main__":
    main()
