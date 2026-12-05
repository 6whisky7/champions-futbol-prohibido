import { createHmac } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { kickConfigured, kickPublicKey } from "@/lib/kick-api";
import { kickDeliveryRecent, kickMessageId, kickStatusEvent, parseKickStatus, verifyKickDelivery } from "@/lib/kick-webhook";

async function readBody(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let total = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, total);
      total += value.byteLength;
      if (total > 8192) return null;
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
}

const empty = (status: number) => new Response(null, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request) {
  if (!kickConfigured()) return empty(503);
  const id = request.headers.get("Kick-Event-Message-Id") ?? "";
  const stamp = request.headers.get("Kick-Event-Message-Timestamp") ?? "";
  const signature = request.headers.get("Kick-Event-Signature") ?? "";
  if (request.headers.get("Kick-Event-Type") !== kickStatusEvent || request.headers.get("Kick-Event-Version") !== "1" ||
      !kickMessageId.test(id) || !/^[A-Za-z0-9+/]{64,1024}={0,2}$/.test(signature)) return empty(400);
  if (!kickDeliveryRecent(stamp)) return empty(204);
  const body = await readBody(request).catch(() => null);
  if (!body) return empty(400);
  let snapshot;
  try { snapshot = parseKickStatus(JSON.parse(body.toString("utf8"))); } catch { return empty(400); }
  if (!snapshot) return empty(400);
  try {
    if (!verifyKickDelivery(await kickPublicKey(), id, stamp, body, signature)) return empty(401);
    const { url, publishableKey } = getSupabaseConfig();
    const client = createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const issued = Math.floor(Date.now() / 1000), raw = JSON.stringify(snapshot);
    const proof = createHmac("sha256", process.env.CFP_SUBMISSION_HMAC_KEY!).update(["kick-v1", id, issued, raw].join("\n")).digest("hex");
    const { error, data } = await client.rpc("cfp_kick_delivery", { message_id: id, issued, raw, proof }).abortSignal(AbortSignal.timeout(3000));
    if (error) return empty(503);
    return empty(data === "invalid" ? 401 : 204);
  } catch {
    return empty(503);
  }
}
