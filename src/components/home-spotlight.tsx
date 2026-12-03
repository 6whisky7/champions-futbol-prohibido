"use client";

import Link from "next/link";
import { useMatchFeed } from "./use-match-feed";
import { CompetitionPanel } from "./competition-panel";
import type { CompetitionPanelData } from "@/lib/competition-panel";

type HomeFeed = { now: string; panel?: CompetitionPanelData | null };
const initial: HomeFeed = { now: "1970-01-01T00:00:00.000Z" };
const active = (data: HomeFeed) => data.panel?.feature === "live" ||
  (data.panel?.feature === "next" && Date.parse(data.panel.featured?.scheduledAt ?? "") - Date.parse(data.now) < 30 * 60000);

export function HomeSpotlight() {
  const { sample, offline } = useMatchFeed("/api/ahora?vista=portada", initial, active, 2000, 6000);
  return <div id="evento-actual" tabIndex={-1} className="home-event">
    {sample.data.panel ? <CompetitionPanel key={sample.data.panel.event.id} data={sample.data.panel}
      now={sample.data.now} received={sample.received} offline={offline} showEvent />
      : <div className="competition-panel">
        <h2>Evento actual</h2>
        <p role="status">{offline ? "No se pudo actualizar el evento."
          : sample.data.now === initial.now ? "Consultando partidos…" : "Por ahora no hay un evento disponible."}</p>
        <Link href="/eventos" className="plain-link">Ver eventos</Link>
      </div>}
  </div>;
}
