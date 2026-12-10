export const dynamic = "force-dynamic";

type PlotTrace = { name?: string; x?: string[]; y?: Array<number | null>; line?: { color?: string } };

function downsample(x: string[], y: Array<number | null>, maxPoints = 420) {
  const valid = x.map((time, index) => ({ time, value: y[index] })).filter((point): point is { time: string; value: number } => typeof point.value === "number" && Number.isFinite(point.value));
  if (valid.length <= maxPoints) return valid;
  const stride = Math.ceil(valid.length / maxPoints);
  const sampled = valid.filter((_, index) => index % stride === 0);
  const last = valid.at(-1);
  if (last && sampled.at(-1)?.time !== last.time) sampled.push(last);
  return sampled;
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!/^\d{4}$/.test(id)) return Response.json({ error: "Invalid station id" }, { status: 400 });
  const range = new URL(request.url).searchParams.get("range") === "40d" ? "40days" : "7days";
  const sourceUrl = `https://www.hydrodaten.admin.ch/plots/p_q_${range}/${id}_p_q_${range}_de.json`;

  try {
    const response = await fetch(sourceUrl, { headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`BAFU responded with ${response.status}`);
    const payload = await response.json() as { plot?: { layout?: { title?: string }; data?: PlotTrace[] } };
    const traces = (payload.plot?.data ?? [])
      .filter((trace) => Array.isArray(trace.x) && Array.isArray(trace.y) && (trace.name === "Abfluss" || trace.name === "Wasserstand" || trace.name === "Wassertemperatur"))
      .map((trace) => ({
        name: trace.name ?? "Messwert",
        unit: trace.name === "Abfluss" ? "m³/s" : trace.name === "Wassertemperatur" ? "°C" : "m ü. M.",
        color: trace.name === "Abfluss" ? "#087f8c" : "#3277a8",
        points: downsample(trace.x ?? [], trace.y ?? []),
      }));

    return Response.json({
      title: payload.plot?.layout?.title ?? `Station ${id}`,
      traces,
      updatedAt: traces.flatMap((trace) => trace.points.map((point) => point.time)).sort().at(-1) ?? null,
    }, { headers: { "Cache-Control": "public, max-age=120, s-maxage=300, stale-while-revalidate=900" } });
  } catch {
    return Response.json({ error: "BAFU time series unavailable" }, { status: 502 });
  }
}
