"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

type Timed = { now: string };
export type TimedSample<T extends Timed> = { data: T; rtt?:number; received: number | null };

export function useMatchFeed<T extends Timed>(
  url: string,
  initial: T,
  interval: (data: T) => number | null,
  { enabled = true, immediate = true, accept }: { enabled?: boolean; immediate?: boolean; accept?: (current: T, incoming: T) => boolean } = {},
) {
  const [result, setResult] = useState<{ url: string; sample: TimedSample<T> }>();
  const [unavailable, setUnavailable] = useState(false);
  const [offline, setOffline] = useState(false);
  const requestRefresh = useRef<() => void>(() => {});
  const refresh = useCallback(() => requestRefresh.current(), []);
  const sample = result?.url === url && Date.parse(result.sample.data.now) >= Date.parse(initial.now)
    ? result.sample : { data: initial, received: null };
  const latestSample = useEffectEvent(() => sample.data);

  useEffect(() => {
    if (!enabled) return;
    let running: AbortController | undefined;
    let timer: number | undefined;
    let lastSent = -Infinity;
    let etag: string | null = null;
    let disposed = false;
    let refreshAfterRequest = false;
    let missing = false;

    function schedule(data: T, elapsed = 0) {
      const delay = interval(data);
      if (!disposed && !missing && !document.hidden && navigator.onLine && delay !== null)
        timer = window.setTimeout(() => { timer = undefined; void check(); }, Math.max(500, delay - elapsed));
    }

    async function check() {
      if (disposed || running || document.hidden || !navigator.onLine) return;
      const request = new AbortController();
      running = request;
      const sent = performance.now();
      lastSent = sent;
      let current = latestSample();
      try {
        const response = await fetch(url, {
          signal: AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]),
          credentials: "same-origin",
          headers: etag ? { "If-None-Match": etag } : undefined,
        });
        if (disposed || request.signal.aborted) return;
        if (response.status === 304) {
          missing = false;
          setUnavailable(false);
          setOffline(false);
          return;
        }
        if ([401, 403, 404].includes(response.status)) {
          etag = null;
          missing = true;
          setUnavailable(true);
          return;
        }
        if (!response.ok) throw new Error("Sin actualización");
        const data: T = await response.json();
        if (typeof data.now !== "string" || !Number.isFinite(Date.parse(data.now)))
          throw new Error("Hora de servidor inválida");
        if (disposed || request.signal.aborted) return;

        current = latestSample();
        if (Date.parse(data.now) >= Date.parse(current.now) && (!accept || accept(current, data))) {
          etag = response.headers.get("etag");
          current = data;
          setResult({ url, sample: { data, rtt:Math.round(performance.now()-sent), received: (performance.now() + sent) / 2 } });
        }
        missing = false;
        setUnavailable(false);
        setOffline(false);
      } catch {
        if (!request.signal.aborted && !disposed) setOffline(true);
      } finally {
        running = undefined;
        if (refreshAfterRequest) {
          refreshAfterRequest = false;
          wake(true);
        } else schedule(current, performance.now() - sent);
      }
    }

    function wake(force = false) {
      if (disposed) return;
      if (document.hidden) {
        window.clearTimeout(timer);
        return;
      }
      if (running) {
        if (force && (!accept || performance.now() - lastSent > 750)) refreshAfterRequest = true;
        return;
      }
      // Visibility and connectivity events may arrive together.
      if (!force && performance.now() - lastSent < 750) {
        if (timer === undefined) schedule(latestSample());
        return;
      }
      window.clearTimeout(timer);
      timer = undefined;
      void check();
    }

    function visibility() {
      if (document.hidden) {
        window.clearTimeout(timer);
        timer = undefined;
      } else wake(!!accept);
    }
    function disconnect() {
      window.clearTimeout(timer);
      timer = undefined;
      if (accept) running?.abort();
      setOffline(true);
    }
    function reconnect() {
      if (accept && running?.signal.aborted) refreshAfterRequest = true;
      else wake(!!accept);
    }
    function teamChanged() {
      wake(true);
    }

    requestRefresh.current = teamChanged;
    if (immediate) wake();
    else schedule(latestSample());
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("online", reconnect);
    window.addEventListener("cfp-team-refresh", teamChanged);
    window.addEventListener("offline", disconnect);
    return () => {
      disposed = true;
      requestRefresh.current = () => {};
      window.clearTimeout(timer);
      running?.abort();
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("online", reconnect);
      window.removeEventListener("cfp-team-refresh", teamChanged);
      window.removeEventListener("offline", disconnect);
    };
  }, [url, interval, enabled, immediate, accept]);

  return { sample, offline, unavailable, refresh };
}

export function useServerTime(now: string, received: number | null, ticking: boolean, frameInterval = 135) {
  const [frame, setFrame] = useState<{ anchor: string; ms: number }>();
  const estimated = frame?.anchor === now ? frame.ms : Date.parse(now);
  useEffect(() => {
    const at = received ?? performance.now();
    const from = Date.parse(now);
    if (!ticking) return;
    function tick() {
      if (!document.hidden) setFrame({ anchor: now, ms: from + Math.max(0, performance.now() - at) });
    }
    const id = window.setInterval(tick, frameInterval);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [now, received, ticking, frameInterval]);
  return estimated;
}
