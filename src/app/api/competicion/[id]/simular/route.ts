import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const output = (data: unknown, status: number) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuid.test(id)) return output({ error: "Evento no disponible." }, 404);
  if (Number(request.headers.get("content-length")) > 8192) return output({ error: "El escenario es demasiado grande." }, 413);
  const raw = await request.text();
  if (raw.length > 8192) return output({ error: "El escenario es demasiado grande." }, 413);
  let body: { revision?: unknown; scenarios?: unknown };
  try {
    body = JSON.parse(raw);
  } catch {
    return output({ error: "Escenario inválido." }, 400);
  }
  if (!body || typeof body.revision !== "number" || !Number.isInteger(body.revision) || body.revision < 0 ||
    body.revision > 2147483647 || !Array.isArray(body.scenarios) || body.scenarios.length > 8)
    return output({ error: "Escenario inválido." }, 400);
  const { url, publishableKey } = getSupabaseConfig();
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.rpc("cfp_simulate_league", { e: id, expected: body.revision, scenarios: body.scenarios });
  if (error) return output({ error: "El cálculo no está disponible. Vuelve a intentarlo." }, 503);
  if (!data) return output({ error: "Evento no disponible." }, 404);
  return output(data, data.stale ? 409 : data.error ? 422 : 200);
}
