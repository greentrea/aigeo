# Schweizer Wasseratlas aktualisieren

Der Atlas arbeitet mit kompakten Stationsdaten, eigenen Messzeiten pro Parameter und vorbereiteten Referenzen. Die Animation läuft unabhängig vom Datenabruf. Das Datenpaket enthält die Importskripte und den letzten aufbereiteten Datenstand.

## Voraussetzungen

Python 3.10 oder neuer mit Standardbibliothek; Node.js 22 oder neuer für den vorhandenen Zürcher HTML-Parser. Für SG/AR-Jahrbuchtabellen zusätzlich `pdftotext` (Poppler). Auf Windows kann der Import in WSL ausgeführt werden. Internetzugang zu den im Quellenregister genannten Originalanbietern. Keine privaten Anmeldedaten erforderlich.

## Daten neu beziehen

Im Stammordner des Atlas oder des entpackten Aktualisierungspakets:

```sh
python3 scripts/refresh-atlas.py --refresh
```

Das aktualisiert aktuelle öffentliche Bundes- und Kantonsquellen. Vorhandene Archivreferenzen bleiben erhalten. Vollständige historische Importe pro implementiertem Adapter:

```sh
python3 scripts/refresh-atlas.py --refresh --archives
```

Originalarchive werden lokal zwischengespeichert. Um auch bereits geladene Archive auf Revisionen zu prüfen und vollständig erneut zu laden:

```sh
python3 scripts/refresh-atlas.py --refresh --archives --refresh-archives
```

Der erste Archivlauf kann je nach Anbieter längere Zeit dauern und mehrere hundert MB übertragen. Mit `--sources bafu`, `--sources east,central` usw. lassen sich einzelne Adapter ausführen. Verfügbare Gruppen: `bafu,east,central,romandie,mountain`. `--assemble-only` setzt bereits erfolgreich importierte Gruppen erneut zusammen, ohne neue Abrufe. Es darf nur ein vollständiger Importprozess gleichzeitig laufen.

Die Ergebnisse stehen in `public/data/`: Stationssnapshot, Stationskatalog, Q- und T-Referenzen, kompakte Zeitreihen und Quellenstatus für alle 26 Kantone. Originalantworten und gruppenweise Importstände bleiben in `.data-cache/`. Fehlgeschlagene Quellen überschreiben keinen letzten erfolgreichen Gruppenstand. Veraltete Messwerte erhalten ihren ursprünglichen Zeitstempel und werden im Atlas nicht als aktueller Abfluss verwendet.

## Aktualisierten Atlas veröffentlichen

Im vollständigen Quellprojekt nach dem Datenlauf `npm run build` ausführen, prüfen und die neue Version über denselben Sites-Veröffentlichungsweg bereitstellen. Das Aktualisierungspaket allein baut keine neue Website und ersetzt keine Veröffentlichung. Die laufende Website kann kein Python ausführen. Der Refresh in der Kopfzeile lädt live erreichbare Bundes- und Zürcher Werte plus den zuletzt veröffentlichten kantonalen Importstand; er startet keinen vollständigen Archivimport.

## Umfang und Grenzen

Q (m³/s), H (mit Bezugseinheit), T (°C) und publizierte v-Felder (m/s) bleiben getrennt. Fehlende Werte sind keine Nullen. Temperaturmessungen in Seetiefen und Grundwasser sind keine Flussoberflächentemperatur. BAFU-Replikate werden anhand belegter Ursprungsnummern zusammengeführt. «Ohne Klasse» bedeutet fehlende amtliche Vergleichsklasse, nicht fehlende Messwerte.

BAFU: aktuelle Karte und Live-API, Metadaten und freigegebene Monatsaggregate ab 1900 für Q/T. Nicht alle hochfrequenten nationalen CSV.gz-Vollarchive. AG: aktuelle Werte und Monatsarchive; BE: veröffentlichte Tagesarchive; TG: verlinkte vollständige Rohdatenarchive für Q/T, die keine Validierung garantieren. SG/AR: vollständiger Jahrbuch-Dateikatalog, ausgewählte neueste Jahrbücher mit publizierten Langzeit-Monatstabellen; ältere einzelne Jahrbücher werden nicht sämtlich heruntergeladen. GE/NE/VD/JU: aktuelle Zahlen/Diagrammreihen und validierte Tagesexporte soweit abrufbar. TI und GR: aktuelle Werte und begrenzte Verlaufsfenster; kein vollständiges Langzeitarchiv. ZH: aktuelle HTML-Werte und vorhandene Q-Jahrbuchreferenzen; T-Langzeitarchiv noch offen. Übrige Zusatzquellen, Zugriffslücken und Fehler stehen ausdrücklich im Importprotokoll; es besteht kein Anspruch auf vollständigen Import aller kantonalen Messstellen und Archive.

Die berechneten saisonalen Referenzen verwenden bevorzugt 1991–2020 bei mindestens zehn verfügbaren Jahren, sonst die tatsächliche vorhandene Periode. Verfügbarkeit pro Monat und Qualitätsregeln werden pro Quelle festgehalten. Kurze Reihen sind keine 30-jährige Norm. Die eigenen Q/MQ-Farbintervalle sind keine amtlichen Perzentile oder Hochwasserwarnungen. T-Differenzen werden in °C angegeben. Geschwindigkeit aus Q/MQ ist ein gekennzeichneter Darstellungsproxy; Q allein bestimmt keine hydraulische Geschwindigkeit.

Quellen, Datenrechte und Herkunft bleiben pro Import/Station erhalten. Vor grösserer öffentlicher Weiterverteilung sind ungeklärte kantonale Nutzungsbedingungen anhand des Quellenregisters zu prüfen. Dieses Paket legt keinen automatischen Zeitplan an.
