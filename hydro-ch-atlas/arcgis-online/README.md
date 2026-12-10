# Hydro CH Atlas in ArcGIS Online

Das App-Element in ArcGIS Online öffnet die veröffentlichte Atlas-URL. Der Viewer läuft als eigenständige Web-App und liest aktuelle Stationswerte aus einem ArcGIS-Online-Feature-Layer. So bleiben Karte, Gewässerkacheln, Animation und serverseitige BAFU-Abfragen im Viewer verfügbar. Die ArcGIS-Online-App und der Messlayer können in einer Web Map, Gruppe oder Galerie verlinkt werden.

## 1. Erstimport im ArcGIS Notebook

1. Lade `Hydro_CH_Atlas_Updater.ipynb` als Notebook-Element in ArcGIS Online hoch und öffne es. Wähle die Standard-Runtime.
2. Lade `public/downloads/hydro-atlas-update.zip` aus dem Quellcodepaket über **Files** in den Notebook-Workspace hoch. Die erwartete Position ist `/arcgis/home/hydro-atlas-update.zip`.
3. Prüfe die Konfigurationszelle und führe das Notebook aus. `GIS("home")` verwendet deinen ArcGIS-Online-Login. Der erste Lauf übernimmt den mitgelieferten Stand. Er erstellt einen privaten Hosted Feature Layer und ein privates App-Element mit der Viewer-URL. Die Ausgabe enthält die Element-IDs. Trage diese in `STATIONS_ITEM_ID` und `APP_ITEM_ID` ein, um die bestehenden Elemente bei jedem Lauf eindeutig zu verwenden.

Die Start-URL verweist auf den bestehenden Atlas. Bei einem eigenen Hosting trägst du stattdessen dessen HTTPS-Adresse als `APP_URL` ein. Das Quellcodepaket bleibt eigenständig buildbar. Auf Cloudflare Workers kannst du aus dem entpackten Projektordner mit `npm ci`, `npx vinext build`, `npx wrangler login` und `npx wrangler deploy --name hydro-ch-atlas` bereitstellen.

## 2. Datenfeed mit dem App-Element verbinden

1. Öffne das erzeugte Feature-Layer-Element. Erstelle über **Create view layer → View layer** eine Hosted Feature Layer View. Belasse Bearbeitung für die View deaktiviert.
2. Gib die View für den Browserabruf öffentlich frei und kopiere die Layer-URL bis einschliesslich `/FeatureServer/0` in `READ_LAYER_URL`. Das Feld `atlas_json` muss in der View sichtbar sein. Der private Quelllayer bleibt das Schreibziel des Notebooks. Die View enthält publizierte Messdaten und Quellenangaben.
3. Führe das Notebook erneut aus. Es aktualisiert die URL des bestehenden App-Elements um den Leselayer. Öffne danach das App-Element und prüfe eine Messstation. Für die bisherige private Sites-URL brauchen Besucher auch Zugriff auf den Viewer. Für breiteres Teilen kannst du die URL deiner eigenen bereitgestellten Kopie verwenden.

[App-Elemente](https://developers.arcgis.com/rest/users-groups-and-items/add-item/) · [Hosted Views](https://doc.arcgis.com/en/arcgis-online/manage-data/create-hosted-views.htm)

## 3. Automatisch aktualisieren

Setze `REFRESH_SOURCES = True`, speichere das Notebook und führe einen vollständigen Lauf manuell aus. Prüfe die Importmeldungen und die neuen Messzeiten im Feature Layer. Lege danach unter **Tasks** einen wiederkehrenden Lauf an. Ein täglicher Lauf am Morgen eignet sich für einen regelmässigen Datenstand. Für laufend frische kantonale Werte sind kürzere Intervalle sinnvoll, sofern Laufzeit und Credit-Verbrauch in deiner Organisation passen. Der Atlas behandelt Abflusswerte nach drei Stunden als veraltet.

Der Import verwendet die eingerichteten öffentlichen Quellen. Er aktualisiert pro Station vorhandene Datensätze anhand der Stations-ID und erhält bei fehlenden oder älteren Antworten die jüngeren vorhandenen Werte. Abfluss, Wasserstand, Temperatur und publizierte Geschwindigkeit haben getrennte Messzeiten. BAFU- und AWEL-Direktabrufe des Viewers bleiben aktiv. Für den Zürcher Tabellenimport **in den Feature Layer** benötigt das bestehende Skript Node.js in der Notebook-Runtime. Falls es fehlt, werden Zürcher Werte aus dem bisherigen Import beibehalten und der Viewer fragt AWEL weiterhin direkt ab.

Der Notebook-Task aktualisiert Stationsmesswerte. Die eingebauten historischen Zeitreihen, Referenzarchive und Gewässerkacheln bleiben Teil des deployten Datenpakets. Die Aktualisierung dieser Dateien steht in [AKTUALISIERUNG.md](../public/downloads/AKTUALISIERUNG.md).

Für Einrichtung und Planung brauchst du die ArcGIS-Online-Privilegien zum Veröffentlichen gehosteter Feature-Layer, Erstellen von Notebooks und Planen von Notebook-Tasks.
