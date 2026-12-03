"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { TournamentEvent } from "@/lib/events";
import { competitionPanel } from "@/lib/competition-panel";
import { CompetitionPanel, TournamentProgress } from "./competition-panel";
import type { CompetitionFeed } from "@/lib/live";
import { unresolved } from "@/lib/public-matches";
import { KnockoutView } from "./knockout-view";
import { LeagueTable } from "./league-table";
import { LeagueView } from "./league-view";
import { ProjectedBracket } from "./projected-bracket";
import { DrawResults } from "./standings-roulette";
import { useMatchFeed } from "./use-match-feed";

const active = (d: CompetitionFeed) => Boolean(d.live?.matches.some((m) => m.control && !m.control.finished_at));
export function CompetitionLive({ eventId, initial, section, event, knockoutResults = false }: {
  eventId: string; initial: CompetitionFeed; section: string; knockoutResults?: boolean; event?: Pick<TournamentEvent, "id" | "name" | "status" | "starts_at">;
}) {
  const scope = section === "eliminatorias" || section === "resumen" || knockoutResults ? "bracket" : "competition";
  const { sample, offline, unavailable } = useMatchFeed("/api/competicion/" + eventId + "?vista=" + scope, initial, active);
  const d = sample.data;
  const panel = section === "resumen" && event ? competitionPanel(event, d) : null;
  const matches = new Map(d.live?.matches.map((m) => [m.id, m.control]));
  const league = d.league ? { ...d.league, matches: d.league.matches.map((m) => ({ ...m, control: matches.get(m.id) })) } : null;
  const knockout = d.knockout ? { ...d.knockout, matches: d.knockout.matches.map((m) => ({ ...m, control: matches.get(m.id) })) } : null;
  if (unavailable) return <p role="status">La competición ya no está disponible.</p>;
  const played = league?.matches.filter((m) => !unresolved(m.kind)).length ?? 0;
  return <>
    {panel && <CompetitionPanel data={panel} now={d.now} received={sample.received} offline={offline} />}
    {panel?.progress && <section className="public-event-highlight event-progress" aria-label="Progreso del torneo">
      <div><h2>Progreso del torneo</h2><TournamentProgress data={panel.progress} /></div>
    </section>}
    {section === "eliminatorias" && (knockout ? <>
      <h2>{knockout.state === "finished" ? "Eliminatorias finalizadas" : "Cuadro oficial"}</h2>
      <KnockoutView eventId={eventId} data={knockout} />
    </> : league ? <ProjectedBracket league={league} /> : <section className="public-event-empty">
      <h2>Eliminatorias</h2><p>El cuadro aparecerá cuando se confirmen los cruces.</p>
    </section>)}
    {section === "clasificacion" && (league && league.table.length ? <LeagueTable data={league} played={played} eventId={eventId} />
      : <section className="public-event-empty"><h2>Clasificación</h2><p>Aquí aparecerán los equipos cuando se aprueben sus solicitudes.</p></section>)}
        {knockoutResults ? <KnockoutView eventId={eventId} data={knockout} mode="results" /> :
      (section === "calendario" || section === "resultados") && <LeagueView eventId={eventId} data={league} tab={section === "resultados" ? "results" : "calendar"} />}
    {offline && section !== "resumen" && <p role="status">Sin actualización · última lectura disponible</p>}
    <DrawResults key={eventId} eventId={eventId} draws={d.draws} baseline={initial.draws} />
  </>;
}

export function OwnerCompetitionRefresh({ active }: { active: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!active) return;
    const refresh = () => { if (!document.hidden) router.refresh(); };
    const interval = window.setInterval(refresh, 3000);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("online", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("online", refresh);
    };
  }, [active, router]);
  return null;
}
