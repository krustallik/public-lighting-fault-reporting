# Import and export of lamps

An administrator uploads a file, checks a preview and confirms. The rows are then written in the background. The same file
imported twice changes nothing the second time. Example files: [`database/import-examples`](../database/import-examples/README.md).

## Reading the file

`backend/src/services/importSource`. Every system exports differently, so the format is recognised instead of required.

| What | How it is recognised |
|---|---|
| Encoding | UTF-8, UTF-16, otherwise Windows-1250. An Excel workbook is refused with advice to save it as CSV |
| Format | JSON, GeoJSON, otherwise CSV |
| Delimiter | line `sep=`; the one that gives known column names; the one that splits lines most evenly. `;` `,` tab `\|` |
| Header | within the first ten lines, so a title above the table does not matter |
| Columns | names in Slovak and English without accents and case, also the names of the GISPLAN export of the city |

If the columns are not recognised, the page shows three rows and the administrator picks them.

Limits: 16 MiB, 50,000 rows, 500 columns and 10,000 characters in a cell. Reading stops at the first one that is exceeded, so no
file can take all the memory of the server.

| A row is | When |
|---|---|
| refused | number missing, over 200 characters, starting with `=` `+` `-` `@`, or shortened by Excel to `1,23E+11`; coordinates missing, unreadable, `0, 0`, swapped or out of range; another number of columns than the header |
| skipped | the number is the placeholder `ID` from the city export |
| accepted with a warning | the lamp is outside Košice; residents cannot report it |

## Preview

| Result | When |
|---|---|
| new | the number is not in the list |
| unchanged | it is there at the same position |
| update | it is there at another position; the distance is shown. Written only if the administrator allows updates |
| skipped | a repeated row with the same position |
| error | a refused row, or one number with two positions |

An import never deletes a lamp. The preview is valid for 15 minutes.

## Writing

`backend/src/services/streetLightsImport`. After the confirmation the import waits in a queue in the database.

- One import is written at a time, by 100 rows. The lamps, the log and the counters of a step are saved together.
- If the server stops, another start continues with the remaining rows.
- If the database refuses a step, its rows are repeated one by one, so one bad row fails alone.
- If the list changed after the preview, the present state decides.
- The content of the rows is deleted when they are written; the results stay in *Záznamy*.

## Export

CSV, JSON or GeoJSON with number, latitude and longitude, limited by the current search. The export can be imported again.
