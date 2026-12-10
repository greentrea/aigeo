"""Publish atlas stations to an ArcGIS Online hosted feature layer."""
from __future__ import annotations

import datetime as dt
import json
import re
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

STATION_FIELDS = (
    "id", "key", "name", "waterbody", "kind", "longitude", "latitude", "status",
    "value", "unit", "measuredAt", "min24h", "mean24h", "max24h", "waterLevel",
    "discharge", "thresholds", "failure", "source", "sourceUrl", "sourceNotes",
    "reference", "temperatureReference", "temperature", "level", "velocity",
    "canton", "quality",
)
OBSERVATIONS = ("temperature", "level", "velocity")
TEXT_FIELDS = {
    "station_key": ("Station ID", 128), "station_name": ("Station", 512),
    "waterbody": ("Waterbody", 512), "canton": ("Canton", 32),
    "provider": ("Data source", 128), "level_unit": ("Water level unit", 32),
    "atlas_json": ("Atlas station record", 4000),
}
NUMBER_FIELDS = {
    "q_m3s": ("Discharge [m³/s]", "esriFieldTypeDouble"),
    "level_value": ("Water level", "esriFieldTypeDouble"),
    "temp_c": ("Water temperature [°C]", "esriFieldTypeDouble"),
    "velocity_ms": ("Flow velocity [m/s]", "esriFieldTypeDouble"),
    "q_time": ("Discharge measured", "esriFieldTypeDate"),
    "h_time": ("Water level measured", "esriFieldTypeDate"),
    "t_time": ("Temperature measured", "esriFieldTypeDate"),
    "v_time": ("Velocity measured", "esriFieldTypeDate"),
}
BATCH_SIZE = 150


def timestamp(value):
    if not isinstance(value, str):
        return None
    try:
        return int(dt.datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp() * 1000)
    except (ValueError, OverflowError):
        return None


def latest_station(current, incoming):
    if not current:
        return incoming
    if (timestamp(incoming.get("measuredAt")) or 0) >= (timestamp(current.get("measuredAt")) or 0):
        merged = {**current, **incoming}
    else:
        merged = dict(current)
    for field in OBSERVATIONS:
        old, new = current.get(field), incoming.get(field)
        if new and (not old or (timestamp(new.get("measuredAt")) or 0) >= (timestamp(old.get("measuredAt")) or 0)):
            merged[field] = new
        elif old:
            merged[field] = old
    for field in ("reference", "temperatureReference"):
        merged[field] = incoming.get(field) or current.get(field)
    return merged


def encode_feature(station):
    key = station["key"]
    lon, lat = station["longitude"], station["latitude"]
    if not isinstance(key, str) or not key or len(key) > 128 or not (5.7 < lon < 10.8 and 45.6 < lat < 48):
        raise ValueError(f"Invalid station identity or geometry: {key!r}")
    payload = {field: station[field] for field in STATION_FIELDS if field in station}
    encode = lambda: json.dumps(payload, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    raw = encode()
    if len(raw) > 4000:
        for field in ("reference", "temperatureReference"):
            if payload.get(field):
                payload[field] = {k: v for k, v in payload[field].items() if k not in ("notes", "periodDetail", "sourceNote")}
        raw = encode()
    if len(raw) > 4000:
        payload.pop("sourceNotes", None)
        raw = encode()
    if len(raw) > 4000:
        payload.pop("reference", None)
        payload.pop("temperatureReference", None)
        raw = encode()
    if len(raw) > 4000:
        raise ValueError(f"Station {key} exceeds the atlas_json field limit")
    q = station.get("value") if station.get("kind") == "river" and station.get("unit") == "m³/s" else None
    h, t, v = (station.get(field) or {} for field in ("level", "temperature", "velocity"))
    attrs = {
        "station_key": key, "station_name": station["name"][:512],
        "waterbody": (station.get("waterbody") or "")[:512],
        "canton": (station.get("canton") or station.get("portalCanton") or "")[:32],
        "provider": (station.get("source") or "")[:128],
        "q_m3s": q, "level_value": h.get("value"), "level_unit": h.get("unit"),
        "temp_c": t.get("value"), "velocity_ms": v.get("value"),
        "q_time": timestamp(station.get("measuredAt")) if q is not None else None,
        "h_time": timestamp(h.get("measuredAt")), "t_time": timestamp(t.get("measuredAt")),
        "v_time": timestamp(v.get("measuredAt")), "atlas_json": raw,
    }
    return {"attributes": attrs, "geometry": {"x": lon, "y": lat, "spatialReference": {"wkid": 4326}}}


def get_station_layer(gis, item_id, service_name):
    from arcgis.features import FeatureLayerCollection

    username = gis.users.me.username
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{2,79}", service_name):
        raise ValueError("Use a unique service name containing letters, digits and underscores.")
    if item_id:
        item = gis.content.get(item_id)
        if not item or item.owner != username or item.type != "Feature Service":
            raise ValueError("STATIONS_ITEM_ID must be a hosted feature layer you own.")
    else:
        matches = gis.content.search(f'owner:{username} AND title:"{service_name}"',
                                     item_type="Feature Service", max_items=50)
        item = next((candidate for candidate in matches if candidate.title == service_name), None)
        if not item:
            item = gis.content.create_service(service_name, service_type="featureService", wkid=4326,
                                              capabilities="Query,Create,Update,Delete,Editing")
            if not item:
                raise RuntimeError("ArcGIS Online could not create the station service.")
    collection = FeatureLayerCollection.fromitem(item)
    if not collection.layers:
        fields = [{"name": "OBJECTID", "alias": "Object ID", "type": "esriFieldTypeOID",
                   "nullable": False, "editable": False}]
        fields += [{"name": name, "alias": alias, "type": "esriFieldTypeString", "length": length,
                    "nullable": True, "editable": True}
                   for name, (alias, length) in TEXT_FIELDS.items()]
        fields += [{"name": name, "alias": alias, "type": kind, "nullable": True, "editable": True}
                   for name, (alias, kind) in NUMBER_FIELDS.items()]
        result = collection.manager.add_to_definition({"layers": [{
            "id": 0, "name": "Hydro CH stations", "type": "Feature Layer",
            "geometryType": "esriGeometryPoint", "objectIdField": "OBJECTID",
            "displayField": "station_name", "fields": fields, "maxRecordCount": 1000,
            "capabilities": "Query,Create,Update,Delete,Editing",
            "extent": {"xmin": 5.7, "ymin": 45.6, "xmax": 10.8, "ymax": 48,
                       "spatialReference": {"wkid": 4326}},
        }]})
        if not result.get("success"):
            raise RuntimeError(f"ArcGIS Online could not create the station layer: {result}")
        collection = FeatureLayerCollection.fromitem(gis.content.get(item.id))
    layer = collection.layers[0]
    field_names = {field["name"] for field in layer.properties.fields}
    if not (set(TEXT_FIELDS) | set(NUMBER_FIELDS)) <= field_names:
        raise ValueError("The destination layer does not have the Hydro CH station schema.")
    return item, layer


def publish_snapshot(layer, snapshot_path):
    stations = json.loads(Path(snapshot_path).read_text(encoding="utf-8"))["stations"]
    if not stations or len({s["key"] for s in stations}) != len(stations):
        raise ValueError("Station snapshot is empty or contains duplicate station keys.")
    oid_field = layer.properties.objectIdField
    rows = layer.query(where="1=1", out_fields=f"{oid_field},station_key,atlas_json",
                       return_geometry=False, return_all_records=True).features
    existing = {}
    for row in rows:
        attrs = row.attributes
        if attrs["station_key"] in existing:
            raise ValueError(f"Duplicate station key in hosted layer: {attrs['station_key']}")
        existing[attrs["station_key"]] = attrs
    adds, updates = [], []
    for station in stations:
        old = existing.get(station["key"])
        if old:
            feature = encode_feature(latest_station(json.loads(old["atlas_json"]), station))
            if feature["attributes"]["atlas_json"] == old["atlas_json"]:
                continue
            feature["attributes"][oid_field] = old[oid_field]
            updates.append(feature)
        else:
            adds.append(encode_feature(station))
    for edits, parameter, result_key in ((adds, "adds", "addResults"), (updates, "updates", "updateResults")):
        for start in range(0, len(edits), BATCH_SIZE):
            batch = edits[start:start + BATCH_SIZE]
            result = layer.edit_features(**{parameter: batch}, rollback_on_failure=True)
            outcomes = result.get(result_key, [])
            if len(outcomes) != len(batch) or any(not outcome.get("success") for outcome in outcomes):
                raise RuntimeError(f"ArcGIS Online returned a failed {parameter} batch: {result}")
    return {"added": len(adds), "updated": len(updates), "total": layer.query(return_count_only=True)}


def app_url(viewer_url, read_layer_url=""):
    url = urlsplit(viewer_url)
    if url.scheme != "https" or not url.hostname or url.username or url.password:
        raise ValueError("APP_URL must be the deployed viewer's HTTPS URL.")
    parameters = dict(parse_qsl(url.query, keep_blank_values=True))
    if read_layer_url:
        layer = urlsplit(read_layer_url)
        if (layer.scheme != "https" or not re.fullmatch(r"services\d*\.arcgis\.com", layer.hostname or "")
                or layer.query or layer.fragment or layer.username or layer.password or layer.port
                or not re.fullmatch(r"/[^/]+/arcgis/rest/services/.+/FeatureServer/\d+/?", layer.path, re.I)):
            raise ValueError("READ_LAYER_URL must be an ArcGIS Online FeatureServer sublayer URL without a token.")
        parameters["arcgisStations"] = read_layer_url.rstrip("/")
    return urlunsplit(url._replace(query=urlencode(parameters)))


def register_app(gis, viewer_url, read_layer_url="", item_id="", title="Hydro CH Atlas"):
    url = app_url(viewer_url, read_layer_url)
    username = gis.users.me.username
    if item_id:
        item = gis.content.get(item_id)
        if not item or item.owner != username or item.type != "Web Mapping Application":
            raise ValueError("APP_ITEM_ID must be a web mapping application item you own.")
    else:
        candidates = gis.content.search(f'owner:{username} AND title:"{title}"',
                                        item_type="Web Mapping Application", max_items=50)
        item = next((candidate for candidate in candidates if candidate.title == title
                     and candidate.url and urlsplit(candidate.url).netloc == urlsplit(url).netloc), None)
    if item:
        if item.url != url and not item.update(item_properties={"url": url}):
            raise RuntimeError("ArcGIS Online could not update the application URL.")
        return item
    return gis.content.folders.get().add(item_properties={
        "title": title, "type": "Web Mapping Application", "url": url,
        "tags": ["Hydro CH", "Hydrologie", "Schweiz"],
        "snippet": "Schweizer Gewässeratlas mit Abfluss, Pegel, Temperatur und Fliessgeschwindigkeit.",
    }).result()
