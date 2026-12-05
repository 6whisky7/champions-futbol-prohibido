"use client";

import Image from "next/image";
import Link, { type LinkProps } from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getCrest } from "@/lib/crests";
import type { MatchRound, RoundMatch } from "@/lib/match-round";
import { unresolved } from "@/lib/public-matches";
import { clockStates } from "@/lib/live";
import { VisitorTime } from "./visitor-time";
import { adminMatchControlHref } from "@/lib/match-navigation";

export type MatchLinkGuard = (href: string, event: Parameters<NonNullable<LinkProps["onNavigate"]>>[0]) => void;
type RoundLinks = { round?: MatchRound; matchId: string; eventId: string; admin?: boolean; guard?: MatchLinkGuard };

function matchHref(event: string, match: string, admin?: boolean) {
  return admin ? adminMatchControlHref(event, match) : "/eventos/" + event + "/partidos/" + match;
}

export function MatchNeighbors({ round, matchId, eventId, admin, guard }: RoundLinks) {
  const matches = round?.matches ?? [];
  const current = matches.findIndex((match) => match.id === matchId);
  if (current < 0) return null;
  const links = [
    { match: matches[current - 1], label: "Anterior partido", Icon: ChevronLeft },
    { match: matches[current + 1], label: "Siguiente partido", Icon: ChevronRight },
  ];
  return <nav className="match-neighbors" aria-label="Cambiar partido">
    {links.map(({ match, label, Icon }, index) => {
      const text = <>{index === 0 && <Icon aria-hidden="true" size={18} />}{label}{index === 1 && <Icon aria-hidden="true" size={18} />}</>;
      if (!match) return <button key={label} className="trophy-button" type="button" disabled>{text}</button>;
      const href = matchHref(eventId, match.id, admin);
      return <Link key={label} className="trophy-button" href={href} prefetch={false} onNavigate={(event) => guard?.(href, event)}>{text}</Link>;
    })}
    <a className="round-shortcut" href="#match-round-title" onClick={() => document.getElementById("match-round-title")?.focus({ preventScroll: true })}>
      Ver partidos de la {round?.title.startsWith("Jornada ") ? "jornada" : "ronda"}
    </a>
  </nav>;
}

function Team({ name, crest }: { name: string; crest: string | null }) {
  return <span className="round-match-team">
    {crest && <Image src={getCrest(crest).src} width={24} height={24} alt="" />}
    <span title={name}>{name}</span>
  </span>;
}

function RoundCard({ match, current, upcoming, href, guard }: {
  match: RoundMatch; current: boolean; upcoming: boolean; href: string; guard?: MatchLinkGuard;
}) {
  const status = match.clock ? clockStates[match.clock] : match.kind === "sport" ? "Finalizado"
    : !unresolved(match.kind) ? "Resolución administrativa" : upcoming ? "Próximo" : "Pendiente";
  const live = match.clock === "playing" || match.clock === "golden_goal" || match.clock === "last_chance";
  return <Link href={href} prefetch={false} className="round-match-card" aria-current={current ? "page" : undefined}
    onNavigate={(event) => guard?.(href, event)}>
    <span className="round-match-pair">
      <Team name={match.home} crest={match.homeCrest} />
      <Team name={match.away} crest={match.awayCrest} />
      {match.score && <strong className="round-match-score" aria-label={(match.clock ? "Marcador provisional: " : "Resultado oficial: ") + match.score.join(" a ")}>
        <span aria-hidden="true">{match.score[0]}</span><span aria-hidden="true">{match.score[1]}</span>
      </strong>}
    </span>
    <span className="round-match-meta">
      <span className="round-match-state" data-live={live ? "true" : undefined} data-next={upcoming ? "true" : undefined}>{status}</span>
      {match.reprogrammed && <span className="round-match-rescheduled">Reprogramado</span>}
    </span>
    <span className="round-match-time">{match.scheduledAt ? <VisitorTime date={match.scheduledAt} /> : "Sin horario confirmado"}</span>
  </Link>;
}

export function RoundSchedule({ round, matchId, eventId, admin, guard }: RoundLinks) {
  if (!round?.matches.length) return null;
  return <section className="match-round-list" aria-labelledby="match-round-title">
    <h2 id="match-round-title" tabIndex={-1}>Partidos · {round.title}</h2>
    <ul data-scroll={round.matches.length > 6 ? "true" : undefined} tabIndex={round.matches.length > 6 ? 0 : undefined} aria-label="Encuentros de la jornada">
      {round.matches.map((match) => <li key={match.id}>
        <RoundCard match={match} current={match.id === matchId} upcoming={match.id === round.nextId}
          href={matchHref(eventId, match.id, admin)} guard={guard} />
      </li>)}
    </ul>
  </section>;
}
