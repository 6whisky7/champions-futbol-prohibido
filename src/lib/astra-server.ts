import "server-only";
import { createHmac } from "node:crypto";
import { localPilot } from "./astra";
import { createClient } from "./supabase/server";
export function sign(text: string) {
  const sk = process.env.CFP_SUBMISSION_HMAC_KEY;
  if (!localPilot || !sk || sk.length < 32) throw Error("Fuera del piloto");
  return createHmac("sha256", sk).update(text).digest("hex");
}
export async function gate(op: string, d: Record<string, unknown>) {
  const client = await createClient(),
    stamp = Math.floor(Date.now() / 1000);
  const body = JSON.stringify({
    ...d,
    digest: sign("loopback" + Math.floor(stamp / 600)),
  });
  const { data, error } = await client.rpc("astra_gate", {
    op,
    body,
    stamp,
    mac: sign(["A6", op, stamp, body].join("\n")),
  });
  if (error || !data) return { error: "No se pudo confirmar la operación." };
  return data;
}
