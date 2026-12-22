# Príklady importu svetelných bodov

Vzorové súbory pre import v administrácii (**Import** → výber súboru → náhľad → potvrdenie). Každý obsahuje tie isté
tri vymyslené lampy.

| Súbor | Formát |
|---|---|
| `street-lights.example.csv` | CSV, riadky začínajúce `#` sa preskočia |
| `street-lights.example.json` | JSON |
| `street-lights.example.geojson` | GeoJSON |

| Pole | Názvy stĺpca |
|---|---|
| Číslo lampy | `inventory_number`, `inventoryNumber` |
| Zemepisná šírka | `latitude`, `lat` |
| Zemepisná dĺžka | `longitude`, `lng`, `lon` |

Ostatné stĺpce sa ignorujú. Súbor mesta z GISPLAN (bodkočiarky, desatinná čiarka) sa nahráva rovnako.
