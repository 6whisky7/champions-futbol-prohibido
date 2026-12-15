"use client";

import {Lamina} from "@/components/lamina";
import { GoalHistory } from "./goal-history";
import type { ReactNode } from "react";
import type { LiveMatch } from "@/lib/live";
import type { MatchDetailFeed } from "@/lib/match-lineups";
import { feedIntervals } from "@/lib/feed-intervals";
import { MatchLineupCards } from "./match-lineups";
import { MiniStandings } from "./mini-standings";
import { MatchNeighbors, RoundSchedule } from "./match-round";
import { unresolved } from "@/lib/public-matches";
import { MatchClock, MatchDisplay, MatchState } from "./match-display";
import { DrawResults } from "./standings-roulette";
import { useMatchFeed } from "./use-match-feed";
import {MatchPreview} from "./match-preview";
import { MatchPrediction } from "./match-prediction";

function newer(current: MatchDetailFeed, incoming: MatchDetailFeed) {
  const a = current.live?.matches[0], b = incoming.live?.matches[0];
  if (!a) return true;
  if (!b || a.id !== b.id) return false;
  if (a.official_revision !== b.official_revision) return b.official_revision > a.official_revision;
  if ((b.working?.revision ?? 0) < (a.working?.revision ?? 0)) return false;
  return (b.control?.revision ?? 0) >= (a.control?.revision ?? 0);
}

const interval = (data: MatchDetailFeed) => {
  const match = data.live?.matches[0];
  if (!match || !unresolved(match.kind)) return feedIntervals.publicScore;
  // A confirmed kickoff has a ten-second countdown.
  return match.control ? 4000 : 8500;
};

export function PublicMatchClock({ eventId, initial, matchId, homeId, awayId, fallback, pendingTools, finished = false }: {
  pendingTools?: ReactNode;
  finished?: boolean;
  eventId: string; initial: MatchDetailFeed; matchId: string; homeId?: string | null; awayId?: string | null;
  fallback: Pick<LiveMatch, "home_name" | "home_crest" | "away_name" | "away_crest" | "kind" | "hg" | "ag">;
}) {
  const { sample, offline, unavailable } = useMatchFeed("/api/competicion/" + eventId + "?partido=" + matchId, initial, interval, { accept: newer, enabled: !finished, immediate: unresolved(fallback.kind) });
  const current = sample.data.live?.matches.find((m) => m.id === matchId);
  const match = current ?? fallback;
  const control = current?.control;
  if (unavailable) return <p role="status">El partido ya no está disponible.</p>;
  const official = !unresolved(match.kind);
  return <><div className="match-arena"><section className="admin-surface clock-board" aria-label="Marcador del partido">
    <MatchDisplay match={match} control={control} showScore={Boolean(control) || official} />
    {control ? <MatchClock control={control} now={sample.data.now} received={sample.received} stale={offline} frameInterval={500} /> : <div className="match-clock">
      <MatchState state={!official ? "Por jugar" : match.kind === "sport" ? "Finalizado" : "Resolución administrativa"} />
    </div>}
    <p className="clock-caption">{!official ? control ? "Marcador provisional" : "Pendiente de resolución oficial" : match.kind === "sport" ? "Resultado deportivo oficial" : "Resolución administrativa · fuera del récord deportivo"}</p>
    {sample.data.lineups?.historyReview && <p className="clock-caption" role="status">El resultado es oficial. El historial de goles está en revisión.</p>}
    {official&&<Lamina query={"e="+eventId+"&partido="+matchId} types={match.kind==="sport"?["resultado","mvp"]:["resultado"]}/>}
      <GoalHistory goals={sample.data.lineups?.goals}/>
    {offline && <p className="clock-caption" role="status">Sin actualización · última lectura disponible</p>}
    {official && unresolved(fallback.kind) && <a className="action-link" href={"./" + matchId + "/imagen?vertical=1"} download>Descargar tarjeta vertical (PNG)</a>}
    {(current?.home ?? homeId) && (current?.away ?? awayId) && <MatchPrediction
      key={matchId + "/" + (current?.home ?? homeId) + "/" + (current?.away ?? awayId)}
      event={eventId} match={matchId} homeName={match.home_name ?? "Local"} awayName={match.away_name ?? "Visitante"}
      closed={finished || official || Boolean(control)}
    />}
    {(current?.home ?? homeId) && (current?.away ?? awayId) && <MatchPreview key={matchId} event={eventId} match={matchId} started={Boolean(control && Date.parse(control.kickoff_at)<=Date.parse(sample.data.now)) || official} />}
    <MatchNeighbors round={sample.data.round} matchId={matchId} eventId={eventId} />
    <MatchLineupCards eventId={eventId} lineups={sample.data.lineups} home={match.home_name} away={match.away_name} />
  </section><div className="match-arena-sidebar">
      <MiniStandings rows={sample.data.standings} eventId={eventId} home={current?.home ?? homeId} away={current?.away ?? awayId} />
      <RoundSchedule round={sample.data.round} eventId={eventId} matchId={matchId} />
    </div></div>{!official && !control && pendingTools}<DrawResults eventId={eventId} draws={sample.data.draws} baseline={initial.draws} /></>;
}
