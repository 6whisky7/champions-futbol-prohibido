"use client";

import Image from "next/image";
import { getCrest } from "@/lib/crests";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { TeamIdentity } from "./team-identity";
import { VisitorTime } from "./visitor-time";
import type { Draw } from "@/lib/live";

export function DrawWheel({ teams, winner, animate = false }: {
  teams: Draw["teams"]; winner?: string; animate?: boolean;
}) {
  const slice = 360 / Math.max(1, teams.length);
  const colors = ["#203e80", "#825316", "#4c3679", "#286576", "#764458", "#2a5164"];
  const stops = teams.map((_, i) => colors[i % colors.length] + " " + i * slice + "deg " + (i + 1) * slice + "deg");
  const choice = teams.findIndex((team) => team.id === winner);
  const rotation = choice < 0 ? 0 : 5 * 360 + 360 - (choice + 0.5) * slice;
  return <div className="draw-wheel-frame" aria-hidden="true">
    <div className="draw-wheel" data-spin={animate || undefined}
      style={{ background: "conic-gradient(" + stops.join(",") + ")", "--wheel-turn": rotation + "deg" } as CSSProperties}>
      {teams.length <= 12 && teams.map((team, i) => <span key={team.id} className="draw-wheel-wedge"
        style={{ "--wheel-angle": (i + 0.5) * slice + "deg" } as CSSProperties}>
        <Image src={getCrest(team.crest).src} alt="" width={24} height={24} />
      </span>)}
    </div>
  </div>;
}

export function DrawResults({ eventId, draws = [], baseline = [] }: {
  eventId: string; draws?: Draw[]; baseline?: Draw[];
}) {
  const heading = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const dialogTitle = useRef<HTMLHeadingElement>(null);
  const known = useRef(new Set(baseline.map((draw) => draw.id)));
  const [announcement, setAnnouncement] = useState<Draw>();
  useEffect(() => {
    if (announcement) return;
    const fresh = draws.find((draw) => !known.current.has(draw.id));
    if (!fresh) return;
    const key = "cfp-draw:" + eventId + ":" + fresh.id;
    const id = window.setTimeout(() => {
      known.current.add(fresh.id);
      try {
        if (sessionStorage.getItem(key)) return;
        sessionStorage.setItem(key, "1");
      } catch { /* Session storage is optional. */ }
      setAnnouncement(fresh);
    }, 0);
    return () => window.clearTimeout(id);
  }, [announcement, draws, eventId]);
  useEffect(() => {
    const overlay = dialog.current;
    if (!announcement || !overlay || overlay.open) return;
    overlay.showModal();
    dialogTitle.current?.focus({ preventScroll: true });
    overlay.scrollTop = 0;
  }, [announcement]);
  const teams = announcement?.teams.toSorted((a, b) => a.name.localeCompare(b.name, "es"));
  return <>
    <dialog ref={dialog} aria-labelledby={heading} className="standings-roulette" onClose={() => setAnnouncement(undefined)}>
      {announcement && teams && <>
        <h2 id={heading} ref={dialogTitle} tabIndex={-1}>Sorteo de desempate</h2>
        <DrawWheel teams={teams} winner={announcement.teams[0]?.id} animate />
        <div className="roulette-reveal">
          <p className="roulette-result">Orden del sorteo</p>
          <ol className="roulette-order">
            {announcement.teams.map((team) => <li key={team.id}><TeamIdentity name={team.name} crest={team.crest} /></li>)}
          </ol>
        </div>
        <button className="action-link" type="button" onClick={() => dialog.current?.close()}>Aceptar</button>
      </>}
    </dialog>
    {!!draws.length && <details className="admin-surface draw-history">
      <summary>Resultados de sorteos reglamentarios</summary>
      {draws.toReversed().map((draw) => <div key={draw.id}>
        <p>Sorteo <VisitorTime date={draw.at} /></p>
        <ol>{draw.teams.map((team) => <li key={team.id}><TeamIdentity name={team.name} crest={team.crest} /></li>)}</ol>
      </div>)}
    </details>}
  </>;
}
