# Hydro CH Atlas im eigenen Repository

Dieses Archiv enthält den Atlas-Quellcode mit ArcGIS-Online-Anbindung, die Gewässerkacheln, 671 Stationen, Referenzwerte, Zeitreihen und die Importskripte. Die Hosting-Konfiguration ist von der bisherigen Site-ID gelöst. Für den Export wurde die Ignore-Liste so angepasst, dass Git die mitgelieferten, aufbereiteten Datenstände übernimmt.

## ArcGIS Online

[Setup mit App-Element, Hosted Feature Layer und geplantem Notebook](arcgis-online/README.md)

## In Git übernehmen

ZIP entpacken und im entpackten Ordner ein Terminal öffnen. Erstelle beim Git-Anbieter ein leeres Repository und ersetze `URL-DEINES-REPOSITORYS` durch dessen Clone-URL.

```sh
git init -b main
git add .
git commit -m "Hydro CH Atlas importieren"
git remote add origin URL-DEINES-REPOSITORYS
git push -u origin main
```

## Lokal starten

Node.js ab 22.13 und Bash verwenden. Unter Windows eignet sich WSL. Mit `npm run dev` starten und die im Terminal ausgegebene Adresse öffnen.

```sh
npm ci
npm run dev
```

`npm test` baut den Atlas und führt die Anwendungstests aus. Der Build benötigt GNU `timeout`. Der Atlas enthält serverseitige API-Routen. Für einen gehosteten Betrieb wird eine passende Laufzeit wie Cloudflare Workers benötigt.

## Daten aktualisieren

```sh
npm run data:refresh
```

Der Import benötigt Python 3.10 oder neuer. Für Jahrbuchtabellen aus SG/AR wird zusätzlich Poppler (`pdftotext`) benötigt. Einzelquellen, Archivoptionen und die Veröffentlichung des aktualisierten Datenstands stehen in [AKTUALISIERUNG.md](public/downloads/AKTUALISIERUNG.md). Quellen und bekannte Lücken sind in `public/data/source-status.json` dokumentiert.
