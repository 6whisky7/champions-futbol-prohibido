import { currentPublicEventId } from "@/lib/public-competition";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const lookup = new URL(request.url).searchParams.has("consulta");
  try {
    const id = await currentPublicEventId();
    const href = id ? "/eventos/" + id : "/eventos?sin-actual=1";
    if (lookup) return Response.json({ id: id ?? null, href }, {
      headers: { "Cache-Control": "public, max-age=30, s-maxage=30" },
    });
    return Response.redirect(new URL(href, request.url), 307);
  } catch {
    if (lookup) return Response.json({ error: "Evento actual no disponible" }, { status: 503 });
    return Response.redirect(new URL("/eventos?sin-actual=error", request.url), 307);
  }
}
