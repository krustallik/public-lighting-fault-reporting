# Public lighting fault reporting

Residents of Košice report a broken street lamp by choosing it on a map. The city keeps the list of lamps and sees which
of them are reported and how often.

*Slovensky: obyvateľ vyberie na mape lampu, ktorá nesvieti, a nahlási poruchu. Mesto v administrácii spravuje zoznam lámp
a vidí hlásenia. Návod pre administrátora je v [docs/administrator.sk.md](docs/administrator.sk.md).*

| Map | Report |
|---|---|
| ![Lamps on the map](docs/images/public-map-demo.png) | ![Form of a report](docs/images/public-report-details-demo.png) |
| **Administration** | **List of lamps** |
| ![Overview of the administration](docs/images/admin-dashboard-demo.png) | ![Table of lamps](docs/images/admin-inventory-demo.png) |

The pictures show made-up lamps.

## What it does

- **Public site.** A map with all lamps, a form in Slovak and English with a description, contact and photos, a page that
  explains how to report a fault.
- **Administration.** Lamps (add, edit, import and export of CSV, JSON, GeoJSON), reports, logs, accounts, settings.
- **Reports.** The server keeps only the time, the lamp and the kind of fault. Contacts, descriptions and photos are never
  stored. They are passed on to the city system AUSEMIO, once an administrator switches that on.

> Sending to AUSEMIO is off by default and has never been tried with the real city server. While it is off, a report is only
> counted here and nobody else learns about it. See [what is not confirmed yet](docs/reports.md#not-confirmed-yet).

## Try it on your computer

You need Docker.

```sh
docker compose up -d --build
docker compose run --rm seed
```

The second command creates 48 made-up lamps and an administrator, and prints the password. The map is on
<http://localhost:5173>, the administration on <http://localhost:5174>.

## Documentation

| I want to | Page |
|---|---|
| use the administration | [Príručka administrátora](docs/administrator.sk.md) (Slovak) |
| run it on a server | [New server](docs/deployment.md) |
| solve a problem on the server | [Problems and care](docs/maintenance.md) |
| change the code | [Development](docs/development.md) |
| understand the whole | [Architecture](docs/architecture.md), [decisions and limits](docs/decisions.md) |
| understand one part | [Reports and AUSEMIO](docs/reports.md), [import and export](docs/import-export.md), [e-mail codes](docs/email-verification.md), [security and personal data](docs/security.md) |
| look something up | [API](docs/api.md), [database](docs/database.md), [settings](.env.production.example) |

## Built with

React, TypeScript and Leaflet; Node.js with Express; PostgreSQL with PostGIS; Nginx and Docker Compose.

## Origin

Diploma project at the Technical University of Košice (TUKE). Boundary of the city: GKÚ Bratislava (ZBGIS),
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Map: © [OpenStreetMap](https://www.openstreetmap.org/copyright)
contributors.
