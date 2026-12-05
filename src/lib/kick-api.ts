import "server-only";

import { createPublicKey } from "node:crypto";
import { kickStatusEvent } from "./kick-webhook";

const origin = "https://api.kick.com";
export const kickConfigured = () => Boolean(process.env.CFP_KICK_CLIENT_ID && process.env.CFP_KICK_CLIENT_SECRET &&
  (process.env.CFP_SUBMISSION_HMAC_KEY?.length ?? 0) >= 32);

async function responseJson<T>(url: string, options: RequestInit = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(3500), cache: "no-store", redirect: "error" });
  if (!response.ok) throw new Error(response.status === 401 || response.status === 403 ? "authorization" : "api_error");
  return await response.json() as T;
}

let cachedToken: { value: string; until: number } | undefined;
async function appToken() {
  if (!kickConfigured()) throw Error("authorization");
  if (cachedToken && cachedToken.until > Date.now()) return cachedToken.value;
  const data = await responseJson<{ access_token?: string; expires_in?: number }>("https://id.kick.com/oauth/token", {
    method: "POST", body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: process.env.CFP_KICK_CLIENT_ID!,
      client_secret: process.env.CFP_KICK_CLIENT_SECRET!,
    }),
  });
  if (!data.access_token || !Number.isFinite(data.expires_in)) throw Error("authorization");
  cachedToken = { value: data.access_token, until: Date.now() + Math.max(0, Number(data.expires_in) - 60) * 1000 };
  return cachedToken.value;
}

let keyCache: { until: number; promise: Promise<ReturnType<typeof createPublicKey>> } | undefined;
export function kickPublicKey() {
  if (keyCache && keyCache.until > Date.now()) return keyCache.promise;
  const promise = (async () => {
    const response = await fetch(origin + "/public/v1/public-key", {
      signal: AbortSignal.timeout(3500), cache: "no-store", redirect: "error",
    });
    if (!response.ok) throw Error("api_error");
    const raw = await response.text();
    if (raw.length > 4096) throw Error("invalid_key");
    const key = createPublicKey(raw.trim().startsWith("{") ? JSON.parse(raw).data?.public_key : raw);
    if (key.asymmetricKeyType !== "rsa") throw Error("invalid_key");
    return key;
  })();
  keyCache = { until: Date.now() + 300000, promise };
  void promise.catch(() => { if (keyCache?.promise === promise) keyCache.until = Date.now() + 10000; });
  return promise;
}

export async function subscribeKickChannel() {
  const headers = { Authorization: "Bearer " + await appToken(), Accept: "application/json" };
  const channels = await responseJson<{ data?: { broadcaster_user_id: number; slug: string }[] }>(
    origin + "/public/v1/channels?slug=whiskyzc1", { headers },
  );
  const id = channels.data?.find((channel) => channel.slug === "whiskyzc1")?.broadcaster_user_id;
  if (!Number.isSafeInteger(id) || !id || id <= 0) throw Error("unknown_channel");
  const subscriptions = origin + "/public/v1/events/subscriptions";
  const { data } = await responseJson<{ data?: { event: string; version: number; broadcaster_user_id: number; method: string }[] }>(
    subscriptions + "?broadcaster_user_id=" + id, { headers },
  );
  if (!Array.isArray(data)) throw Error("api_error");
  if (!data.some((item) => item.event === kickStatusEvent && item.version === 1 && item.method === "webhook" && item.broadcaster_user_id === id)) {
    const created = await responseJson<{ data?: { subscription_id?: string; name?: string; version?: number; error?: string }[] }>(subscriptions, {
      method: "POST", headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ broadcaster_user_id: id, events: [{ name: kickStatusEvent, version: 1 }], method: "webhook" }),
    });
    if (!created.data?.some((result) => result.name === kickStatusEvent && result.version === 1 && result.subscription_id && !result.error))
      throw Error("api_error");
  }
  return id;
}

export async function readKickStream(channel: number) {
  const headers = { Authorization: "Bearer " + await appToken(), Accept: "application/json" };
  const observed = new Date().toISOString();
  const { data } = await responseJson<{ data?: { broadcaster_user: { id: number }; channel: { slug: string }; started_at: string }[] }>(
    origin + "/public/v1/users/livestreams?user_id=" + channel, { headers },
  );
  if (!Array.isArray(data) || data.length > 1) throw Error("api_error");
  if (data.length === 0) return { observed, started: null };
  const [stream] = data;
  if (stream.broadcaster_user?.id !== channel || stream.channel?.slug !== "whiskyzc1" ||
      !Number.isFinite(Date.parse(stream.started_at))) throw Error("api_error");
  return { observed, started: new Date(stream.started_at).toISOString() };
}
