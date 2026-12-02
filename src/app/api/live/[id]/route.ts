import { createClient } from "@/lib/supabase/server";
import { readMatchPanel } from "@/lib/read-match-panel";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: e } = await params;
  const match = new URL(request.url).searchParams.get("partido");
  if (!uuid.test(e) || (match !== null && !uuid.test(match)))
    return Response.json({ error: "Evento o partido inválido" }, { status: 400 });
  const c = await createClient();
  const auth = await c.auth.getUser();
  if (auth.error || !auth.data.user)
    return Response.json({ error: "Acceso requerido" }, { status: 401 });
  const { data, error } = match
    ? await readMatchPanel(c, e, match, true)
    : await c.rpc("cfp_live_read", { e });
  if (error)
    return Response.json(
      { error: "No se pudo comprobar el acceso o la disponibilidad del evento." },
      { status: error.message.startsWith("Acceso") ? 403 : 503 },
    );
  if (!data) return new Response(null, { status: 404 });
  return Response.json(data, { headers: { "Cache-Control": "private, no-store" } });
}
