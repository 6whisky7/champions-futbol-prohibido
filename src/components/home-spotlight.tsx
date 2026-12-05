"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, ListOrdered, Trophy } from "lucide-react";
import { useMatchFeed } from "./use-match-feed";
import { feedIntervals } from "@/lib/feed-intervals";
import { CompetitionPanel, TournamentProgress } from "./competition-panel";
import type { CompetitionPanelData } from "@/lib/competition-panel";

type HomeFeed = { now: string; panel?: CompetitionPanelData | null };
const initial: HomeFeed = { now: "1970-01-01T00:00:00.000Z" };
const active = (data: HomeFeed) => data.panel?.feature === "live" ||
  (data.panel?.feature === "next" && Date.parse(data.panel.featured?.scheduledAt ?? "") - Date.parse(data.now) < 30 * 60000);
const interval = (data: HomeFeed) => active(data) ? feedIntervals.publicHome : feedIntervals.publicIdle;
const sections = [
  { href: "/clasificacion", label: "Clasificación", Icon: ListOrdered },
  { href: "/calendario", label: "Calendario", Icon: CalendarDays },
  { href: "/eliminatorias", label: "Eliminatorias", Icon: Trophy },
];

export function HomeSpotlight({ trophy }: { trophy: ReactNode }) {
  const { sample, offline } = useMatchFeed("/api/ahora?vista=portada", initial, interval);
  const { panel, now } = sample.data;
  const eventPath = panel ? "/eventos/" + panel.event.id : null;
  return <>
    <section className="hero page-width" id="inicio" aria-labelledby="hero-title">
      <div className="hero-copy">
        <h1 id="hero-title"><span>Champions</span>{" "}<span>Fútbol Prohibido</span></h1>
        <p className="hero-description">El torneo de fútbol en Roblox. De la liguilla a la final.</p>
        <div className="hero-actions">
          <Link className="action-link" href={eventPath ?? "/eventos"} prefetch={false}>
            {panel?.event.status === "finished" ? "Ver edición" : eventPath ? "Ver evento" : "Ver eventos"} <ArrowRight aria-hidden="true" />
          </Link>
          <Link className="plain-link" href="/como-se-juega">Cómo se juega</Link>
        </div>
      </div>
      {trophy}
      <div id="evento-actual" tabIndex={-1} className="home-event">
        {panel ? <CompetitionPanel key={panel.event.id} data={panel}
          now={now} received={sample.received} offline={offline} showEvent />
          : <div className="competition-panel">
            <h2>Competición</h2>
            <p role="status">{offline ? "No se pudo actualizar el evento."
              : now === initial.now ? "Consultando partidos…" : "Por ahora no hay un evento disponible."}</p>
          </div>}
      </div>
    </section>
    {panel && eventPath && <section className="page-width home-competition" aria-label="Sigue la competición">
      {panel.progress && <div className="home-progress"><h2>Progreso del torneo</h2><TournamentProgress data={panel.progress} /></div>}
      <nav className="home-competition-links" aria-label="Accesos del evento">
        {sections.map(({ href, label, Icon }) => <Link key={href} href={eventPath + href} prefetch={false}>
          <Icon aria-hidden="true" /><span>{label}</span><ArrowRight aria-hidden="true" />
        </Link>)}
      </nav>
    </section>}
  </>;
}
