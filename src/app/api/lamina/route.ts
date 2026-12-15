import { postersEnabled, localPilot } from "@/lib/astra";
import { source } from "@/laminas/source";
import { poster } from "@/laminas/render";

export async function GET(request: Request) {
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (!postersEnabled)
    return new Response(null, { status: 404, headers });
  const q = new URL(request.url).searchParams;
  if (!localPilot && q.has("demo")) return new Response(null, { status: 404, headers });
  try {
    if ([...q.keys()].some((k) => q.getAll(k).length !== 1))
      return new Response(null, { status: 404, headers });
    const data = await source(q);
    if (!data || data.people.length > 10)
      return new Response(null, { status: 404, headers });
    const wide = q.get("formato") === "h";
    const { bytes, status } = poster(
      data,
      wide,
      JSON.stringify([
        q.get("e"),
        q.get("partido"),
        q.get("periodo"),
        data.sample ? "demo" : "public",
      ]),
    );
    const png = await bytes;
    headers.set("Content-Type", "image/png");
    headers.set(
      "Content-Disposition",
      'inline; filename="cfp-' + data.kind + (wide ? "-h" : "") + '.png"',
    );
    headers.set("X-CFP-Render", status);
    headers.set("X-CFP-RSS", String(process.memoryUsage().rss));
    return new Response(new Uint8Array(png), { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
