type SourceFeature = {
  id: number;
  geometry: { coordinates: [number, number] };
  properties: Record<string, string | number | null>;
};

function lv95ToWgs84(easting: number, northing: number) {
  const y = (easting - 2_600_000) / 1_000_000;
  const x = (northing - 1_200_000) / 1_000_000;
  const longitude = (2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y * y * y) * 100 / 36;
  const latitude = (16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x * x * x) * 100 / 36;
  return { longitude, latitude };
}

function numeric(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const parsed = Number.parseFloat(value.replace("’", "").replace("'", ""));
  return Number.isFinite(parsed) ? parsed : null;
}

function levelFromIcon(icon: unknown) {
  const match = typeof icon === "string" ? icon.match(/level_(\d)$/) : null;
  return ({ "1": "very_low", "2": "low", "3": "normal", "4": "high", "5": "very_high" } as Record<string, string>)[match?.[1] ?? ""] ?? "no_data";
}


export function normalizeStations(features:SourceFeature[]) {
    const stations = features.map((feature) => {
      const p = feature.properties;
      const unit=String(p.unit_short ?? p.unit ?? '');
      const factor=p.kind!=='lake'&&unit==='l/s'?.001:1;
      const isQ=['l/s','m3/s','m³/s'].includes(unit);const primary=p.kind==='lake'||isQ;
      const quantity=(value:unknown)=>{const n=numeric(value);return n===null?null:n*factor;};
      const [easting, northing] = feature.geometry.coordinates;
      return {
        id: feature.id,
        key: String(p.key ?? feature.id),
        name: String(p.name ?? p.label ?? "Messstation"),
        waterbody: String(p.hydro_body_name ?? ""),
        kind: p.kind === "lake" ? "lake" : "river",
        ...lv95ToWgs84(easting, northing),
        status: levelFromIcon(p.icon),
        value: primary?quantity(p.last_value):null,
        unit: p.kind!=='lake'&&!isQ?'m³/s':factor===.001?'m³/s':unit,
        measuredAt: primary&&typeof p.last_measured_at === "string" ? p.last_measured_at : null,
        min24h: primary?quantity(p.min_24h):null,
        mean24h: primary?quantity(p.mean_24h):null,
        max24h: primary?quantity(p.max_24h):null,
        level: numeric(p.sensor_waterlevel_last_value??(!isQ?p.last_value:null))===null?null:{value:numeric(p.sensor_waterlevel_last_value??(!isQ?p.last_value:null)),unit:'m ü. M.',measuredAt:String(p.sensor_waterlevel_measured_at??p.last_measured_at??'')},
        waterLevel: typeof p.sensor_waterlevel_last_value === "string" ? p.sensor_waterlevel_last_value : null,
        discharge: typeof p.sensor_discharge_last_value === "string" ? p.sensor_discharge_last_value : null,
        thresholds: [quantity(p.wl_1), quantity(p.wl_2), quantity(p.wl_3), quantity(p.wl_4)],
        failure: typeof p.failure_text === "string" ? p.failure_text : null,
      };
    }).sort((a, b) => a.name.localeCompare(b.name, "de-CH"));
    const updatedAt = stations.map((station) => station.measuredAt).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;

return {stations,updatedAt};
}
