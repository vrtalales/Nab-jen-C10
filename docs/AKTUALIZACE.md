# Měsíční aktualizace aplikace

Cíl: aby data o nabíječkách a cenách odpovídala realitě. Dělá se jednou měsíčně, trvá asi 30 minut.

## 1. Nabíječky (registr MPO)
1. Na stránkách ministerstva průmyslu a obchodu najdi aktuální seznam veřejných dobíjecích stanic (XLSX).
2. Ulož ho do složky `data/`, např. `data/Seznam_verDS_RRRR_MM_DD_v00.xlsx`.
3. Převeď ho na JSON:
   ```
   pip install openpyxl
   python3 scripts/mpo_to_json.py data/Seznam_verDS_RRRR_MM_DD_v00.xlsx data/stations.json
   ```
4. V aplikaci zkontroluj, že se v hlavičce ukazuje nové datum a počet stanic.

## 2. Ceny (js/config.js)
Ceny jsou v `js/config.js` u jednotlivých aplikací (klíče `prices`). Ceny ověř u provozovatele:
- **PRE:** aplikace PRE nebo jejich web (ceník pro rychlonabíjení).
- **E.ON Drive:** ceník na webu E.ON Drive.
- **ČEZ:** ceník futuřego / ČEZ rychlonabíjení.
- **Ionity, Shell, MOL, Orlen:** web provozovatele nebo wattbox.cz.

Změněné hodnoty zapiš do `config.js` a do řádku `priceValidity` nahoře (datum ověření).

## 3. Stav nabíječek (nabije / nenabije)
- Ověřené stanice z aplikace (tlačítka Nabilo / Nenabilo) exportuj v záložce **Více → Zpětná vazba** (JSON).
- Soubor pošli do chatu. Podle něj doplníme pravidla v `config.js` (`knownStations`, `compatRules`).

## 4. Nasazení
1. `node --test tests/core.test.js` (musí projít 13 testů).
2. V `sw.js` zvedni verzi (`c10-vNN`), aby se telefony aktualizovaly.
3. `python3 scripts/…` nic dalšího není potřeba, jen `git commit` a `git push`.
4. Ověř na https://vrtalales.github.io/Nab-jen-C10/ (počkej 2–3 minuty na nasazení).

## Kontrolní seznam
- [ ] Nový registr MPO převeden do `data/stations.json`
- [ ] Ceny ověřeny u provozovatelů, `priceValidity` aktualizováno
- [ ] Zpětná vazba ze stanic zapracována
- [ ] Testy prošly, verze v `sw.js` zvednuta
- [ ] Nasazeno a ověřeno na telefonu
