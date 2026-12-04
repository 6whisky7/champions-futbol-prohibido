"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CompetitionPanelData, Progress } from "@/lib/competition-panel";
import { TeamIdentity } from "./team-identity";
import { VisitorTime } from "./visitor-time";
import { MatchClock } from "./match-display";
import { useServerTime } from "./use-match-feed";
import { countdownDigits } from "@/lib/spotlight";

function Countdown({ date, now, received, offline }: { date: string; now: string; received: number | null; offline: boolean }) {
  const initial = Date.parse(date) - Date.parse(now);
  const time = useServerTime(now, received, !offline && initial > 0 && initial < 6 * 3600000, 1000);
  const left = Date.parse(date) - time;
  return <div className="competition-countdown"><VisitorTime date={date} />
    {left > 0 && left < 6 * 3600000 && <strong role="timer" aria-label="Tiempo para el inicio">{countdownDigits(left)}</strong>}
  </div>;
}

function Result({ score }: { score: [number, number] | null }) {
  return score ? <strong className="competition-score">{score[0]}<span aria-hidden="true">–</span><span className="sr-only"> a </span>{score[1]}</strong>
    : <span className="competition-score" aria-hidden="true">vs.</span>;
}

export function TournamentProgress({ data }: { data: Progress }) {
  const resolved = data.played + data.administrative;
  return <div className="tournament-progress">
    <p><strong>{data.phase}</strong><span>{resolved} de {data.total} resueltos</span></p>
    <progress value={resolved} max={data.total} aria-label={resolved + " de " + data.total + " partidos resueltos"} />
    <ul>
      <li>{data.played} jugados</li><li>{data.administrative} con resolución administrativa</li><li>{data.pending} pendientes</li>
      {data.reprogrammed > 0 && <li>{data.reprogrammed} reprogramados incluidos</li>}
    </ul>
  </div>;
}

export function CompetitionPanel({ data, now, received, offline = false, showEvent = false }: {
  data: CompetitionPanelData; now: string; received: number | null; offline?: boolean; showEvent?: boolean;
}) {
  const id = useId();
  const [selected, setSelected] = useState("match");
  const touch = useRef<{ x: number; y: number } | null>(null);
  const eventUrl = "/eventos/" + data.event.id;
  const { featured, feature, champion, recent, progress } = data;
  const matchTitle = feature === "live"
    ? featured?.control?.state === "countdown" ? "Inicio del partido" : featured?.control?.paused ? "Partido pausado" : "Partido en directo"
    : feature === "next" ? "Próximo partido" : feature === "result" ? "Último resultado" : data.event.status === "finished" ? "Evento finalizado"
      : data.event.starts_at && Date.parse(data.event.starts_at) > Date.parse(now) ? "Próximo evento" : "Evento en curso";
  const cards = [
    { id: "match", label: matchTitle },
    ...(recent && !(recent.matches.length === 1 && feature === "result" && recent.matches[0]?.id === featured?.id)
      ? [{ id: "recent", label: recent.title }] : []),
    ...(progress || champion ? [{ id: "progress", label: champion ? "Campeón" : "Progreso" }] : []),
  ];
  const index = Math.max(0, cards.findIndex((card) => card.id === selected));
  const current = cards[index];
  function move(direction: number) {
    setSelected(cards[(index + direction + cards.length) % cards.length].id);
  }

  return <section className="competition-panel" aria-labelledby={id + "-card"} aria-roledescription="carrusel"
    onKeyDown={(event) => {
      if (cards.length < 2 || event.altKey || event.ctrlKey || event.metaKey ||
        !(event.target instanceof Element) || !event.target.closest(".competition-nav")) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        move(event.key === "ArrowLeft" ? -1 : 1);
      }
    }}
    onTouchStart={(event) => {
      const finger = event.touches[0];
      touch.current = event.touches.length === 1 ? { x: finger.clientX, y: finger.clientY } : null;
    }}
    onTouchCancel={() => { touch.current = null; }}
    onTouchEnd={(event) => {
      const start = touch.current;
      touch.current = null;
      const end = event.changedTouches[0];
      if (!start || !end || cards.length < 2) return;
      const x = end.clientX - start.x, y = end.clientY - start.y;
      if (Math.abs(x) >= 50 && Math.abs(x) > Math.abs(y) * 1.4) move(x < 0 ? 1 : -1);
    }}>
    {showEvent && <Link href={eventUrl} className="competition-event-link" prefetch={false}>{data.event.name}</Link>}
    <div className="competition-slide" id={id + "-slide"}>
      <h2 id={id + "-card"}>{current.label}</h2>
      {current.id === "match" && (featured ? <>
        <p className="competition-match-phase">{feature === "live" && featured.control && ["playing", "golden_goal", "last_chance"].includes(featured.control.state) && <strong className="competition-live-label">En vivo · </strong>}{featured.phase}{feature === "result" && featured.kind !== "sport" ? " · Resolución administrativa" : ""}</p>
        <div className="competition-duel">
          <TeamIdentity {...featured.home} /><Result score={featured.score} /><TeamIdentity {...featured.away} />
        </div>
        {feature === "live" && featured.control && <MatchClock control={featured.control} now={now} received={received} snapshot />}
        {feature !== "live" && featured.scheduledAt && (feature === "next" ?
          <Countdown date={featured.scheduledAt} now={now} received={received} offline={offline} /> : <VisitorTime date={featured.scheduledAt} />)}
        <Link href={eventUrl + "/partidos/" + featured.id} prefetch={false} className="plain-link">Ver partido</Link>
      </> : <>
        {data.event.status === "published" && data.event.starts_at && <VisitorTime date={data.event.starts_at} />}
        <Link href={eventUrl} prefetch={false} className="plain-link">Ver evento</Link>
      </>)}
      {current.id === "recent" && recent && <>
        <ul className="competition-results">{recent.matches.map((match) => <li key={match.id}>
          <Link href={eventUrl + "/partidos/" + match.id} prefetch={false}>
            <TeamIdentity {...match.home} />
            <span><Result score={match.score} />{match.kind !== "sport" && <small>{match.kind === "null" ? "Nulo" : "Administrativo"}</small>}</span>
            <TeamIdentity {...match.away} />
          </Link>
        </li>)}</ul>
        <Link prefetch={false} href={eventUrl + (recent.matches[0]?.phase.startsWith("Eliminatorias") ? "/eliminatorias" : "/resultados")} className="plain-link">Ver resultados</Link>
      </>}
      {current.id === "progress" && <>
        {champion && <TeamIdentity {...champion} />}
        {progress && (showEvent ? <TournamentProgress data={progress} /> : <p>{progress.phase}</p>)}
        {data.leader && !champion && <p className="competition-leader"><TeamIdentity {...data.leader} /> <span>{data.leader.points} pts · líder</span></p>}
        <Link prefetch={false} href={eventUrl + (data.bracket ? "/eliminatorias" : "/clasificacion")} className="plain-link">
          {champion ? "Ver final y campeón" : data.bracket ? "Ver eliminatorias" : "Ver clasificación"}
        </Link>
      </>}
    </div>
    {cards.length > 1 && <nav className="competition-nav" aria-label="Tarjetas de competición">
      <button type="button" aria-label="Tarjeta anterior" aria-controls={id + "-slide"} onClick={() => move(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
      <span role="status" className="sr-only">{index + 1} de {cards.length} · {current.label}</span>
      {cards.map((card, position) => <button key={card.id} type="button" className="competition-dot" aria-label={(position + 1) + " · " + card.label}
        aria-current={current.id === card.id ? "true" : undefined} aria-controls={id + "-slide"} onClick={() => setSelected(card.id)}><span aria-hidden="true" /></button>)}
      <button type="button" aria-label="Tarjeta siguiente" aria-controls={id + "-slide"} onClick={() => move(1)}><ChevronRight size={20} aria-hidden="true" /></button>
    </nav>}
    {offline && <p role="status">Sin actualización. Se conserva la última lectura.</p>}
  </section>;
}
