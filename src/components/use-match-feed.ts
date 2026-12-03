"use client";

import { useEffect, useState } from "react";

type Timed = { now: string };
export type TimedSample<T extends Timed> = { data: T; received: number | null };

export function useMatchFeed<T extends Timed>(
  url: string,
  initial: T,
  frequent: (data: T) => boolean,
  activeInterval = 1500,
  idleInterval = 4500,
) {
  const [result, setResult] = useState<{ url: string; sample: TimedSample<T> }>();
  const [unavailable, setUnavailable] = useState(false);
  const [offline, setOffline] = useState(false);
  const sample = result?.url === url && result.sample.data.now >= initial.now
    ? result.sample : { data: initial, received: null };

  useEffect(() => {
    let running: AbortController | undefined;
    let timer: number | undefined;
    let latest = "";
    let etag: string | null = null;
    let disposed = false;

    async function refresh() {
      if (disposed || running || document.hidden) return;
      const request = new AbortController();
      running = request;
      const sent = performance.now();
      let delay = idleInterval;
      try {
        const response = await fetch(url, { signal: request.signal, credentials: "same-origin", headers: etag ? { "If-None-Match": etag } : undefined });
        if (response.status === 304) {
          if (!disposed && !request.signal.aborted) setOffline(false);
          return;
        }
        if (response.status === 404) {
          if (!disposed && !request.signal.aborted) setUnavailable(true);
          return;
        }
        if (!response.ok) throw new Error("Sin actualización");
        const data: T = await response.json();
        if (typeof data.now !== "string" || !Number.isFinite(Date.parse(data.now))) throw new Error("Hora de servidor inválida");
        if (request.signal.aborted || disposed) return;
        etag = response.headers.get("etag");
        delay = frequent(data) ? activeInterval : idleInterval;
        if (data.now > latest) {
          latest = data.now;
          const received = (performance.now() + sent) / 2;
          setResult({ url, sample: { data, received } });
        }
        setUnavailable(false);
        setOffline(false);
      } catch {
        if (!request.signal.aborted && !disposed) setOffline(true);
      } finally {
        if (running === request) {
          running = undefined;
          if (!disposed && !document.hidden) timer = window.setTimeout(refresh, delay);
        }
      }
    }

    function wake() {
      window.clearTimeout(timer);
      if (document.hidden) {
        const old = running;
        running = undefined;
        old?.abort();
        return;
      }
      void refresh();
    }
    function disconnect() {
      setOffline(true);
    }

    wake();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    window.addEventListener("cfp-team-refresh", wake);
    window.addEventListener("offline", disconnect);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      running?.abort();
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.removeEventListener("cfp-team-refresh", wake);
      window.removeEventListener("offline", disconnect);
    };
  }, [url, frequent, activeInterval, idleInterval]);

  return { sample, offline, unavailable };
}

export function useServerTime(now: string, received: number | null, ticking: boolean) {
  const [frame, setFrame] = useState<{ anchor: string; ms: number }>();
  const estimated = frame?.anchor === now ? frame.ms : Date.parse(now);
  useEffect(() => {
    const at = received ?? performance.now();
    const from = Date.parse(now);
    if (!ticking) return;
    function tick() {
      if (!document.hidden) setFrame({ anchor: now, ms: from + Math.max(0, performance.now() - at) });
    }
    const id = window.setInterval(tick, 135);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [now, received, ticking]);
  return estimated;
}
