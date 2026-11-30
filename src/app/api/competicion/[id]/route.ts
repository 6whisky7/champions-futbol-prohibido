import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const scope = new URL(request.url).searchParams.get("vista") ?? "competition";
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
      !["score", "competition", "bracket"].includes(scope)) return new Response(null, { status: 400 });
  const { url, publishableKey } = getSupabaseConfig();
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const { data, error } = await client.rpc("cfp_match_feed", { e: id, scope });
  if (error) return new Response(null, { status: 503 });
  if (!data) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(data, { headers: { "Cache-Control": "public, max-age=0, s-maxage=1" } });
}
