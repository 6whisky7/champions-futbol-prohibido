"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, X } from "lucide-react";
import { kickChannelUrl } from "@/lib/community";
import { feedIntervals } from "@/lib/feed-intervals";

const dismissedKey = "cfp-kick-dismissed";

export function KickNotice() {
  const [liveUntil, setLiveUntil] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const notice = useRef<HTMLElement>(null);
  const restoreFocus = useCallback(() => {
    if (!notice.current?.contains(document.activeElement)) return;
    const previous = returnFocus.current;
    (previous?.isConnected ? previous : document.querySelector<HTMLElement>(".chapizza-link"))?.focus();
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    let expiryTimer: number | undefined;
    let inFlight: AbortController | undefined;
    function hide() {
      restoreFocus();
      setLiveUntil(null);
    }
    async function check() {
      if (document.hidden || inFlight) return;
      const request = new AbortController();
      inFlight = request;
      try {
        const response = await fetch("/api/kick-en-directo", { signal: request.signal });
        if (!response.ok) throw new Error();
        const { liveUntil } = await response.json() as { liveUntil: string | null };
        const expiry = typeof liveUntil === "string" ? Date.parse(liveUntil) : NaN;
        if (!request.signal.aborted) {
          try {
            const stored = sessionStorage.getItem(dismissedKey);
            if (stored) setDismissed(stored);
          } catch { /* Dismiss within this page. */ }
          window.clearTimeout(expiryTimer);
          const remaining = expiry - Date.now();
          if (remaining > 0) {
            setLiveUntil(liveUntil);
            expiryTimer = window.setTimeout(hide, remaining);
          } else hide();
        }
      } catch {
        if (!request.signal.aborted) {
          window.clearTimeout(expiryTimer);
          hide();
        }
      } finally {
        if (!request.signal.aborted) {
          inFlight = undefined;
          timer = window.setTimeout(check, feedIntervals.kick);
        }
      }
    }
    function wake() {
      window.clearTimeout(timer);
      void check();
    }
    const compact = window.matchMedia("(max-width: 56rem)").matches;
    timer = window.setTimeout(check, compact ? 0 : 1000);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(expiryTimer);
      document.removeEventListener("visibilitychange", wake);
      inFlight?.abort();
    };
  }, [restoreFocus]);

  if (!liveUntil || liveUntil === dismissed) return null;
  return <aside ref={notice} className="kick-notice" aria-label="Directo de Whisky ZC" onFocusCapture={(event) => {
    if (event.relatedTarget instanceof HTMLElement && !event.currentTarget.contains(event.relatedTarget)) {
      returnFocus.current = event.relatedTarget;
    }
  }}>
    <a href={kickChannelUrl} target="_blank" rel="noopener noreferrer">
      <span className="kick-notice-mark" aria-hidden="true">K</span>
      <span><strong>En directo en Kick</strong><small>Whisky ZC</small></span>
      <ArrowUpRight aria-hidden="true" />
      <span className="sr-only"> (abre otra pestaña)</span>
    </a>
    <button type="button" aria-label="Cerrar aviso de Kick" onClick={() => {
      try { sessionStorage.setItem(dismissedKey, liveUntil); } catch { /* Dismiss within this page. */ }
      restoreFocus();
      setDismissed(liveUntil);
    }}><X aria-hidden="true" /></button>
  </aside>;
}
