"use client";

import Image from "next/image";
import { getCrest } from "@/lib/crests";
import { clockDigits, clockStates, readClock, type LiveMatch, type MatchControl, type ScoreSide } from "@/lib/live";
import { unresolved } from "@/lib/public-matches";
import { useServerTime } from "./use-match-feed";

export { clockStates } from "@/lib/live";

const serverReadingTime = new Intl.DateTimeFormat("es-CR", {
  timeZone: "America/Costa_Rica",
  hourCycle: "h23",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

export function MatchState({ state }: { state: string }) {
  return <span className="clock-state" data-state={state === "En juego" || state.startsWith("Tiempo adicional") || state === "En vivo" ? "live" : undefined}>{state}</span>;
}

export function MatchClock({ control, now, received, stale = false, snapshot = false, frameInterval, serverTime }: {
  control: MatchControl; now: string; received: number | null; stale?: boolean; snapshot?: boolean; frameInterval?: number; serverTime?: number;
}) {
  const estimate = useServerTime(now, received, serverTime === undefined && !snapshot && !control.finished_at && !control.paused && !stale, frameInterval);
  const stamp = serverTime ?? (snapshot ? Date.parse(now) : estimate);
  const clock = readClock(control, stamp);
  const kickoff = stamp - Date.parse(control.kickoff_at);
  const justStarted = clock.state === "playing" && kickoff >= 0 && kickoff < 225;
  return <div className="match-clock">
    <MatchState state={clockStates[clock.state]} />
    {clock.state === "goal_pause" && <p className="clock-goal-pause">{snapshot ? "Pausa registrada · " : "Reanudación en "}<strong role={snapshot ? undefined : "timer"}>{clock.resumeIn} s</strong></p>}
    <div className="clock-digits" role={snapshot ? undefined : "timer"} aria-label={clock.state === "countdown" ? "Segundos para el inicio" : "Cronómetro del partido"}>
      {justStarted ? 0 : clock.state === "countdown" ? clock.countdown
        : clock.state === "finished" ? clockDigits(clock.played)
          : clock.extra > 0 || clock.state === "golden_goal" || clock.state === "last_chance" ? "+" + clockDigits(clock.extra)
            : clockDigits(clock.remaining)}
    </div>
    <p className="clock-breakdown">
      <span>Jugado <strong>{clockDigits(clock.played)}</strong></span>
      <span>Restante <strong>{clockDigits(clock.remaining)}</strong></span>
      <span>Reglamentario <strong>{clockDigits(control.duration_ms / 1000)}</strong></span>
    </p>
    {snapshot && !control.finished_at && <p className="clock-caption">Lectura del servidor · <time dateTime={now}>{serverReadingTime.format(stamp)}</time> (Costa Rica)</p>}
    {control.finish_reason && <p>{control.finish_reason}</p>}
  </div>;
}

export function MatchDisplay({ match, control, tools, showScore = true }: {
  match: Pick<LiveMatch, "home_name" | "home_crest" | "away_name" | "away_crest" | "kind" | "hg" | "ag">;
  control?: MatchControl | null;
  tools?: (side: ScoreSide, name: string) => React.ReactNode;
  showScore?: boolean;
}) {
  const official = !unresolved(match.kind);
  const value = (side: ScoreSide) => side === "home" ? official ? match.hg : control?.hg ?? 0 : official ? match.ag : control?.ag ?? 0;
  const team = (side: ScoreSide) => {
    const name = match[side === "home" ? "home_name" : "away_name"] ?? "Por definir";
    const crest = match[side === "home" ? "home_crest" : "away_crest"];
    return <div className={"clock-team clock-team-" + side}>
      {crest && <Image src={"/escudos-mini/" + getCrest(crest).id + ".png"} alt="" width={104} height={104} unoptimized />}
      <h2>{name}</h2>
      {tools?.(side, name)}
    </div>;
  };
  return <div className="clock-teams">
    {team("home")}
    <div className="clock-score" role="group" aria-label={showScore && value("home") != null && value("away") != null ? "Marcador: " + value("home") + " a " + value("away") : "Sin marcador"}>
      {showScore && value("home") != null && value("away") != null
        ? <>{value("home")}<span aria-hidden="true">–</span>{value("away")}</>
        : <span aria-hidden="true">·</span>}
    </div>
    {team("away")}
  </div>;
}
