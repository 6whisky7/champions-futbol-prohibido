import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { url, publishableKey } = getSupabaseConfig();
    const client = createClient(url, publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.rpc("cfp_kick_notice").abortSignal(AbortSignal.timeout(2500));
    if (error) throw new Error("Aviso no disponible");
    return Response.json({ liveUntil: data ?? null }, {
      headers: { "Cache-Control": "public, max-age=15, s-maxage=15" },
    });
  } catch {
    return Response.json({ liveUntil: null }, {
      status: 503,
      headers: { "Cache-Control": "no-store" },
    });
  }
}
