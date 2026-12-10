"""Public AG, BE, GL, SO and LU surface-water measurements.

The URLs below come from the cantonal viewers' own public configuration and
download links.  They do not require credentials.  Keep source timestamps and
parameter units: a discharge is never converted to a velocity, and archived
observations are never relabelled as live observations.
"""
from __future__ import annotations

import calendar
import concurrent.futures
import datetime as dt
import io
import json
import math
import re
import statistics
import urllib.parse
import zipfile
from collections import defaultdict
from zoneinfo import ZoneInfo


UTC = dt.timezone.utc
CH = ZoneInfo("Europe/Zurich")


def _empty():
    return {"stations": [], "references": {}, "temperatureReferences": {},
            "series": {}, "sources": []}


def _num(a, value):
    if isinstance(value, str):
        value = value.strip().replace("\u2212", "-").replace("'", "")
        if not value or value.lower() in {"nan", "null", "none", "--", "-"}:
            return None
        value = value.replace(",", ".")
    try:
        result = float(value)
        return result if math.isfinite(result) and result > -900 else None
    except (ValueError, TypeError):
        return None


def _digits(a, text):
    match = re.match(r"\s*([-+]?\d+(?:[.,]\d+)?)", str(text or ""))
    return _num(a, match.group(1)) if match else None


def _get(row, *keys):
    if not isinstance(row, dict):
        return None
    lowered = {str(k).lower(): v for k, v in row.items()}
    for key in keys:
        if key.lower() in lowered and lowered[key.lower()] is not None:
            return lowered[key.lower()]
    return None


def _records(data):
    """Accept the documented KiWIS object and column/data JSON formats."""
    if isinstance(data, dict):
        cols = data.get("columns") or data.get("columnNames")
        values = data.get("data")
        if cols and isinstance(values, list):
            cols = cols.split(",") if isinstance(cols, str) else cols
            base = {k: v for k, v in data.items() if k not in {"data", "columns", "columnNames"}}
            return [dict(base, **dict(zip(cols, row))) for row in values if isinstance(row, list)]
        for key in ("stations", "results", "features"):
            if isinstance(data.get(key), list):
                return _records(data[key])
        return [data]
    if isinstance(data, list):
        result = []
        for row in data:
            if isinstance(row, dict):
                result.extend(_records(row))
        return result
    return []


def _attributes(row):
    result = dict(row)
    attrs = row.get("custom_attributes") or row.get("customAttributes")
    if isinstance(attrs, str):
        try:
            attrs = json.loads(attrs)
        except (ValueError, TypeError):
            attrs = None
    if isinstance(attrs, dict):
        result.update(attrs)
    elif isinstance(attrs, list):
        for item in attrs:
            if isinstance(item, dict):
                key = _get(item, "name", "attribute_name", "key")
                value = _get(item, "value", "attribute_value")
                if key is not None:
                    result[str(key)] = value
                else:
                    result.update(item)
    return result


def _iso(a, value, fixed_tz=None):
    if value is None or value == "":
        return None
    if isinstance(value, (float, int)):
        if value > 1e12:
            value /= 1000
        try:
            return dt.datetime.fromtimestamp(value, UTC).isoformat().replace("+00:00", "Z")
        except (OverflowError, ValueError, OSError):
            return None
    text = str(value).strip()
    try:
        parsed = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        parsed = None
        for fmt in ("%d.%m.%Y %H:%M:%S", "%d.%m.%Y %H:%M", "%Y-%m-%d %H:%M:%S", "%d.%m.%Y"):
            try:
                parsed = dt.datetime.strptime(text, fmt)
                break
            except ValueError:
                pass
        if parsed is None:
            return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=fixed_tz or CH)
    return parsed.astimezone(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def _kiwis(base, **params):
    return base + ("&" if "?" in base else "?") + urllib.parse.urlencode(params)


def _points(a, rows, date_index=0, value_index=1, fixed_tz=None):
    points = []
    for row in rows or []:
        if not isinstance(row, (list, tuple)) or len(row) <= max(date_index, value_index):
            continue
        value = _num(a, row[value_index])
        timestamp = _iso(a, row[date_index], fixed_tz)
        if value is not None and timestamp:
            points.append([timestamp, value])
    return sorted({time: value for time, value in points}.items())


def _q_factor(unit):
    unit = str(unit or "").strip().lower().replace("³", "3").replace(" ", "")
    factors = {"m3/s": 1., "m^3/s": 1., "cumec": 1., "l/s": .001,
               "l/min": 1. / 60000., "m3/h": 1. / 3600.}
    if unit not in factors:
        raise ValueError("Unknown discharge unit: " + repr(unit))
    return factors[unit]


def _assign_points(a, station, parameter, points, unit, **metadata):
    if not points:
        return
    if parameter == "Q":
        factor = _q_factor(unit)
        points = [(t, v * factor) for t, v in points]
        for name in ("min24h", "mean24h", "max24h"):
            if metadata.get(name) is not None:
                metadata[name] *= factor
        unit = "m³/s"
    timestamp, value = points[-1]
    latest = dt.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
    cutoff = latest - dt.timedelta(days=1)
    values = [v for t, v in points if dt.datetime.fromisoformat(t.replace("Z", "+00:00")) >= cutoff]
    if values:
        for name, value24 in (("min24h", min(values)), ("mean24h", statistics.fmean(values)), ("max24h", max(values))):
            metadata.setdefault(name, value24)
    a.assign(station, parameter, value, timestamp, unit=unit, **metadata)


def _series(a, station_id, traces):
    # Only Q/H/T are accepted by the atlas compact trace format. Velocity stays
    # an independently sourced observation on the station.
    return a.compact([a.trace(p, pts) for p, pts in traces.items() if pts and p in {"Q", "H", "T"}])


def _reference(a, rows, key, provider, url, parameter="Q", unit="m³/s"):
    if parameter == "Q":
        factor = _q_factor(unit)
        rows = [(t, v * factor) for t, v in rows]
    result = a.monthly_reference(rows, key, provider, url, parameter=parameter)
    if result and parameter == "Q":
        result.update(unit="m³/s", originalUnit=unit)
    return result


def ag(ctx, a):
    out = _empty()
    portal = "https://www.ag.ch/app/hydrometrie/liste/"
    cfg_url = portal + "dynamicJS/AppConfig.js"
    config = ctx.txt(cfg_url)
    candidates = re.findall(r"https?[^\s\"'<>]+getTimeseriesValueLayer[^\s\"'<>]*", config, re.I)
    url = next((u.replace("&amp;", "&") for u in candidates if "39016" in u), None)
    if not url:
        # Same public query declared in AppConfig; a stable fallback also lets a
        # cosmetic JavaScript rewrite leave ingestion operational.
        url = _kiwis("https://www.ag.ch/app/hydrometrie/kiwis/KiWIS", datasource=0,
                     service="kisters", type="queryServices", request="getTimeseriesValueLayer",
                     format="json", crs="local", timeseriesgroup_id=39016, metadata="true",
                     md_returnfields="custom_attributes,station_id,station_no,station_name,parametertype_id,parametertype_name,ts_unitsymbol,ts_shortname",
                     orderby="station_name")
    by_id = {}
    parameter_ids = {"557": "Q", "559": "H", "548": "T"}
    for raw in _records(ctx.js(url)):
        row = _attributes(raw)
        owner = str(_get(row, "Datenherr_kurz") or "").strip()
        if owner != "AG":
            continue
        parameter = parameter_ids.get(str(_get(row, "parametertype_id")))
        if not parameter:
            continue
        station_no = str(_get(row, "station_no") or "")
        if not station_no:
            continue
        key = "AG" + station_no
        if key not in by_id:
            x, y = _num(a, _get(row, "station_carteasting")), _num(a, _get(row, "station_cartnorthing"))
            if x is None or y is None:
                continue
            lon, lat = a.lv95(x, y)
            name = str(_get(row, "station_name") or station_no)
            waterbody = str(_get(row, "Gewaesser", "Gewässer", "water_name", "river_name") or name.split(",")[0])
            by_id[key] = a.station(key, name, waterbody, lon, lat, "AG",
                                   canton="AG", provider="Kanton Aargau", sourceUrl=portal,
                                   sourceStationId=station_no)
        value = _num(a, _get(row, "ts_value", "value", "Value"))
        observed = _get(row, "timestamp", "Timestamp", "ts_timestamp")
        # KiWIS may supply the value layer as a one-row timeseries object.
        if value is None and isinstance(row.get("data"), list) and row["data"]:
            observed, value = row["data"][-1][:2]
            value = _num(a, value)
        if value is not None and (parameter != "Q" or value >= 0):
            native_unit = _get(row, "ts_unitsymbol") or {"Q": "m³/s", "H": "m ü.M.", "T": "°C"}[parameter]
            factor = _q_factor(native_unit) if parameter == "Q" else 1.
            a.assign(by_id[key], parameter, value * factor, _iso(a, observed),
                     unit="m³/s" if parameter == "Q" else native_unit,
                     quality=_get(row, "quality", "quality_code", "qualitycode"))
        if parameter == "Q":
            thresholds = [_num(a, _get(row, "Gefahrenstufe " + str(i), "Gefahrstufe" + str(i))) for i in range(2, 6)]
            if any(v is not None for v in thresholds):
                # AG's l/s-display station publishes its danger levels in the
                # same l/s metadata, including on its parallel m³/s series.
                factor = .001 if _get(row, "HQ2_ls") else _q_factor(_get(row, "ts_unitsymbol") or "m³/s")
                by_id[key]["thresholds"] = [v * factor if v is not None else None for v in thresholds]
    failures, archive_values = [], 0
    if getattr(ctx.args, "archives", False):
        base = "https://www.ag.ch/app/hydrometrie/kiwis/KiWIS"
        list_url = _kiwis(base, datasource=0, service="kisters", type="queryServices",
                          request="getTimeseriesList", format="objson", station_no="FG_*", ts_name="30 - Monatsmittel")
        metadata = []
        for row in _records(ctx.js(list_url, refresh=False)):
            key = "AG" + str(_get(row, "station_no") or "")
            raw_parameter = str(_get(row, "parametertype_name", "stationparameter_name") or "").lower()
            p = "T" if "temp" in raw_parameter else "Q" if "abfl" in raw_parameter or raw_parameter in {"q", "discharge"} else None
            if key in by_id and p and _get(row, "ts_id"):
                metadata.append((str(row["ts_id"]), key, p))
        lookup = {ts_id: (key, p) for ts_id, key, p in metadata}
        end = str(dt.datetime.now(UTC).year - 1) + "-12-31"
        for start in range(0, len(metadata), 12):
            ids = [r[0] for r in metadata[start:start + 12]]
            values_url = _kiwis(base, datasource=0, service="kisters", type="queryServices",
                                request="getTimeseriesValues", format="json", ts_id=",".join(ids),
                                **{"from": "1900-01-01", "to": end}, metadata="true")
            try:
                response = ctx.js(values_url, refresh=False)
                for block in response if isinstance(response, list) else [response]:
                    ts_id = str(_get(block, "ts_id") or "")
                    if ts_id not in lookup:
                        continue
                    key, parameter = lookup[ts_id]
                    # Preserve the publisher's month label, rather than moving
                    # local midnight into the preceding UTC calendar month.
                    rows = [[str(row[0])[:10], _num(a, row[1])] for row in block.get("data", [])
                            if len(row) > 1 and _num(a, row[1]) is not None and str(row[0])[:4].isdigit()
                            and int(str(row[0])[:4]) < dt.datetime.now(UTC).year]
                    if parameter == "Q":
                        rows = [r for r in rows if r[1] >= 0]
                    reference = _reference(a, rows, key, "Kanton Aargau · publizierte Monatsmittel", values_url,
                                           parameter, unit=_get(block, "ts_unitsymbol") or "m³/s")
                    if reference:
                        target = "temperatureReferences" if parameter == "T" else "references"
                        out[target][key] = reference
                        archive_values += len(rows)
            except Exception as exc:
                failures.append(str(exc)[:160])
    out["stations"] = list(by_id.values())
    out["sources"].append(a.source("ag-hydrometrie", ["AG"], portal,
        status="partial" if failures else "ok", stationCount=len(by_id),
        parameters=["Q", "H", "T"], archivedObservations=archive_values,
        archiveFailures=len(failures), errors=failures[:4],
        note="Nur Messstellen des Datenherrn AG; BAFU- und Fremdkantonskopien ausgeschlossen. Monatsmittel bis Ende des vorangehenden Jahres; Referenzperiode und Abdeckung stehen je Station."))
    return out


def gl(ctx, a):
    out = _empty()
    base = "https://messdaten.gl.ch/messdaten/"
    metadata = ctx.js(base + "json/stationen.json")
    cache = ctx.txt(base + "js/cache.js")
    tables = {}
    for match in re.finditer(r"(?:var\s+)?([\w]+)_data\s*=\s*(\[.*?\])\s*;", cache, re.S):
        try:
            tables[match.group(1).lower()] = json.loads(re.sub(r",\s*\]", "]", match.group(2)))
        except ValueError:
            pass
    if isinstance(metadata, dict):
        metadata = metadata.get("stationen", metadata.get("stations", list(metadata.values())))
    for index, row in enumerate(metadata or []):
        if not isinstance(row, dict):
            continue
        abbreviation = str(_get(row, "stationabk", "abk", "id") or "").lower()
        rows = tables.get(abbreviation)
        if not rows:
            continue
        lon, lat = _num(a, _get(row, "lon", "lng", "longitude", "laengengrad")), _num(a, _get(row, "lat", "latitude", "breitengrad"))
        if lon is None or lat is None:
            continue
        key = "GL" + str(_get(row, "stationid", "station_id", "id", "nr") or index + 1)
        name = str(_get(row, "stationname", "name", "station") or abbreviation)
        waterbody = str(_get(row, "gewaesser", "gewässer", "river") or name.split(",")[0])
        station = a.station(key, name, waterbody, lon, lat, "GL", canton="GL", provider="Kanton Glarus",
                            sourceUrl=base, sourceStationId=abbreviation)
        # The original viewer labels these columns H, Geschwindigkeit and Q.
        # These are three independently published fields, not Q/A estimates.
        timezone = dt.timezone(dt.timedelta(hours=1)) if str(row.get("stundeplus")) == "1" else CH
        traces = {}
        for parameter, column, unit in (("H", 1, "m ü.M." if str(row.get("pegelkorrektur")) == "1" else "m"),
                                         ("v", 2, "m/s"), ("Q", 3, "m³/s")):
            points = _points(a, rows, 0, column, timezone)
            if parameter in {"Q", "v"}:
                points = [point for point in points if point[1] >= 0]
            _assign_points(a, station, parameter, points, unit,
                           note="Publiziertes Geschwindigkeitsfeld; Messmethode und Querschnitt im öffentlichen Viewer nicht spezifiziert." if parameter == "v" else None)
            traces[parameter] = points
        out["stations"].append(station)
        out["series"][key] = _series(a, key, traces)
    out["sources"].append(a.source("gl-messdaten", ["GL"], base, status="ok" if out["stations"] else "error",
        stationCount=len(out["stations"]), parameters=["Q", "H", "v"],
        note="Numerischer öffentlicher Messcache mit Pegel, Geschwindigkeit und Abfluss. Keine Temperatur im Produkt. Historische Referenzarchive sind darüber nicht veröffentlicht."))
    return out


def _so_measure(hydrograph_name, raw_unit):
    """Use the product's explicit measure and unit, never its map filter tag.

    SO's Abfluss map also includes a lake level. Small streams are published
    in litres per second. Translating the map tag alone therefore corrupts
    both the physical parameter and the magnitude.
    """
    measure = str(hydrograph_name or "").lower()
    unit = str(raw_unit or "").lower().replace("³", "3").replace(" ", "")
    if "discharge" in unit and "discharge" in measure:
        if "m3/s" in unit:
            return "Q", "m³/s", 1.0
        if "l/s" in unit:
            return "Q", "m³/s", .001
    if "level" in unit and "level" in measure:
        if "levelcm" in unit:
            return "H", "m", .01
        if "levelm" in unit:
            return "H", "m", 1.0
    if "temp" in unit and "temp" in measure and any(v in unit for v in ("degc", "°c", "celsius")):
        return "T", "°C", 1.0
    raise ValueError("Unrecognised or conflicting SO parameter/unit: " + str(hydrograph_name) + ", " + str(raw_unit))


def so(ctx, a):
    out = _empty()
    base = "https://hydrometrie.so.ch/"
    app = base + "maps/hydro_/app/"
    config = ctx.js(app + "config.json")
    root = urllib.parse.urljoin(app, config.get("data_base_path", "../../../"))
    map_url = urllib.parse.urljoin(root, config.get("maps_station_json_path", "maps/hydro_/hydro_.json"))
    data = ctx.js(map_url)
    flags = data.get("flags", data.get("stations", [])) if isinstance(data, dict) else data
    if isinstance(flags, dict):
        flags = list(flags.values())
    failures = []
    for flag in flags or []:
        if not isinstance(flag, dict) or "Abfluss" not in str(_get(flag, "tags", "station_filter", "station_type") or ""):
            continue
        data_path = _get(flag, "data_file_path")
        if not data_path:
            continue  # BAFU links have no own cantonal numerical data file.
        coordinates = str(_get(flag, "coordinates", "station_coordinates", "coordinate", "coord") or "")
        numbers = re.findall(r"[-+]?\d+(?:\.\d+)?", coordinates)
        if len(numbers) < 2:
            x, y = _get(flag, "x", "easting"), _get(flag, "y", "northing")
        else:
            x, y = numbers[:2]
        x, y = _num(a, x), _num(a, y)
        if x is None or y is None:
            continue
        lon, lat = a.lv95(x, y)
        station_link = str(_get(flag, "station_link") or "")
        identity = str(data_path).split("/")[0]
        key = "SO" + identity
        name = str(_get(flag, "station_name", "name") or identity)
        station = a.station(key, name, name.split(",")[0], lon, lat, "SO", canton="SO", provider="Kanton Solothurn",
                            sourceUrl=urllib.parse.urljoin(root, station_link), sourceStationId=identity)
        try:
            observation = ctx.js(urllib.parse.urljoin(root, str(data_path)))
            parameter, unit, factor = _so_measure(flag.get("hydrograph_name"), observation.get("unit"))
            graph = observation.get("graph_2d", {})
            traces = graph.get("traces", graph.get("data", []))
            points = []
            for trace in traces:
                if isinstance(trace, dict) and trace.get("x") and trace.get("y"):
                    if trace.get("unit"):
                        trace_parameter, _, trace_factor = _so_measure(
                            trace.get("hydrograph_name", flag.get("hydrograph_name")), trace["unit"])
                        if trace_parameter != parameter or trace_factor != factor:
                            raise ValueError("Mixed parameters or units in SO graph")
                    points.extend(_points(a, zip(trace["x"], trace["y"])))
            points = [(time, value * factor) for time, value in sorted(dict(points).items())
                      if parameter != "Q" or value >= 0]
            stats = {target: value * factor for target, field in (
                ("min24h", "minimum_24h"), ("mean24h", "average_24h"), ("max24h", "maximum_24h"))
                if (value := _digits(a, observation.get(field))) is not None}
            if points:
                _assign_points(a, station, parameter, points, unit, **stats)
                out["series"][key] = _series(a, key, {parameter: points})
            else:
                value = _digits(a, observation.get("last_value"))
                if value is not None:
                    a.assign(station, parameter, value * factor, _iso(a, observation.get("last_update")), unit=unit, **stats)
            if parameter == "Q" and factor != 1:
                station["sourceNotes"] = "Originalwerte in l/s; Abfluss und Statistiken durch 1000 in m³/s umgerechnet."
            if parameter == "H":
                station["sourceNotes"] = "Publizierter Wasserstand in m; dieses Produkt enthält keinen Abflusswert."
            out["stations"].append(station)
        except Exception as exc:
            failures.append(identity + ": " + str(exc)[:140])
    out["sources"].append(a.source("so-hydrometrie", ["SO"], base, status="partial",
        stationCount=len(out["stations"]), parameters=(["Q"] if any(s.get("value") is not None for s in out["stations"]) else []) + (["H"] if any(s.get("level") for s in out["stations"]) else []),
        requestFailures=len(failures), errors=failures[:4],
        note="Numerische Kurven des amtlichen Viewers, anhand Produktparameter UND Einheit zugeordnet. Abfluss in l/s wird für Beobachtungen, Kurven und 24h-Statistiken durch 1000 in m³/s umgerechnet. Ein Pegelprodukt bleibt Wasserstand. Zusätzliche Temperatur-/Pegelprodukte und PDF-Jahrbücher sind noch nicht vollständig eingesammelt."))
    return out


def _be_daily(a, data):
    """Read the linked HydroPRO daily archive; -999 is a missing value."""
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = [name for name in archive.namelist() if name.lower().endswith((".txt", ".csv"))]
        texts = [archive.read(name) for name in names]
    points = []
    for payload in texts:
        try:
            text = payload.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = payload.decode("mac_roman")
        for line in text.splitlines():
            cells = line.strip().split(";")
            if len(cells) < 2 or not re.fullmatch(r"\d{2}\.\d{2}\.\d{4}", cells[0]):
                continue
            value = _num(a, cells[1])
            if value is not None:
                day = dt.datetime.strptime(cells[0], "%d.%m.%Y").date().isoformat()
                points.append([day, value])
    return sorted(dict(points).items())


def _monthly_daily(rows):
    groups = defaultdict(dict)
    for date, value in rows:
        groups[date[:7]][date] = value
    result = []
    for month, values in sorted(groups.items()):
        year, m = map(int, month.split("-"))
        if len(values) >= .8 * calendar.monthrange(year, m)[1]:
            result.append([month + "-01", statistics.fmean(values.values())])
    return result


def be(ctx, a):
    out = _empty()
    base = "https://www.wada.sites.be.ch/geoportal/hydromn/datenkiosk/"
    url = base + "datak_station_ofg.json"
    catalogue = ctx.js(url, refresh=False)
    by_id, jobs = {}, []
    for station_id, row in catalogue.items():
        if not isinstance(row, dict) or not isinstance(row.get("param"), dict):
            continue
        x, y = _num(a, row.get("xcoord")), _num(a, row.get("ycoord"))
        if x is None or y is None:
            continue
        lon, lat = a.lv95(x, y)
        key = "BE" + station_id
        name = row.get("locName") or station_id
        station = a.station(key, name, name.split(",")[0], lon, lat, "BE", canton="BE", provider="Kanton Bern",
                            sourceUrl="https://www.bvd.be.ch/de/start/themen/wasser/hydrologische-daten/datenbezug.html",
                            sourceStationId=station_id, catalogueStatus=row.get("status"))
        by_id[key] = station
        if not getattr(ctx.args, "archives", False):
            continue
        for number, parameter in (("10", "Q"), ("2", "H"), ("3", "T")):
            metadata = row["param"].get(number)
            if not isinstance(metadata, dict):
                continue
            files = metadata.get("interval_day", {})
            if not isinstance(files, dict):
                continue
            for period, filename in files.items():
                if isinstance(filename, str) and filename.endswith(".zip"):
                    jobs.append((key, parameter, urllib.parse.urljoin(base + "data/ofg_files_daily/", filename), period))
    failures, count, collected = [], 0, defaultdict(list)
    def download(job):
        key, parameter, archive_url, period = job
        return job, _be_daily(a, ctx.get(archive_url, refresh=False))
    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        futures = {pool.submit(download, job): job for job in jobs}
        for future in concurrent.futures.as_completed(futures):
            job = futures[future]
            try:
                _, rows = future.result()
                if job[1] == "Q":
                    rows = [r for r in rows if r[1] >= 0]
                collected[(job[0], job[1])].extend(rows)
                count += len(rows)
            except Exception as exc:
                failures.append(job[2] + ": " + str(exc)[:120])
    traces = defaultdict(dict)
    for (key, parameter), rows in collected.items():
        rows = sorted(dict(rows).items())
        if not rows:
            continue
        archive_url = next(j[2] for j in jobs if j[0] == key and j[1] == parameter)
        reference = _reference(a, _monthly_daily(rows), key, "Kanton Bern · validierte Tagesmittel", archive_url, parameter) if parameter in {"Q", "T"} else None
        if reference:
            out["temperatureReferences" if parameter == "T" else "references"][key] = reference
        # This is explicitly an archived daily mean, not a recent measurement.
        stamp, value = rows[-1]
        a.assign(by_id[key], parameter, value, stamp + "T12:00:00Z",
                 unit={"Q": "m³/s", "H": "m ü.M.", "T": "°C"}[parameter],
                 quality="validierter archivierter Tagesmittelwert", archive=True)
        traces[key][parameter] = [(d + "T12:00:00Z", v) for d, v in rows[-40:]]
    for key, params in traces.items():
        out["series"][key] = _series(a, key, params)
    # Metadata with no numerical observation is not counted as collected data.
    out["stations"] = [station for key, station in by_id.items() if key in traces]
    out["sources"].append(a.source("be-datenkiosk", ["BE"], url, status="partial",
        stationCount=len(out["stations"]), catalogueStations=len(by_id), parameters=["Q", "H", "T"],
        archiveFiles=len(jobs) - len(failures), archivedObservations=count,
        requestFailures=len(failures), errors=failures,
        note="Erreichbare verlinkte validierte Tagesarchive eingelesen; fehlgeschlagene Links stehen im Fehlerprotokoll. Monatsreferenzen benötigen mindestens 80 % Tagesabdeckung je Monat. Jüngster Archivwert trägt sein echtes Datum und ist keine Livebeobachtung; aktuelle BE-Liste und provisorische Daten sind getrennte Produkte."))
    return out


def _lu_query(base, value, **params):
    if isinstance(value, dict):
        query = dict(value)
        query.update(params)
        return _kiwis(base, **query)
    text = str(value or "")
    if text.startswith("http"):
        parsed = urllib.parse.urlsplit(text)
        query = dict(urllib.parse.parse_qsl(parsed.query))
        query.update(params)
        return urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, parsed.path, urllib.parse.urlencode(query), parsed.fragment))
    query = dict(urllib.parse.parse_qsl(text.lstrip("?&")))
    query.update(params)
    return _kiwis(base, **query)


def lu(ctx, a):
    out = _empty()
    portal = "https://www.geo.lu.ch/messdaten/"
    config = ctx.js(portal + "config/messdaten.json")
    kiwis = config.get("kiwis", {})
    base = "https://kiwis.innetag.ch/KiWIS/KiWIS"
    if isinstance(kiwis, dict):
        for candidate in (kiwis.get("url"), kiwis.get("baseUrl"), kiwis.get("base_url")):
            if isinstance(candidate, str) and candidate.startswith("http"):
                base = candidate
    # Public configured groups: surface-water station catalogue and the set of
    # viewer timeseries. No scans of private or unadvertised datasets.
    station_url = _kiwis(base, datasource=1, service="kisters", type="queryServices",
                         request="getStationList", format="objson", site_no="*", stationgroup_id=342304,
                         returnfields="station_id,station_no,station_name,station_local_x,station_local_y,custom_attributes")
    ts_url = _kiwis(base, datasource=1, service="kisters", type="queryServices",
                    request="getTimeseriesList", format="objson", timeseriesgroup_id=33455,
                    returnfields="ts_id,station_id,station_no,parametertype_name,stationparameter_name,ts_unitsymbol,ts_name")
    # Preserve exact configured query options when the public config exposes
    # these named entries (older viewer releases use the defaults above).
    queries = kiwis.get("queries", {}) if isinstance(kiwis, dict) else {}
    if isinstance(queries, list):
        queries = {row["id"]: {k: v for k, v in row.items() if k != "id"}
                   for row in queries if isinstance(row, dict) and row.get("id")}
    if isinstance(queries, dict):
        station_url = _lu_query(base, queries.get("allStations"), format="objson") if queries.get("allStations") else station_url
        ts_url = _lu_query(base, queries.get("timeSeriesList"), format="objson") if queries.get("timeSeriesList") else ts_url
    by_source, by_id = {}, {}
    for raw in _records(ctx.js(station_url)):
        row = _attributes(raw)
        if str(_get(row, "OBJECT_DESCRIPTION") or "") != "Fliessgewässer":
            continue
        if not str(_get(row, "DATAOWNER") or "").startswith("LU"):
            continue
        identity = str(_get(row, "station_id") or "")
        station_no = str(_get(row, "station_no") or identity)
        x, y = _num(a, _get(row, "station_local_x")), _num(a, _get(row, "station_local_y"))
        if not identity or x is None or y is None:
            continue
        lon, lat = a.lv95(x, y)
        key = "LU" + station_no
        if key not in by_id:
            name = str(_get(row, "station_name") or station_no)
            by_id[key] = a.station(key, name, name.split(",")[0], lon, lat, "LU", canton="LU", provider="Kanton Luzern / inNET",
                                   sourceUrl=portal, sourceStationId=station_no)
        by_source[identity] = key
    selected = {}
    for row in _records(ctx.js(ts_url)):
        identity = str(_get(row, "station_id") or "")
        if identity not in by_source:
            continue
        raw_parameter = str(_get(row, "parametertype_name", "stationparameter_name") or "").lower()
        parameter = ("T" if "temp" in raw_parameter else "Q" if "abfl" in raw_parameter or raw_parameter in {"q", "discharge"}
                     else "H" if any(s in raw_parameter for s in ("pegel", "wasserstand", "level")) or raw_parameter == "h" else None)
        if parameter and _get(row, "ts_id"):
            selected[str(row["ts_id"])] = (by_source[identity], parameter, _get(row, "ts_unitsymbol"))
    traces, failures = defaultdict(dict), []
    ids = list(selected)
    for start in range(0, len(ids), 12):
        url = _kiwis(base, datasource=1, service="kisters", type="queryServices", request="getTimeseriesValues",
                     format="dajson", ts_id=",".join(ids[start:start + 12]), period="P7D", metadata="true", timezone="CET",
                     dateformat="yyyy-MM-dd'T'HH:mm:ssXXX",
                     md_returnfields="station_id,ts_id,parametertype_name,stationparameter_name,ts_unitsymbol",
                     returnfields="Timestamp,Value,Absolute Value")
        try:
            data = ctx.js(url)
            for block in data if isinstance(data, list) else [data]:
                ts_id = str(_get(block, "ts_id") or "")
                if ts_id not in selected:
                    continue
                key, parameter, unit = selected[ts_id]
                if key == "LULUPQ5005" and parameter == "Q":
                    # Public source explicitly says discharge/cumec, but its
                    # magnitude is inconsistent with this small canal. Neither
                    # the catalogue nor the response supplies a proven scale
                    # correction. Retain H and the original cached response;
                    # withhold Q until the owner confirms its physical unit.
                    by_id[key]["sourceNotes"] = "Abflussreihe zurückgehalten: Quelle deklariert cumec, die Größenordnung ist ungeklärt. Keine unbelegte Umrechnung; Wasserstand weiterhin verfügbar."
                    continue
                rows = block.get("data", [])
                points = []
                for row in rows:
                    if isinstance(row, (list, tuple)) and len(row) > 1:
                        column = 2 if parameter == "H" and len(row) > 2 and _num(a, row[2]) is not None else 1
                        points.extend(_points(a, [row], 0, column))
                points = sorted(dict(points).items())
                if parameter == "Q":
                    points = [point for point in points if point[1] >= 0]
                    factor = _q_factor(unit or "m³/s")
                    points = [(time, value * factor) for time, value in points]
                    unit = "m³/s"
                if points:
                    _assign_points(a, by_id[key], parameter, points, unit or {"Q": "m³/s", "H": "m ü.M.", "T": "°C"}[parameter])
                    traces[key][parameter] = points
        except Exception as exc:
            failures.append(str(exc)[:160])
    for key, params in traces.items():
        out["series"][key] = _series(a, key, params)
    out["stations"] = [s for key, s in by_id.items() if key in traces]
    out["sources"].append(a.source("lu-messdaten", ["LU"], portal, status="partial",
        stationCount=len(out["stations"]), parameters=["Q", "H", "T"], requestFailures=len(failures), errors=failures[:4],
        note="Numerische Siebentagesreihen der konfigurierten öffentlichen KiWIS-Gruppen. Nur LU-Oberflächengewässer; Grundwasser, BAFU- und Fremdkantonskopien ausgeschlossen. Langjährige Archive noch nicht als numerische Referenz übernommen."))
    out["sources"].append(a.source("ur-environment", ["UR"], "https://geo.ur.ch/", status="partial", stationCount=0,
        note="Öffentliche Umweltmessangebote gefunden. Eigenständige UR-Flussdaten mit gesicherter Typisierung, Koordinaten und numerischer Auslieferung noch nicht eingesammelt. UR-BAFU-Messstellen werden durch den Bundesadapter abgedeckt."))
    return out


def collect(ctx, a):
    out = _empty()
    for name, cantons, url, function in (
        ("ag-hydrometrie", ["AG"], "https://www.ag.ch/app/hydrometrie/liste/", ag),
        ("gl-messdaten", ["GL"], "https://messdaten.gl.ch/messdaten/", gl),
        ("so-hydrometrie", ["SO"], "https://hydrometrie.so.ch/", so),
        ("be-datenkiosk", ["BE"], "https://www.wada.sites.be.ch/geoportal/hydromn/datenkiosk/", be),
        ("lu-messdaten", ["LU", "UR"], "https://www.geo.lu.ch/messdaten/", lu),
    ):
        try:
            part = function(ctx, a)
            out["stations"].extend(part["stations"])
            out["sources"].extend(part["sources"])
            for target in ("references", "temperatureReferences", "series"):
                out[target].update(part[target])
        except Exception as exc:
            out["sources"].append(a.source(name, cantons, url, status="error", stationCount=0, error=str(exc)[:500]))
    return out
