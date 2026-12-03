"use client";

import Link from "next/link";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import type { LeagueRow } from "@/lib/league/types";

function positions(rows: LeagueRow[]) {
  return new Map(rows.map((row) => [row.id, row.position]));
}

export function MiniStandings({ rows, eventId, home, away }: {
  rows?: LeagueRow[]; eventId: string; home?: string | null; away?: string | null;
}) {
  const table = rows ?? [];
  const signature = table.map(({ id, position, points, pj, gf, gc, dq }) => [id, position, points, pj, gf, gc, dq].join(":")).join("|");
  const [comparison, setComparison] = useState(() => ({ signature, current: positions(table), prior: positions(table) }));
  if (table.length && signature !== comparison.signature) {
    setComparison({ signature, current: positions(table), prior: comparison.current.size ? comparison.current : positions(table) });
  }

  const rowsById = useRef(new Map<string, HTMLLIElement>());
  const offsets = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const next = new Map<string, number>();
    const running: Animation[] = [];
    for (const [id, element] of rowsById.current) {
      const top = element.offsetTop;
      const previous = offsets.current.get(id);
      next.set(id, top);
      if (!reduced.matches && previous !== undefined && top !== previous) {
        running.push(element.animate([{ transform: "translateY(" + (previous - top) + "px)" }, { transform: "translateY(0)" }], { duration: 220, easing: "ease-in-out" }));
      }
    }
    offsets.current = next;
    const cancelMotion = () => running.forEach((animation) => animation.cancel());
    reduced.addEventListener("change", cancelMotion);
    return () => {
      reduced.removeEventListener("change", cancelMotion);
      cancelMotion();
    };
  }, [signature]);

  const hasPositions = table.some((team) => team.pj > 0);
  const matchRows = table.filter(({ id }) => id === home || id === away);
  return <aside className="mini-standings" aria-label="Clasificación resumida">
        <h2>Clasificación</h2>
    {table.some((row) => Boolean(row.live_games)) && <p>Proyección en directo · marcador provisional</p>}
    {table.length ? <>
      <div className="mini-standing-labels" aria-hidden="true"><span>Pos.</span><span>Equipo</span><span>Pts.</span><span></span></div>
      <ol className="mini-standing-list" tabIndex={table.length > 8 ? 0 : undefined} aria-label="Posiciones y puntos">
        {table.map((row) => {
          const delta = row.position ? (comparison.prior.get(row.id) || row.position) - row.position : 0;
          const Icon = delta > 0 ? ArrowUp : delta < 0 ? ArrowDown : Minus;
          return <li key={row.id} ref={(el) => { if (el) rowsById.current.set(row.id, el); else rowsById.current.delete(row.id); }}
            data-match-team={row.id === home || row.id === away ? "true" : undefined}>
            <span className="mini-standing-pos">
              <span className="sr-only">{row.dq ? "Equipo descalificado" : hasPositions ? "Posición " + row.position : "Sin posición"}</span>
              <span aria-hidden="true">{row.dq ? "DQ" : hasPositions ? row.position : "—"}</span>
            </span>
            <span className="mini-standing-name" title={row.name}>{row.name}</span>
            <strong>{row.points}<span className="sr-only"> puntos</span></strong>
            <span className="mini-standing-change" data-direction={delta > 0 ? "up" : delta < 0 ? "down" : "same"}>
              <span aria-hidden="true"><Icon size={13} />{delta !== 0 && Math.abs(delta)}</span>
              <span className="sr-only">{delta ? (delta > 0 ? "Subió " : "Bajó ") + Math.abs(delta) + (Math.abs(delta) === 1 ? " posición" : " posiciones") : "Sin cambios"}</span>
            </span>
          </li>;
        })}
      </ol>
      {matchRows.some((row) => row.position > 8) && <p className="mini-standing-match">
        {matchRows.map((row) => <span key={row.id}><strong>{row.position}.</strong> {row.name}</span>)}
      </p>}
    </> : <p className="admin-note">La tabla aparecerá al confirmar la liguilla.</p>}
    <Link href={"/eventos/" + eventId + "/clasificacion"}>Clasificación completa</Link>
  </aside>;
}
