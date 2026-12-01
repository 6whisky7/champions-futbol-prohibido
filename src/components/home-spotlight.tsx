"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { MatchClock, MatchDisplay, MatchState, clockStates } from "./match-control-panel";
import { TeamIdentity } from "./team-identity";
import { VisitorTime } from "./visitor-time";
import { useMatchFeed, useServerTime, type TimedSample } from "./use-match-feed";
import { countdownDigits, countdownTone, type SpotlightFeed } from "@/lib/spotlight";
import { eventFormats } from "@/lib/events";

const initial: SpotlightFeed = { now: "1970-01-01T00:00:00.000Z", kind: "idle" };
const watch = (data: SpotlightFeed) => data.kind === "live" ||
  (data.kind === "next" && Date.parse(data.match.scheduled_at ?? "") - Date.parse(data.now) < 30 * 60000);

function Countdown({ date, sample, pause }: { date: string; sample: TimedSample<SpotlightFeed>; pause: boolean }) {
  const now = useServerTime(sample.data.now, sample.received, !pause);
  const left = Date.parse(date) - now;
  const tone = countdownTone(left);
  return <div className="spotlight-timer" data-tone={tone}>
    <p>{tone === "waiting" ? "Horario alcanzado · esperando el inicio"
      : tone === "soon" ? "Faltan menos de 6 horas"
        : tone === "today" ? "Faltan entre 6 y 24 horas" : "Faltan más de 24 horas"}</p>
    {left > 0 && <div role="timer" aria-label="Tiempo para el inicio">{countdownDigits(left)}</div>}
    <VisitorTime date={date} />
  </div>;
}

export function HomeSpotlight() {
  const { sample, offline } = useMatchFeed("/api/ahora?vista=portada", initial, watch, 2000, 6000);
  const data = sample.data;
  const current = data.kind !== "idle" ? data.event : null;
  const eventUrl = current ? "/eventos/" + current.id : "/eventos";
  const status = data.kind === "event" ? "Próximo evento" : data.kind === "summary" ? "Resultados de la jornada"
    : data.kind === "final" ? "Último resultado" : data.kind === "next" ? "Próximo partido" : data.kind === "live" ? "Partido en directo" : "Calendario del torneo";

  return <section className="page-width home-spotlight" aria-labelledby="spotlight-title">
    <header className="spotlight-header">
      <div><h2 id="spotlight-title">{status}</h2>{current && <p>{current.name}</p>}</div>
      <Link href={eventUrl} className="plain-link">{current ? "Ver evento" : "Ver eventos"} <ArrowRight aria-hidden="true" /></Link>
    </header>
    {offline && <p role="status">Sin actualización. Se conserva la última lectura.</p>}
    {data.now === initial.now && !offline && <p role="status">Consultando el calendario…</p>}
    {data.kind === "idle" && data.now !== initial.now && <p>No hay próximos encuentros programados.</p>}
    {data.kind === "event" && <div className="spotlight-event">
      <p>{eventFormats[data.event.format].label}</p>
      <Countdown date={data.event.starts_at} sample={sample} pause={offline} />
    </div>}
    {(data.kind === "live" || data.kind === "next" || data.kind === "final") && <div className="spotlight-match">
      <div className="spotlight-teams">
        <p>{data.match.phase_label}</p>
        <MatchDisplay match={data.match} control={data.match.control} showScore={data.kind !== "next"} />
      </div>
      <div className="spotlight-state">
        {data.kind === "next" && data.match.scheduled_at && <Countdown date={data.match.scheduled_at} sample={sample} pause={offline} />}
        {data.kind === "live" && data.match.control && <MatchClock control={data.match.control} now={data.now} received={sample.received} stale={offline} />}
        {data.kind === "final" && <MatchState state={data.match.kind === "sport" ? clockStates.finished : "Resolución administrativa"} />}
        <Link className="action-link" href={eventUrl + "/partidos/" + data.match.id}>Detalle del partido</Link>
      </div>
    </div>}
    {data.kind === "summary" && <div className="spotlight-summary">
      <h3>Jornada {data.round}</h3>
      <ul>
        {data.results.map((match) => <li key={match.id}>
          <Link className="spotlight-result" href={eventUrl + "/partidos/" + match.id}>
            <TeamIdentity name={match.home_name ?? "Equipo local"} crest={match.home_crest} />
            <span className="spotlight-result-score">
              <strong>{match.kind === "null" ? "—" : (match.hg ?? "—") + " – " + (match.ag ?? "—")}</strong>
              <small>{match.kind === "sport" ? "Finalizado" : match.kind === "null" ? "Nulo" : "Resolución"}</small>
            </span>
            <TeamIdentity name={match.away_name ?? "Equipo visitante"} crest={match.away_crest} />
          </Link>
        </li>)}
      </ul>
      <p className="spotlight-expiry">En portada hasta <VisitorTime date={data.until} /></p>
    </div>}
  </section>;
}
