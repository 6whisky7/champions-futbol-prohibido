import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { projectMatchPanel } from "@/lib/read-match-panel";
import { feedHeaders, seenFeed } from "@/lib/feed-response";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const query = new URL(request.url).searchParams;
  const scope = query.get("vista") ?? "competition";
  const match = query.get("partido");
  if (!uuid.test(id) || (match !== null && !uuid.test(match)) || !["score", "competition", "bracket", "standings"].includes(scope))
    return new Response(null, { status: 400 });
  const { url, publishableKey } = getSupabaseConfig();
  const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  if (!match && scope !== "score") {
    const seen = seenFeed(request);
    const { data, error } = scope === "standings"
      ? await client.rpc("cfp_standings_poll", { e: id, seen })
      : await client.rpc("cfp_match_feed_idle", { e: id, scope, seen });
    const headers = feedHeaders(data?.stamp);
    if (error) return new Response(null, { status: 503, headers });
    if (!data) return new Response(null, { status: 404, headers });
    if (data.unchanged) return new Response(null, { status: 304, headers });
    if (!data.feed) return new Response(null, { status: 404, headers });
    return Response.json(data.feed, { headers });
  }
  if (match) {
    const { data, error } = await client.rpc("cfp_match_panel_poll", { e: id, mid: match, seen: seenFeed(request) });
    const headers = feedHeaders(data?.stamp);
    if (error) return new Response(null, { status: 503, headers });
    if (data?.unchanged) return new Response(null, { status: 304, headers });
    const panel = data?.panel && projectMatchPanel(data.panel, match).data;
    return panel ? Response.json(panel, { headers }) : new Response(null, { status: 404, headers });
  }
  const { data, error } = await client.rpc("cfp_match_feed", { e: id, scope });
  if (error) return new Response(null, { status: 503 });
  if (!data) return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}
