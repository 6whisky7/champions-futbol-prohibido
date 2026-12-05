import "server-only";
import { createHash } from "node:crypto";
import { unstable_cache } from "next/cache";
import { analyticsRoutePath, isPublicAnalyticsPath } from "./public-analytics-path";

const api = "https://api.vercel.com/v1/query/web-analytics/visits/";
const projectId = "prj_M0dap7ktNd2MYyBovrpgRc9wO8ov";
const teamId = "team_YXHiBd9jeKRbZYx483DnYPEn";
const freshness = 600;
const inFlight = new Map<string, Promise<Reading>>();
const recent = new Map<string, { value: Reading; checkedAt: number }>();
const coolDown = new Map<string, { until: number; state: Failure }>();

export const dimensions = {
  country: "País",
  deviceType: "Dispositivo",
  browserName: "Navegador",
  osName: "Sistema operativo",
  referrerHostname: "Sitio de origen",
} as const;
export type TrafficDimension = keyof typeof dimensions;
export type TrafficPeriod = 1 | 7 | 30;
type Totals = { visitors: number; pageviews: number };
type Row = Totals & { label: string };
type Query = "count" | "day" | "route" | TrafficDimension;
type Reading = { rows: Row[]; at: string };
type QueryResult = Reading & { stale?: boolean };
type Failure = "token" | "permiso" | "limite" | "api";

export class TrafficError extends Error {
  constructor(readonly state: Failure, readonly retryAfter = 60) {
    super(state);
  }
}

const date = (time: Date) => time.toISOString().slice(0, 10);
const dayMs = 86400000;
export function trafficRange(now: Date, days: TrafficPeriod) {
  const end = Date.parse(date(now));
  const start = end - (days - 1) * dayMs;
  return {
    since: date(new Date(start)), until: date(new Date(end)),
    previousSince: date(new Date(start - days * dayMs)), previousUntil: date(new Date(start - dayMs)),
  };
}

function validCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

async function fetchTraffic(token: string, query: Query, since: string, until: string): Promise<Reading> {
  // Vercel treats count and daily ranges as inclusive dates, but rounds other groupings to the hour.
  const end = query === "count" || query === "day" ? until : `${until}T23:59:59Z`;
  const params = new URLSearchParams({
    projectId, teamId, since, until: end, filter: "environment eq 'production'",
  });
  if (query !== "count") {
    params.set("by", query === "route" ? "requestPath" : query);
    params.set("limit", query === "day" ? "30" : query === "route" ? "15" : "8");
  }
  const response = await fetch(api + (query === "count" ? "count?" : "aggregate?") + params, {
    method: "GET", headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(3200),
  });
  if (!response.ok) {
    if (response.status === 401) throw new TrafficError("token");
    if (response.status === 402 || response.status === 403) throw new TrafficError("permiso");
    if (response.status === 429) {
      const wait = response.headers.get("Retry-After");
      const seconds = wait && /^\d+$/.test(wait) ? Number(wait) : wait ? Math.ceil((Date.parse(wait) - Date.now()) / 1000) : 60;
      throw new TrafficError("limite", Math.max(60, Math.min(900, Number.isFinite(seconds) ? seconds : 60)));
    }
    throw new TrafficError("api");
  }
  const { data } = await response.json() as { data?: unknown };
  if (query === "count" ? !data || typeof data !== "object" || Array.isArray(data) : !Array.isArray(data)) throw new TrafficError("api");
  const entries = (query === "count" ? [data] : data) as unknown[];
  const rows = entries.flatMap(entry => {
    if (!entry || typeof entry !== "object") return [];
    const value = entry as Record<string, unknown>;
    const group = query === "count" ? "total" : value[query === "day" ? "timestamp" : query === "route" ? "requestPath" : query] ?? "Sin clasificar";
    if (!validCount(value.visitors) || !validCount(value.pageviews) || typeof group !== "string") return [];
    if (query === "day" && !/^\d{4}-\d{2}-\d{2}T/.test(group)) return [];
    if (query === "route" && group !== "Others" && !isPublicAnalyticsPath(
      group.replace(/\[(?:id|team|match)\]/g, "00000000-0000-0000-0000-000000000000"),
    )) return [];
    if (query === "referrerHostname" && !/^[a-z0-9.-]+$/i.test(group) && !["Others", "Sin clasificar"].includes(group)) return [];
    const label = query === "route" && group !== "Others" ? analyticsRoutePath(group) : group.slice(0, 110);
    return [{ label, visitors: value.visitors, pageviews: value.pageviews }];
  });
  if (query === "count" && !rows.length) throw new TrafficError("api");
  return { rows, at: new Date().toISOString() };
}

async function read(token: string, query: Query, since: string, until: string): Promise<QueryResult> {
  const fingerprint = createHash("sha256").update(token).digest("hex");
  const key = [fingerprint, query, since, until].join("/");
  const fallback = recent.get(key);
  const now = Date.now();
  if (fallback && now - fallback.checkedAt < freshness * 1000) return fallback.value;
  const paused = coolDown.get(key);
  if (paused && now < paused.until) {
    if (fallback && (paused.state === "limite" || paused.state === "api")) return { ...fallback.value, stale: true };
    throw new TrafficError(paused.state);
  }
  const cached = unstable_cache(() => fetchTraffic(token, query, since, until),
    ["cfp-vercel-web-analytics", key], { revalidate: freshness });
  const pending = inFlight.get(key) ?? cached();
  inFlight.set(key, pending);
  try {
    const value = await pending;
    coolDown.delete(key);
    if (recent.size >= 75 && !recent.has(key)) recent.delete(recent.keys().next().value!);
    recent.set(key, { value, checkedAt: now });
    return value;
  } catch (error) {
    const failure = error instanceof TrafficError ? error : new TrafficError("api");
    if (coolDown.size >= 75 && !coolDown.has(key)) coolDown.delete(coolDown.keys().next().value!);
    coolDown.set(key, { state: failure.state, until: now + failure.retryAfter * 1000 });
    if (fallback && (failure.state === "limite" || failure.state === "api")) return { ...fallback.value, stale: true };
    throw failure;
  } finally {
    if (inFlight.get(key) === pending) inFlight.delete(key);
  }
}

export async function vercelTraffic(days: TrafficPeriod, dimension: TrafficDimension) {
  const token = process.env.VERCEL_ANALYTICS_API_TOKEN?.trim();
  if (!token) return { state: "sin-configurar" } as const;
  const now = new Date();
  const { since, until, previousSince, previousUntil } = trafficRange(now, days);
  try {
    const [total, daily, pages] = await Promise.all([
      read(token, "count", since, until), read(token, "day", since, until), read(token, "route", since, until),
    ]);
    const [breakdown, prior] = await Promise.allSettled([
      read(token, dimension, since, until),
      days === 30 ? Promise.resolve(null) : read(token, "count", previousSince, previousUntil),
    ]);
    const extra = breakdown.status === "fulfilled" ? breakdown.value : null;
    const previous = prior.status === "fulfilled" ? prior.value : null;
    return {
      state: "ok", total: total.rows[0], daily: daily.rows.toSorted((a,b) => a.label.localeCompare(b.label)),
      pages: pages.rows, breakdown: extra?.rows ?? null, previous: previous?.rows[0] ?? null,
      at: [total.at, daily.at, pages.at, extra?.at, previous?.at].filter((date): date is string => Boolean(date)).sort()[0],
      stale: [total.stale, daily.stale, pages.stale, extra?.stale, previous?.stale].some(Boolean),
    } as const;
  } catch (error) {
    return { state: error instanceof TrafficError ? error.state : "api" } as const;
  }
}
