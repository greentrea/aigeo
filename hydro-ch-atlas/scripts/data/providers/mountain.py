"""Public supplementary mountain-canton hydrology sources.

The SG/AR feed is the public WISKI map export. GR follows the anonymous
read-only client flow published by the public cantonal map. Its short-lived
token is kept in memory; neither its token nor client configuration is cached.
"""
from __future__ import annotations

import argparse
import concurrent.futures
import hashlib
import importlib.util
import json
import math
import re
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote, urlencode, urljoin
from urllib.request import Request, urlopen


SG = "https://www.hydrodaten.sg.ch/wiskioutput/"
GR = "https://map.gr.hydronet.io"
GR_GROUP = "67b9e354-1f1f-44f6-858e-5345a3922cf3"


def _rows(data):
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for key in ("data", "stations", "features", "items", "results", "sites"):
            if isinstance(data.get(key), list):
                return data[key]
    return []


def _number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        value = float(str(value).strip().replace("'", "").replace(",", "."))
        return value if math.isfinite(value) and value > -999 else None
    except (ValueError, TypeError):
        return None


def _iso(value):
    if not value:
        return None
    try:
        if isinstance(value, (float, int)):
            return datetime.fromtimestamp(value / (1000 if value > 1e11 else 1), timezone.utc).isoformat().replace("+00:00", "Z")
        value = str(value).strip()
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            # Public time stamps without an offset are retained rather than
            # silently assigning UTC or guessing seasonal local time.
            return value
        return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
    except (ValueError, OverflowError, TypeError):
        return str(value)


def _stamp(a):
    return a.stamp()


def _source(a, identifier, cantons, url, **kwargs):
    return a.source(identifier, cantons, url, **kwargs)


def _empty():
    return {"stations": [], "references": {}, "temperatureReferences": {}, "series": {}, "sources": []}


def _merge(target, part):
    target["stations"].extend(part.get("stations", []))
    target["sources"].extend(part.get("sources", []))
    for key in ("references", "temperatureReferences", "series"):
        target[key].update(part.get(key, {}))


def _sg_value(row, parameter):
    value = _number(row.get("L1_ts_value"))
    raw_unit = str(row.get("L1_ts_unitsymbol") or "").strip()
    if parameter == "Q":
        if raw_unit.lower().replace(" ", "") in ("l/s", "l/sec", "l/s."):
            value = value / 1000 if value is not None else None
        return value, "m³/s"
    if parameter == "T":
        return value, "°C"
    # The level datum is in the provider's station-unit metadata. Do not turn
    # a stage into an elevation merely because its raw unit is metres.
    return value, str(row.get("metadata_web_station_w_unit") or raw_unit or "m")


def _sg_identity(row):
    origin = str(row.get("metadata_station_no") or "").strip()
    operator = str(row.get("metadata_web_betreiber") or "").strip()
    if not origin:
        return None
    if origin.startswith("LH") and origin[2:].isdigit():
        return origin, origin[2:], "BAFU", None
    if origin.startswith("AR") or "KTAR" in operator.upper():
        return origin, origin, "AR", "AR"
    return origin, origin if origin.startswith("SG") else "SG" + origin, "SG", "SG"


def period_reference(text, parameter="Q"):
    """Read the provider's published long-period table, never the year table."""
    candidates = list(re.finditer(r"Periode\s+(\d{4})\s*[-–]\s*(\d{4})\s*\(\s*(\d+)\s+Jahre?\s*\)", text, re.I))
    for hit in reversed(candidates):
        section = text[hit.end():hit.end() + 7000]
        match = re.search(r"Monatsmittel\s+([^\n]+)", section, re.I)
        if not match:
            continue
        values = [_number(v) for v in re.findall(r"[-+]?\d+(?:[.,]\d+)?", match.group(1))]
        if len(values) < 12 or any(v is None for v in values[:12]):
            continue
        start, end, years = map(int, hit.groups())
        # Some yearbooks include a 13th annual value on the same line. If not,
        # leave annualMean absent rather than averaging the monthly values.
        ref = {
            "parameter": parameter,
            "unit": "m³/s" if parameter == "Q" else "°C",
            "periodStart": start,
            "periodEnd": end,
            "period": f"{start}–{end}",
            "sampleYears": years,
            "monthlyMeans": values[:12],
            "method": "Published validated long-period monthly means from the official WISKI yearbook",
        }
        if len(values) >= 13:
            ref["annualMean"] = values[12]
        return ref
    return None


def _sg_archives(ctx, a, result, stations_by_origin):
    index_url = SG + "downloads/index.json"
    index = ctx.js(index_url)
    # Keep the complete provider catalogue; the index explicitly inventories
    # available archives even though only the latest validated summaries are
    # fetched here.
    ctx.raw.parent.mkdir(parents=True, exist_ok=True)
    (ctx.raw.parent / "sg-archive-index.json").write_text(json.dumps(index, ensure_ascii=False), encoding="utf-8")
    rows = index.get("all_listing", []) if isinstance(index, dict) else []
    chosen = {}
    for entry in rows:
        name = str(entry.get("name") or "")
        path = name.removeprefix("downloads/").lstrip("/")
        match = re.search(r"(?:^|/)([^/]+)/Jahrbuch (Abfluss|Wassertemperatur)/[^/]+_(Q|WT)(\d{4})\.pdf$", path, re.I)
        if not match:
            continue
        origin, _, variable, year_text = match.groups()
        if origin not in stations_by_origin or stations_by_origin[origin].get("source") == "BAFU":
            continue
        year = int(year_text)
        if year < int(getattr(ctx.args, "history_start", 1980)):
            continue
        parameter = "Q" if variable.upper() == "Q" else "T"
        key = (origin, parameter)
        if key not in chosen or year > chosen[key][0]:
            chosen[key] = (year, path)
    success, failures = 0, []

    def read_one(item):
        (origin, parameter), (year, path) = item
        url = SG + "downloads/" + quote(path, safe="/")
        body = ctx.get(url)
        proc = subprocess.run(["pdftotext", "-layout", "-", "-"], input=body, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=30, check=True)
        ref = period_reference(proc.stdout.decode("utf-8", errors="replace"), parameter)
        if not ref:
            raise ValueError("No validated long-period monthly table found")
        ref.update({"key": stations_by_origin[origin]["key"], "stationKey": stations_by_origin[origin]["key"], "source": "Kanton St. Gallen / Appenzell Ausserrhoden", "provider": "Kanton St. Gallen / Appenzell Ausserrhoden", "sourceUrl": url, "fetchedAt": _stamp(a), "retrievedAt": _stamp(a), "yearbookYear": year, "spanYears": ref["periodEnd"] - ref["periodStart"] + 1})
        return origin, parameter, ref

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {pool.submit(read_one, item): item[0] for item in chosen.items()}
        for job in concurrent.futures.as_completed(jobs):
            try:
                origin, parameter, ref = job.result()
                result["references" if parameter == "Q" else "temperatureReferences"][stations_by_origin[origin]["key"]] = ref
                success += 1
            except Exception as exc:
                origin, parameter = jobs[job]
                failures.append(f"{origin}/{parameter}: {type(exc).__name__}: {str(exc)[:120]}")
    total_bytes = sum((_number(x.get("fileSize")) or 0) * ({"kb": 1000, "mb": 1000000, "gb": 1000000000}.get(str(x.get("fileSizeUnit", "")).lower(), 1)) for x in rows)
    result["sources"].append(_source(a, "SG-AR-Archiv", ["SG", "AR"], index_url,
        status="partial", stationCount=len({k for k, _ in chosen}), parameters=["Q", "T"],
        archiveStatus="Complete public file index inventoried; latest validated discharge and temperature yearbooks downloaded. Older individual PDFs are indexed, not all downloaded.",
        archiveFileCount=len(rows), archiveIndexedBytes=round(total_bytes), referenceCount=success,
        message=f"{success} published period tables parsed from {len(chosen)} latest yearbooks; {len(failures)} unavailable/unparsed.", errors=failures[:30]))


def sg_collect(ctx, a):
    result = _empty()
    stations = {}
    errors = []
    observed = set()
    for layer, parameter in ((20, "Q"), (10, "H"), (30, "T")):
        url = SG + f"internet/layers/{layer}/index.json"
        try:
            data = ctx.js(url)
            for original in _rows(data):
                row = original.get("properties", original) if isinstance(original, dict) else {}
                identity = _sg_identity(row)
                if not identity:
                    continue
                origin, key, provider, canton = identity
                lat = _number(row.get("metadata_station_latitude", row.get("metadata_latitude", row.get("latitude", row.get("lat")))))
                lon = _number(row.get("metadata_station_longitude", row.get("metadata_longitude", row.get("longitude", row.get("lon")))))
                # Actual layer exports have used both full and short names.
                if lat is None:
                    lat = _number(row.get("metadata_station_lat", row.get("metadata_lat")))
                if lon is None:
                    lon = _number(row.get("metadata_station_lon", row.get("metadata_lon")))
                if lat is None or lon is None:
                    errors.append(f"{origin}/{parameter}: missing published coordinates")
                    continue
                if origin not in stations:
                    kwargs = {
                        "originId": origin, "operator": str(row.get("metadata_web_betreiber") or ""),
                        "sourceUrl": "https://www.hydrodaten.sg.ch/#" + origin,
                        "quality": "provisional", "observedVariables": [], "parameters": [],
                    }
                    if canton:
                        kwargs["canton"] = canton
                    if provider == "BAFU":
                        kwargs["canonicalKey"] = key
                    name = str(row.get("metadata_station_longname") or row.get("metadata_station_name") or origin)
                    river = str(row.get("metadata_river_name") or row.get("metadata_water_name") or "")
                    stations[origin] = a.station(key, name, river, lon, lat, provider, **kwargs)
                station = stations[origin]
                value, unit = _sg_value(row, parameter)
                time = row.get("L1_timestamp")
                if parameter not in station["parameters"]:
                    station["parameters"].append(parameter)
                    station["observedVariables"].append(parameter)
                if value is not None:
                    a.assign(station, parameter, value, time, unit)
                    observed.add(parameter)
                note = row.get("metadata_Bemerk_Stat")
                if note:
                    station["providerNote"] = str(note)
        except Exception as exc:
            errors.append(f"Layer {layer}: {type(exc).__name__}: {str(exc)[:150]}")
    result["stations"] = list(stations.values())
    result["sources"].append(_source(a, "SG-AR-WISKI", ["SG", "AR"], "https://www.hydrodaten.sg.ch/",
        status="partial" if errors else "ok", stationCount=len(stations), parameters=sorted(observed),
        message="Public WISKI surface-water layers: discharge, level and measured water temperature. Federal aliases retain their official station number.",
        archiveStatus="Latest values from the public map export; validated period tables collected separately when archives enabled.", errors=errors[:30]))
    if getattr(ctx.args, "archives", False):
        try:
            _sg_archives(ctx, a, result, stations)
        except Exception as exc:
            result["sources"].append(_source(a, "SG-AR-Archiv", ["SG", "AR"], SG + "downloads/index.json", status="partial", stationCount=0, parameters=["Q", "T"], message=f"Archive index or PDF parsing unavailable: {type(exc).__name__}: {str(exc)[:160]}"))
    return result


class PublicGr:
    """Public map authentication. Never writes configuration or token to disk."""

    def __init__(self, ctx):
        self.ctx = ctx
        with urlopen(Request(GR + "/env-config.js", headers={"User-Agent": "Swiss-water-atlas/1.0"}), timeout=28) as response:
            config = response.read().decode("utf-8")

        def setting(key, text):
            hit = re.search(r"[\"'`]?" + re.escape(key) + r"[\"'`]?\s*[:=]\s*[\"'`]([^\"'`]+)[\"'`]", text)
            return hit.group(1) if hit else None

        keys = ("CLIENT_NAME", "CLIENT_SECRET", "KEYCLOAK_URL", "KEYCLOAK_REALM")
        values = {key: setting(key, config) for key in keys}
        if not all(values.values()):
            # The current map may publish defaults in its versioned bundle.
            with urlopen(GR + "/", timeout=28) as response:
                html = response.read().decode("utf-8")
            assets = re.findall(r'(?:src|href)=["\']([^"\']*assets/index-[^"\']+\.js)["\']', html)
            for asset in assets[:1]:
                with urlopen(urljoin(GR + "/", asset), timeout=28) as response:
                    bundle = response.read().decode("utf-8")
                for key in keys:
                    if not values[key]:
                        values[key] = setting(key, bundle)
        if not all(values.values()):
            raise ValueError("Public map client configuration incomplete")
        endpoint = values["KEYCLOAK_URL"].rstrip("/") + "/realms/" + quote(values["KEYCLOAK_REALM"], safe="") + "/protocol/openid-connect/token"
        form = urlencode({"grant_type": "client_credentials", "client_id": values["CLIENT_NAME"], "client_secret": values["CLIENT_SECRET"]}).encode()
        request = Request(endpoint, data=form, headers={"Content-Type": "application/x-www-form-urlencoded", "User-Agent": "Swiss-water-atlas/1.0"})
        with urlopen(request, timeout=28) as response:
            token = json.load(response)
        self._token = token["access_token"]

    def js(self, path):
        url = GR + path
        cache = self.ctx.raw / (hashlib.sha256(("public-gr:" + url).encode()).hexdigest() + ".json")
        if cache.exists() and not getattr(self.ctx.args, "refresh", False):
            return json.loads(cache.read_text(encoding="utf-8"))
        request = Request(url, headers={"Authorization": "Bearer " + self._token, "User-Agent": "Swiss-water-atlas/1.0"})
        with urlopen(request, timeout=28) as response:
            body = response.read()
        data = json.loads(body)
        self.ctx.raw.mkdir(parents=True, exist_ok=True)
        cache.write_bytes(body)
        return data


def _gr_parameter(metadata):
    name = " ".join(str(metadata.get(key) or "") for key in ("measurement", "display_name", "name")).lower()
    unit = str(metadata.get("unit") or "").replace(" ", "").lower()
    if "temperatur" in name or unit in ("°c", "degc"):
        return "T"
    if "abfluss" in name or "durchfluss" in name or unit in ("m³/s", "m3/s", "l/s"):
        return "Q"
    if "pegel" in name or "wasserstand" in name:
        return "H"
    return None


def _gr_points(data, factor=1):
    if isinstance(data, dict) and isinstance(data.get("timestamps"), list):
        values = data.get("values", [])
        result = []
        for timestamp, value in zip(data["timestamps"], values):
            if isinstance(value, dict):
                value = value.get("final", value.get("value"))
            number = _number(value)
            if number is not None:
                result.append([_iso(timestamp), number * factor])
        return result
    return []


def gr_collect(ctx, a):
    result = _empty()
    api = PublicGr(ctx)
    sites = _rows(api.js("/api/meta/v1/site/by_group/" + GR_GROUP))
    errors = []
    start = (datetime.now(timezone.utc) - timedelta(days=40)).isoformat().replace("+00:00", "Z")
    end = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

    def one(site):
        name = str(site.get("name") or "")
        state = str(site.get("state") or "").upper()
        if state and state != "ACTIVE":
            return None
        if re.search(r"quelle|reservoir|quelldurchfluss", name, re.I):
            return None
        site_id = str(site.get("site_id") or site.get("id") or "")
        latitude, longitude = _number(site.get("latitude")), _number(site.get("longitude"))
        if not site_id or latitude is None or longitude is None:
            return None
        metadata = _rows(api.js("/api/meta/v1/site/" + quote(site_id, safe="") + "/timeseries_metadata"))
        station = a.station("GR" + site_id, name, str(site.get("waterbody") or site.get("river") or ""), longitude, latitude, "GR",
            canton="GR", originId=site_id, sourceUrl=GR + "/", quality="provisional", parameters=[], observedVariables=[])
        traces = {}
        local_errors = []
        for channel in metadata:
            parameter = _gr_parameter(channel)
            measurement = channel.get("measurement")
            if not parameter or not measurement or parameter in station["parameters"]:
                continue
            raw_unit = str(channel.get("unit") or "")
            factor = .001 if parameter == "Q" and raw_unit.lower().replace(" ", "") == "l/s" else 1
            unit = "m³/s" if parameter == "Q" else "°C" if parameter == "T" else raw_unit or "m"
            path = "/api/data/v1/timeseries/" + quote(str(measurement), safe="")
            query = {"site_id": site_id, "validity": "valid", "field": "final"}
            try:
                latest = _gr_points(api.js(path + "/last_records?" + urlencode({**query, "record_count": 1})), factor)
                if latest:
                    timestamp, value = latest[-1]
                    a.assign(station, parameter, value, timestamp, unit)
                recent = _gr_points(api.js(path + "?" + urlencode({**query, "start_datetime": start, "end_datetime": end})), factor)
                if recent:
                    recent.sort(key=lambda row: row[0] or "")
                    if not latest:
                        timestamp, value = recent[-1]
                        a.assign(station, parameter, value, timestamp, unit)
                    traces[parameter] = a.trace(parameter, a.compact(recent))
                    traces[parameter]["unit"] = unit
                    if parameter == "Q":
                        try:
                            final_time = datetime.fromisoformat(recent[-1][0].replace("Z", "+00:00"))
                            cutoff = (final_time - timedelta(days=1)).isoformat().replace("+00:00", "Z")
                            day = [point[1] for point in recent if point[0] >= cutoff]
                            if day:
                                station.update(min24h=min(day), mean24h=sum(day) / len(day), max24h=max(day))
                        except (ValueError, TypeError):
                            pass
                station["parameters"].append(parameter)
                station["observedVariables"].append(parameter)
            except Exception as exc:
                local_errors.append(f"{name}/{parameter}: {type(exc).__name__}: {str(exc)[:120]}")
        return station, traces, local_errors

    with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        jobs = {pool.submit(one, site): str(site.get("name") or "") for site in sites}
        for future in concurrent.futures.as_completed(jobs):
            try:
                output = future.result()
                if not output:
                    continue
                station, traces, local_errors = output
                errors.extend(local_errors)
                if station.get("parameters"):
                    result["stations"].append(station)
                    if traces:
                        result["series"][station["key"]] = {"traces": list(traces.values())}
            except Exception as exc:
                errors.append(f"{jobs[future]}: {type(exc).__name__}: {str(exc)[:120]}")
    variables = sorted({p for station in result["stations"] for p in station.get("parameters", [])})
    result["sources"].append(_source(a, "GR-Hydronet", ["GR"], GR + "/", status="partial" if errors else "ok",
        stationCount=len(result["stations"]), parameters=variables,
        message="Public surface-water group; measured discharge, stage and temperature. Springs and reservoir supply instruments excluded. Public map read-only client flow.",
        archiveStatus="Latest valid final records and up to 40 days of public time series; no long-term normals inferred.", errors=errors[:40]))
    return result


def collect(ctx, a):
    result = _empty()
    for name, cantons, url, collector in (("SG-AR-WISKI", ["SG", "AR"], "https://www.hydrodaten.sg.ch/", sg_collect), ("GR-Hydronet", ["GR"], GR + "/", gr_collect)):
        try:
            _merge(result, collector(ctx, a))
        except Exception as exc:
            result["sources"].append(_source(a, name, cantons, url, status="unavailable", stationCount=0, parameters=[], message=f"Public source collection failed: {type(exc).__name__}: {str(exc)[:180]}"))
    extras = (
        ("AI-supplementary", "AI", "https://www.ai.ch/", "Additional cantonal surface-water feed not verified; federal BAFU coverage is handled separately."),
        ("NW-supplementary", "NW", "https://www.nw.ch/", "Additional public cantonal measurement endpoint not verified; federal BAFU coverage is handled separately."),
        ("OW-supplementary", "OW", "https://www.ow.ch/", "Additional public cantonal measurement endpoint not verified; federal BAFU coverage is handled separately."),
        ("SZ-hydrometry", "SZ", "https://data.sz.ch/", "Official layer ch.sz.a248a.messstellen_hydrometrie identified; dynamic measurement links not yet resolved to a verified ingestion endpoint."),
        ("VS-supplementary", "VS", "https://www.crealp.ch/", "No verified public CREALP surface-water feed collected; protected WebHydro groundwater is not substituted for river measurements."),
        ("ZG-Aegeri-profile", "ZG", "https://www.datalakes.eawag.ch/datadetail/1077", "Measured Lake Aegeri Idronaut depth-time dataset 1077 identified (0–80 m); public parameter/profile ingestion pending. Simulated lake temperature is not substituted for observations."),
    )
    for identifier, canton, url, message in extras:
        result["sources"].append(_source(a, identifier, [canton], url, status="pending", stationCount=0, parameters=[], message=message))
    return result


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[3]
    spec = importlib.util.spec_from_file_location("atlas_refresh", root / "scripts/refresh-atlas.py")
    a = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = a
    spec.loader.exec_module(a)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--refresh", action="store_true")
    parser.add_argument("--archives", action="store_true")
    parser.add_argument("--history-start", type=int, default=1980)
    args = parser.parse_args()
    ctx = a.Context(args)
    output = collect(ctx, a)
    destination = root / ".data-cache/groups/mountain.json"
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_text(json.dumps(output, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(json.dumps({"stations": len(output["stations"]), "references": len(output["references"]), "temperatureReferences": len(output["temperatureReferences"]), "series": len(output["series"]), "sources": output["sources"]}, ensure_ascii=False, indent=2))
