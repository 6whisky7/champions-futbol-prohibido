import { verify, type KeyObject } from "node:crypto";

export const kickStatusEvent = "livestream.status.updated";
export const kickMessageId = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const rfc3339 = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function instant(value: unknown) {
  if (typeof value !== "string" || !rfc3339.test(value) || !Number.isFinite(Date.parse(value))) return null;
  return new Date(value).toISOString();
}

export function kickDeliveryRecent(value: string, now = Date.now()) {
  const time = instant(value);
  return time !== null && Date.parse(time) >= now - 10 * 60000 && Date.parse(time) <= now + 60000;
}

export function verifyKickDelivery(key: KeyObject, id: string, stamp: string, body: Uint8Array, signature: string) {
  if (key.asymmetricKeyType !== "rsa" || !/^[A-Za-z0-9+/]{64,1024}={0,2}$/.test(signature)) return false;
  return verify("RSA-SHA256", Buffer.concat([Buffer.from(id + "." + stamp + "."), body]), key, Buffer.from(signature, "base64"));
}

export function parseKickStatus(input: unknown, now = Date.now()) {
  if (!input || typeof input !== "object") return null;
  const data = input as { broadcaster?: { user_id?: number; channel_slug?: string }; is_live?: boolean; started_at?: string; ended_at?: string | null };
  const channel = data.broadcaster?.user_id;
  if (typeof channel !== "number" || !Number.isSafeInteger(channel) || channel <= 0 ||
      typeof data.broadcaster?.channel_slug !== "string" || data.broadcaster.channel_slug.toLowerCase() !== "whiskyzc1" ||
      typeof data.is_live !== "boolean") return null;
  const started = instant(data.started_at), ended = instant(data.ended_at);
  if (!started || Date.parse(started) > now + 120000 ||
      (data.is_live ? data.ended_at !== null : !ended || Date.parse(ended) < Date.parse(started) || Date.parse(ended) > now + 120000)) return null;
  return { channel, live: data.is_live, started, ended };
}
