import { createHmac } from "node:crypto";
import { isIP, SocketAddress } from "node:net";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { communityAction, idPattern, ideaSorts, ideasCategories, reportReasons, type CommunityAction } from "@/lib/whisky-community";

const cached = { headers: { "Cache-Control": "public, max-age=0, s-maxage=20" } };
const privateResponse = { "Cache-Control": "no-store" };

function publicClient() {
  const { url, publishableKey } = getSupabaseConfig();
  return createClient(url, publishableKey, { auth: { persistSession: false, autoRefreshToken: false } });
}
const fail = (error: string, status: number) => Response.json({ error }, { status, headers: privateResponse });

export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const resource = params.get("recurso") ?? "ideas";
    const client = publicClient();
    const deadline = AbortSignal.timeout(3000);
    if (resource === "jornada") {
      const e = params.get("evento") ?? "";
      const r = params.get("jornada") ?? "";
      if (!idPattern.test(e) || !/^[1-9][0-9]{0,4}$/.test(r)) return fail("Revisa la jornada.", 400);
      const { data, error } = await client.rpc("cfp_individual", { e, r: Number(r), admin: false }).abortSignal(deadline);
      if (error) return fail("No se pudo consultar la votación.", 503);
      return Response.json(data?.poll ? {
        poll: data.poll, now: data.now, people: data.players.filter((p: { m: number | null }) => p.m),
      } : null, { headers: privateResponse });
    }
    if (resource === "avisos") {
      const { data, error } = await client.rpc("cfp_community_notices").abortSignal(deadline);
      return error ? fail("No se pudieron consultar los avisos.", 503) : Response.json(data ?? [], cached);
    }
    if (resource === "previa") {
      const e = params.get("evento") ?? "", mid = params.get("partido") ?? "";
      if (!idPattern.test(e) || !idPattern.test(mid)) return fail("Partido no disponible.", 404);
      const {data,error}=await client.rpc("cfp_match_preview",{e,mid}).abortSignal(deadline);
      return error ? fail("Previa no disponible.",503) : Response.json(data,{headers:privateResponse});
    }
    if (resource === "prediccion") {
      const e = params.get("evento") ?? "", mid = params.get("partido") ?? "";
      if (!idPattern.test(e) || !idPattern.test(mid)) return fail("Partido no disponible.", 404);
      const { data, error } = await client.rpc("cfp_community_prediction", { e, mid }).abortSignal(deadline);
      return error ? fail("No se pudo consultar la predicción.", 503) : Response.json(data, cached);
    }
    const sort = params.get("orden") ?? "recent", page = params.get("pagina") ?? "0";
    if (resource !== "ideas" || !Object.hasOwn(ideaSorts, sort) || !/^(?:[0-9]|[1-4][0-9])$/.test(page))
      return fail("Vista no disponible.", 400);
    const { data, error } = await client.rpc("cfp_community_list", { order_by: sort, page: Number(page) }).abortSignal(deadline);
    return error ? fail("No se pudieron consultar las propuestas.", 503) : Response.json(data, cached);
  } catch {
    return fail("Comunidad no disponible. Vuelve a intentarlo.", 503);
  }
}

async function smallJson(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw Error("missing body");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0, raw = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4096) throw Error("body too long");
      raw += decoder.decode(value, { stream: true });
    }
    const parsed = JSON.parse(raw + decoder.decode());
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("body shape");
    return parsed;
  } finally {
    await reader.cancel().catch(() => {});
  }
}

function publicInput(op: CommunityAction, input: unknown) {
  if (!input || typeof input !== "object" || Array.isArray(input)) return null;
  const object = input as Record<string, unknown>;
  const fields: Record<string, string | number> = {};
  for (const field of communityAction[op]) {
    const value = object[field];
    if (field === "direction" && (value === 1 || value === -1)) fields[field] = value;
    else if (typeof value === "string") fields[field] = value.normalize("NFKC").replace(/[\p{Cf}]/gu, "").trim();
    else return null;
  }
  if (op === "ballot" || op === "matchday") {
    if (!idPattern.test(String(fields.event)) || ![fields.round, fields.version].every(n => /^[1-9][0-9]{0,5}$/.test(String(n)))) return null;
    if (op === "matchday" && !/^[a-f0-9]{32}$/.test(String(fields.choice))) return null;
  }
  if (op === "predict" && (!idPattern.test(String(fields.event)) || !idPattern.test(String(fields.match)) ||
    !["home", "away"].includes(String(fields.side)))) return null;
  if ((op === "vote" || op === "report") && !idPattern.test(String(fields.id))) return null;
  if (op === "vote" && fields.direction !== 1 && fields.direction !== -1) return null;
  if (op === "report" && !Object.hasOwn(reportReasons, fields.reason)) return null;
  if (op === "suggest" && (!Object.hasOwn(ideasCategories, fields.category) ||
      String(fields.title).length < 5 || String(fields.title).length > 80 ||
      String(fields.body).length < 15 || String(fields.body).length > 500)) return null;
  return fields;
}

export async function POST(request: Request) {
  const hosted = process.env.VERCEL === "1";
  const host = request.headers.get(hosted ? "x-forwarded-host" : "host") ?? "";
  const local = /^(localhost|127\.0\.0\.1):\d+$/.test(host);
  const origin = host && (hosted ? "https://" : "http://") + host;
  if ((!hosted && !local) || request.headers.get("origin") !== origin ||
      request.headers.get("content-type")?.split(";")[0].toLowerCase().trim() !== "application/json")
    return fail("Usa el formulario de Comunidad.", 403);
  const secret = process.env.CFP_SUBMISSION_HMAC_KEY;
  if (!secret || secret.length < 32) return fail("La participación todavía no está habilitada.", 503);
  const address = hosted ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim() : "127.0.0.1";
  if (!address || !isIP(address)) return fail("No se pudo validar la conexión.", 403);
  let body: Record<string, unknown>;
  try { body = await smallJson(request); } catch { return fail("Revisa los datos enviados.", 400); }
  const { action, key, visitor } = body;
  if (typeof action !== "string" || !Object.hasOwn(communityAction, action) || typeof key !== "string" ||
    typeof visitor !== "string" || !idPattern.test(key) || !idPattern.test(visitor)) return fail("Solicitud inválida.", 400);
  const payload = publicInput(action as CommunityAction, body.payload);
  if (!payload) return fail("Revisa los datos del formulario.", 400);
  const hash = (input: string) => createHmac("sha256", secret).update(input).digest("hex");
  const issued = Math.floor(Date.now() / 1000);
  const ip = new SocketAddress({ address, family: isIP(address) === 6 ? "ipv6" : "ipv4" }).address;
  const browser = hash((action === "matchday" || action === "ballot" ? "day-session\n" : "community-browser\n") + visitor);
  const network = hash("community-network\n" + Math.floor(issued / 86400) + "\n" + ip);
  const raw = JSON.stringify(payload);
  const proof = hash(["community-v1", action, key, browser, network, issued, raw].join("\n"));
  try {
    const { data, error } = await publicClient().rpc("cfp_community_command",
      { op: action, k: key, browser, network, issued, raw, proof }).abortSignal(AbortSignal.timeout(3000));
    if (error || !data) return fail("No se pudo confirmar el envío. Puedes reintentar.", 503);
    return Response.json(data, { status: data.limited ? 429 : data.retry ? 409 : data.error ? 400 : 200, headers: privateResponse });
  } catch {
    return fail("No se pudo confirmar el envío. Puedes reintentar.", 503);
  }
}
