import { STATUS, type Station } from './hydrology.ts';

export function arcgisStationLayer(raw: string | null) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || !/^services\d*\.arcgis\.com$/i.test(url.hostname) ||
        url.port || url.username || url.password ||
        !/^\/[^/]+\/arcgis\/rest\/services\/.+\/FeatureServer\/\d+\/?$/i.test(url.pathname)) return null;
    return url.origin + url.pathname.replace(/\/$/, '');
  } catch {
    return null;
  }
}

function readStation(raw: string): Station | null {
  try {
    const station = JSON.parse(raw) as Station;
    if (!station || typeof station.key !== 'string' || typeof station.name !== 'string' ||
        !Number.isFinite(station.longitude) || !Number.isFinite(station.latitude) ||
        !Object.hasOwn(STATUS, station.status) || !Array.isArray(station.thresholds)) return null;
    if (station.sourceUrl && !/^https?:\/\//i.test(station.sourceUrl)) delete station.sourceUrl;
    return station;
  } catch {
    return null;
  }
}

export async function fetchArcgisStations(layer: string) {
  const stations: Station[] = [];
  for (let offset = 0; offset < 5000;) {
    const query = new URL(layer + '/query');
    query.search = new URLSearchParams({
      f: 'json', where: '1=1', outFields: 'atlas_json', returnGeometry: 'false',
      orderByFields: 'OBJECTID ASC', resultOffset: String(offset), resultRecordCount: '500',
    }).toString();
    const response = await fetch(query, { signal: AbortSignal.timeout(12000), cache: 'no-store' });
    if (!response.ok) throw new Error('ArcGIS-Online-Messlayer nicht erreichbar');
    const data = await response.json();
    if (data.error || !Array.isArray(data.features)) throw new Error('ArcGIS-Online-Messlayer nicht lesbar');
    for (const feature of data.features) {
      const station = readStation(feature.attributes?.atlas_json);
      if (station) stations.push(station);
    }
    if (!data.exceededTransferLimit || !data.features.length) {
      if (!stations.length) throw new Error('ArcGIS-Online-Messlayer enthält keine Atlas-Stationen');
      return stations;
    }
    offset += data.features.length;
  }
  throw new Error('ArcGIS-Online-Messlayer überschreitet das Stationslimit');
}

function newer(candidate?: string | null, current?: string | null) {
  return (Date.parse(candidate ?? '') || 0) > (Date.parse(current ?? '') || 0);
}

export function mergeArcgisStations(existing: Station[], incoming: Station[]) {
  const stations = new Map(existing.map(station => [station.key, station]));
  for (const update of incoming) {
    const previous = stations.get(update.key);
    if (!previous) {
      stations.set(update.key, update);
      continue;
    }
    const merged = newer(update.measuredAt, previous.measuredAt) ? { ...previous, ...update } : { ...previous };
    for (const field of ['temperature', 'level', 'velocity'] as const) {
      merged[field] = newer(update[field]?.measuredAt, previous[field]?.measuredAt)
        ? update[field] : previous[field] ?? update[field];
    }
    merged.reference = update.reference ?? previous.reference;
    merged.temperatureReference = update.temperatureReference ?? previous.temperatureReference;
    stations.set(update.key, merged);
  }
  return [...stations.values()].sort((a, b) => a.name.localeCompare(b.name, 'de-CH'));
}
