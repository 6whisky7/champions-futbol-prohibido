"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import type { CommunityNotice } from "@/lib/whisky-community";
import { VisitorTime } from "./visitor-time";

const storage = "cfp-community-notices-read";
function seenNotices() {
  try {
    const prior = JSON.parse(localStorage.getItem(storage) ?? "[]") as [string, number][];
    return new Map(prior.filter(([id, at]) => typeof id === "string" && at >= Date.now() - 7 * 86400000));
  } catch { return new Map<string, number>(); }
}

export function CommunityNotices() {
  const panel = useId(), title = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [notices, setNotices] = useState<CommunityNotice[]>([]);
  const [read, setRead] = useState(new Map<string, number>());
  const checked = useRef(0);
  async function load() {
    if (loading || Date.now() - checked.current < 20000) return;
    setLoading(true);
    setError(false);
    try {
      const response = await fetch("/api/comunidad?recurso=avisos");
      if (!response.ok) throw Error("unavailable");
      setNotices(await response.json() as CommunityNotice[]);
      setRead(seenNotices());
      checked.current = Date.now();
    } catch { setError(true); }
    finally { setLoading(false); }
  }
  function markRead() {
    if (notices.every(({ id }) => read.has(id))) return;
    const next = new Map(read);
    for (const entry of notices) next.set(entry.id, Date.parse(entry.at));
    setRead(next);
    try { localStorage.setItem(storage, JSON.stringify([...next].slice(-100))); } catch { /* Keep current tab state. */ }
  }
  return <div className="community-notices" onKeyDown={(e) => {
    if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); button.current?.focus(); }
  }}>
    <button type="button" ref={button} className="community-notices-toggle" aria-label="Avisos del torneo"
      aria-expanded={open} aria-controls={open ? panel : undefined}
      onClick={() => { setOpen(!open); if (!open) void load(); }}><Bell aria-hidden="true" size={20} /></button>
    {open && <section className="community-notices-panel" id={panel} aria-labelledby={title}>
      <h2 id={title}>Avisos del torneo</h2>
      {loading ? <p role="status">Cargando avisos…</p> : error ? <p role="alert">No se pudieron cargar.{" "}
        <button type="button" className="trophy-button" onClick={() => void load()}>Reintentar</button></p>
        : notices.length ? <>
          <button type="button" className="trophy-button" aria-disabled={notices.every(({ id }) => read.has(id))} onClick={markRead}>Marcar como leídos</button>
          <ol>{notices.map((notice) => <li key={notice.id}>
            <Link href={notice.href} prefetch={false} onClick={() => setOpen(false)}>{notice.title}</Link>
            <span>{notice.event} · <VisitorTime date={notice.at} />{read.has(notice.id) ? " · Leído" : ""}</span>
          </li>)}</ol>
        </> : <p>Sin avisos en los últimos siete días.</p>}
    </section>}
  </div>;
}
