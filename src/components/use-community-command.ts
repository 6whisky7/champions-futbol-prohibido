"use client";

import { useRef, useState } from "react";
import type { CommunityAction } from "@/lib/whisky-community";

let visitor: string | undefined;
function visitorId() {
  if (visitor) return visitor;
  const now = Date.now();
  try {
    const saved = JSON.parse(localStorage.getItem("cfp-community-visitor") ?? "null") as { id?: string; until?: number } | null;
    if (typeof saved?.id === "string" && Number(saved.until) > now) return visitor = saved.id;
  } catch { /* Storage can be disabled. */ }
  visitor = crypto.randomUUID();
  try { localStorage.setItem("cfp-community-visitor", JSON.stringify({ id: visitor, until: now + 90 * 86400000 })); } catch { /* Keep session identity. */ }
  return visitor;
}

// Shared by tabs for this browser session. Never persist a ballot in localStorage.
function dayVisitor() {
  const read = () => document.cookie.split("; ").find(c => c.startsWith("cfp-day="))?.slice(8);
  if (!read()) document.cookie = "cfp-day=" + crypto.randomUUID() + "; Path=/; SameSite=Strict" +
    (location.protocol === "https:" ? "; Secure" : "");
  const session = read();
  if (!session) throw Error("Se necesitan cookies de sesión.");
  return session;
}

export function useCommunityCommand() {
  const pending = useRef(false);
  const attempt = useRef<{ input: string; key: string }>(null);
  const [busy, setBusy] = useState(false);
  async function send<T>(action: CommunityAction, payload: Record<string, string | number>) {
    if (pending.current) return null;
    pending.current = true;
    setBusy(true);
    const input = JSON.stringify([action, payload]);
    if (attempt.current?.input !== input) attempt.current = { input, key: crypto.randomUUID() };
    try {
      const response = await fetch("/api/comunidad", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload, key: attempt.current.key, visitor: action === "matchday" || action === "ballot" ? dayVisitor() : visitorId() }),
      });
      const data = await response.json();
      if (response.ok) {
        attempt.current = null;
        return { ok: true as const, value: data as T };
      }
      return { ok: false as const, message: String(data.error ?? "No se pudo confirmar el envío."), closed: Boolean(data.closed) };
    } catch {
      return { ok: false as const, message: "No se pudo confirmar el envío. Puedes reintentar.", closed: false };
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { send, busy };
}
