import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { readMatchPanel } from "@/lib/read-match-panel";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const scope = query.get("vista") ?? "competition";
  const match = query.get("partido");
  if (!uuid.test(id) || (match !== null && !uuid.test(match)) || !["score", "competition", "bracket"].includes(scope))
    return new Response(null, { status: 400 });
  const { url, publishableKey } = getSupabaseConfig();
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  if (!match && scope !== "score") {
    const etag = request.headers.get("if-none-match");
    const requested = etag?.match(/^"([0-9a-f]{32})"$/)?.[1] ?? null;
    const { data, error } = await client.rpc("cfp_match_feed_idle", { e: id, scope, seen: requested });
    const headers = new Headers({ "Cache-Control": "no-store" });
    if (error) return new Response(null, { status: 503, headers });
    if (!data) return new Response(null, { status: 404, headers });
    if (data.stamp) headers.set("ETag", '"' + data.stamp + '"');
    if (data.unchanged) return new Response(null, { status: 304, headers });
    if (!data.feed) return new Response(null, { status: 404, headers });
    return Response.json(data.feed, { headers });
  }
  const { data, error } = match
    ? await readMatchPanel(client, id, match)
    : await client.rpc("cfp_match_feed", { e: id, scope });
  if (error) return new Response(null, { status: 503 });
  if (!data) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}
