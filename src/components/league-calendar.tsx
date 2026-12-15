"use client";

import dynamic from "next/dynamic";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarClock } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "./ui/tabs";
import { Badge } from "./ui/badge";
import { TeamIdentity } from "./team-identity";
import { AdminMatchPicker } from "./admin-match-picker";
import { leagueMatchChoices, type MatchChoice } from "@/lib/admin-match-choices";
import { RoundSchedule } from "./round-schedule";
import { matchLabels, type League } from "@/lib/league/types";
import { unresolved } from "@/lib/public-matches";
import { matchHref } from "@/lib/match-navigation";
import { clockStates, MatchState } from "./match-display";
import { VisitorTime } from "./visitor-time";

const DayVote = dynamic(() => import("./individual-board").then(m => m.DayVote), {
  loading: () => <p role="status">Cargando candidaturas…</p>,
});

function VoteAccess({ eventId, round }: { eventId: string; round: number }) {
  const [expanded, setExpanded] = useState(false);
  return <details onToggle={ev => setExpanded(ev.currentTarget.open)}>
    <summary className="match-detail-link">MVP comunitario · Jornada {round}</summary>
    {expanded && <DayVote e={eventId} round={round} />}
  </details>;
}

const weekday = new Intl.DateTimeFormat("es-CR", {
  weekday: "long", day: "numeric", month: "long", timeZone: "America/Costa_Rica",
});
const time = new Intl.DateTimeFormat("es-CR", {
  timeStyle: "short", timeZone: "America/Costa_Rica",
});

export function LeagueCalendar({
  data, eventId, admin, tab, locked, onSelect, startOperation, finishOperation, selected, editor, bracketChoices = [], liveMatches = [],
}: {
  data: League;
  eventId: string;
  admin: boolean;
  tab: string;
  locked: boolean;
  startOperation: () => boolean;
  finishOperation: () => void;
  onSelect: (id: string | null, round: number) => void;
  selected?: string | null;
  editor?: ReactNode;
  bracketChoices?: MatchChoice[];
  liveMatches?: string[];
}) {
  const params = useSearchParams();
  const router = useRouter();
  const rounds = Array.from({ length: data.rounds }, (_, i) => i + 1);
  const requested = Number(params.get("jornada"));
  const remaining = data.matches.filter((match) => unresolved(match.kind));
  const round = rounds.includes(requested) ? requested
    : data.matches.find((match) => match.id === selected)?.round ?? (admin ? remaining[0]?.round : 1) ?? 1;
  const setRound = (r: number) => onSelect(null, r);
  const requestedTeam = params.get("equipo");
  const teamFilter = !admin && data.teams.some((team) => team.id === requestedTeam) ? requestedTeam : "";
  function filterTeam(id: string) {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("equipo", id);
    else url.searchParams.delete("equipo");
    window.history.replaceState(null, "", url);
  }
  const current = data.matches.filter((match) => match.round === round);
  const pending = current.filter((match) => unresolved(match.kind));
  const nextMatch = pending.some((match) => match.id === selected) ? undefined : pending[0];
  const nextRound = remaining.find((match) => match.round > round)?.round ?? remaining[0]?.round;

  function rows(j: number) {
    const visible = data.matches.filter((match) => match.round === j && (tab !== "results" || !unresolved(match.kind)) &&
      (!teamFilter || match.home === teamFilter || match.away === teamFilter));
    if (!visible.length) return <p>{teamFilter ? "Este equipo no tiene partidos en esta vista de la jornada." : "Esta jornada todavía no tiene encuentros para mostrar."}</p>;
    return (
      <ol>
        {visible.map((m) => {
          const h = data.teams.find((t) => t.id === m.home);
          const a = data.teams.find((t) => t.id === m.away);
          const unplayed = unresolved(m.kind);
          const clock = unplayed ? m.control : null;
          const date = m.scheduled_at ? new Date(m.scheduled_at) : null;
          return (
            <li key={m.id} className="match-row" data-kind={m.kind}>
              <div className="match-teams">
                <TeamIdentity name={h?.name ?? "Equipo"} crest={h?.crest}
                  href={admin ? undefined : "/eventos/" + eventId + "/equipos/" + m.home}
                  winner={!unplayed && m.hg > m.ag} />
                <strong className="match-center">{clock ? clock.hg + " – " + clock.ag : unplayed ? "VS" : m.kind === "null" ? "Nulo" : m.hg + " – " + m.ag}</strong>
                <TeamIdentity name={a?.name ?? "Equipo"} crest={a?.crest}
                  href={admin ? undefined : "/eventos/" + eventId + "/equipos/" + m.away}
                  winner={!unplayed && m.ag > m.hg} />
              </div>
              <div className="match-row-meta">
                {clock ? <MatchState state={clockStates[clock.state]} /> : <Badge variant="outline">{m.kind === "sport" ? "Finalizado" : matchLabels[m.kind]}</Badge>}
                {m.reprogrammed && <Badge variant="outline">Reprogramado</Badge>}
                {m.room && <span>Sala {m.room}</span>}
                <span className="match-time">
                  <CalendarClock aria-hidden="true" />
                  {date && m.scheduled_at
                    ? admin ? weekday.format(date).replace(",", "").replace(/^./u, (c) => c.toUpperCase()) + " · " + time.format(date).replaceAll(/\s/g, " ") : <VisitorTime date={m.scheduled_at} />
                    : admin ? "Horario sin definir" : "Sin fecha"}
                </span>
                {admin && data.state === "active" && unplayed && !h?.dq && !a?.dq && (
                  <Link className="match-edit trophy-button" href={"/admin/partidos/" + m.id + "?evento=" + eventId}>
                    {"Abrir control"}
                  </Link>
                )}
                {admin && data.state !== "preview" && (data.state === "active" || !unplayed) && (
                  <button className="match-edit trophy-button" disabled={locked}
                    aria-expanded={selected === m.id}
                    onClick={() => onSelect(selected === m.id ? null : m.id, j)}>
                    {unplayed ? "Registrar resultado" : "Ver resultado"}
                  </button>
                )}
                {!admin && (
                  <Link className="match-detail-link" href={matchHref(eventId, m.id, tab === "results" ? "resultados" : "calendario", { jornada: String(j), equipo: teamFilter ?? undefined })}>
                    Detalle del partido
                  </Link>
                )}
              </div>
              {admin && selected === m.id && editor}
            </li>
          );
        })}
      </ol>
    );
  }

  if (!admin) return (
    <section className="league-calendar" id="league-calendar">
      <h2>{tab === "results" ? "Resultados por jornada" : "Calendario por jornadas"}</h2>
      <div className="event-form calendar-public-filters">
        <label htmlFor="calendar-team">Filtrar por equipo</label>
        <select id="calendar-team" value={teamFilter ?? ""} onChange={(e) => filterTeam(e.target.value)}>
          <option value="">Todos los equipos</option>
          {data.teams.map((team) => <option value={team.id} key={team.id}>{team.name}</option>)}
        </select>
        {data.rounds > 12 && <>
          <label htmlFor="calendar-round">Elegir jornada</label>
          <select id="calendar-round" value={round} onChange={(e) => setRound(Number(e.target.value))}>
            {rounds.map((j) => <option value={j} key={j}>Jornada {j} de {data.rounds}</option>)}
          </select>
        </>}
      </div>
      <VoteAccess eventId={eventId} round={round} key={eventId + ":" + round} />
      {data.rounds > 12 ? <section className="league-round"><h3>Jornada {round}</h3>{rows(round)}</section> :
      <Tabs value={String(round)} onValueChange={(v) => setRound(Number(v))}>
        <TabsList className="round-tabs" aria-label="Jornadas">
          {rounds.map((j) => {
            const games = data.matches.filter((m) => m.round === j);
            return (
              <TabsTrigger key={j} value={String(j)}>
                Jornada {j}<span>{games.filter((m) => !unresolved(m.kind)).length}/{games.length} resueltos</span>
              </TabsTrigger>
            );
          })}
        </TabsList>
        {rounds.map((j) => (
          <TabsContent key={j} value={String(j)}>
            {j === round && <section className="league-round"><h3>Jornada {j}</h3>{rows(j)}</section>}
          </TabsContent>
        ))}
      </Tabs>}
    </section>
  );

  const completed = current.length - pending.length;
  const choices = tab === "calendar" && data.state !== "preview"
    ? [...leagueMatchChoices(data), ...bracketChoices].map((match) => ({ ...match, inProgress: liveMatches.includes(match.id) }))
    : [];
  return (
    <section className="league-calendar guided-calendar" id="league-calendar">
      <header className="guided-round">
        <div>
          <h2>Jornada {round}</h2>
          <div role="status">
            {!pending.length && current.length > 0 ? (
              <><strong>Jornada {round} completada: {completed} de {current.length} partidos.</strong>
                <p>La clasificación está actualizada.</p></>
            ) : (
              <p>{completed} de {current.length} partidos resueltos
                {data.state === "active" && <> · Faltan {pending.length} {pending.length === 1 ? "partido" : "partidos"}</>}
              </p>
            )}
          </div>
        </div>
        {data.state !== "preview" && (
          tab === "results" ? (
            <Link className="action-link" href={"/admin/calendario?evento=" + eventId + "&jornada=" + round}>Abrir calendario</Link>
          ) : !remaining.length ? (
            <Link className="action-link" href={"/admin/clasificacion?evento=" + eventId}>Ver clasificación final</Link>
          ) : !pending.length && nextRound ? (
            <button className="action-link" disabled={locked} onClick={() => setRound(nextRound)}>
              Ir a jornada {nextRound}
            </button>
          ) : nextMatch && (
            <button className="action-link" disabled={locked} onClick={() => onSelect(nextMatch.id, round)}>
              {selected ? "Registrar siguiente resultado" : "Registrar resultados"}
            </button>
          )
        )}
      </header>
      <nav className="guided-actions" aria-label="Navegar entre jornadas">
        <button className="trophy-button" disabled={locked || round <= 1} onClick={() => setRound(round - 1)}>Jornada anterior</button>
        {choices.length ? (
          <AdminMatchPicker matches={choices} selected={selected} disabled={locked} onSelect={(match) => {
            if (match.stage === "league") onSelect(match.id, match.round);
            else router.push("/admin/eliminatorias?evento=" + eventId + "&partido=" + match.id + "#ko-detail");
          }} />
        ) : <label className="guided-round-select">
          <span className="sr-only">Elegir jornada</span>
          <select value={round} disabled={locked} onChange={(e) => setRound(Number(e.target.value))}>
            {rounds.map((j) => <option key={j} value={j}>Jornada {j} de {data.rounds}</option>)}
          </select>
        </label>}
        {data.state !== "preview" && <Link className="trophy-button" href={"/admin/eventos/" + eventId + "/jornadas?jornada=" + round}>
          {pending.length ? "Revisar jornada" : "Finalizar jornada"}
        </Link>}
        <button className="trophy-button" disabled={locked || round >= data.rounds} onClick={() => setRound(round + 1)}>Jornada siguiente</button>
      </nav>
      <section className="league-round" aria-label={"Partidos de la jornada " + round}>{rows(round)}</section>
      {tab !== "results" && data.state === "active" && (
        <details className="guided-options">
          <summary>Programar horarios</summary>
          <RoundSchedule key={eventId + "-" + round} data={data} eventId={eventId}
            round={round} locked={locked} startOperation={startOperation} finishOperation={finishOperation} />
        </details>
      )}
    </section>
  );
}
