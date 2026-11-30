"use client";

import Link from "next/link";
import Image from "next/image";
import { useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { changeMatchClock } from "@/app/admin/match-control-actions";
import { getCrest } from "@/lib/crests";
import { clockDigits, readClock, type ClockOperation, type LiveDocument, type LiveMatch, type MatchControl, type ScoreSide } from "@/lib/live";
import { unresolved } from "@/lib/public-matches";
import { useMatchFeed, useServerTime } from "./use-match-feed";

export const clockStates = {
  countdown: "Cuenta regresiva", playing: "En juego", paused: "Pausado",
  golden_goal: "Tiempo adicional · gol de oro", last_chance: "Tiempo adicional · última oportunidad",
  awaiting_finish: "Pendiente de finalización", finished: "Finalizado",
} as const;

export function MatchState({ state }: { state: string }) {
  return <span className="clock-state" data-state={state === "En juego" || state.startsWith("Tiempo adicional") || state === "En vivo" ? "live" : undefined}>{state}</span>;
}

export function MatchClock({ control, now, received, stale = false }: {
  control: MatchControl; now: string; received: number | null; stale?: boolean;
}) {
  const stamp = useServerTime(now, received, !control.finished_at && !control.paused && !stale);
  const clock = readClock(control, stamp);
  const kickoff = stamp - Date.parse(control.kickoff_at);
  const justStarted = clock.state === "playing" && kickoff >= 0 && kickoff < 225;
  return <div className="match-clock">
    <MatchState state={clockStates[clock.state]} />
    <div className="clock-digits" role="timer" aria-label={clock.state === "countdown" ? "Segundos para el inicio" : "Cronómetro del partido"}>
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
      {crest && <Image src={getCrest(crest).src} alt="" width={104} height={104} />}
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

const isControlling = (d: LiveDocument) => d.matches.some((m) => m.control && !m.control.finished_at);
type RequestState = { op: ClockOperation; key: string; version: number; side?: ScoreSide };
export function MatchControlPanel({ initial, matchId, duration }: { initial: LiveDocument; matchId: string; duration: number }) {
  const { sample, offline } = useMatchFeed("/api/live/" + initial.event.id, initial, isControlling);
  const [accepted, setAccepted] = useState<{ now: string; control: MatchControl }>();
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<RequestState>();
  const [confirm, setConfirm] = useState<"start" | "finish">();
  const executing = useRef(false);
  const match = sample.data.matches.find((m) => m.id === matchId);
  const optimistic = accepted && accepted.now > sample.data.now ? accepted : undefined;
  const control = optimistic?.control ?? match?.control;
  const now = optimistic?.now ?? sample.data.now;
  const received = optimistic ? null : sample.received;
  const stamp = useServerTime(now, received, Boolean(control && !control.finished_at && !control.paused) && !offline);
  const clock = control ? readClock(control, stamp) : null;
  if (!match) return <p role="status">El encuentro ya no está disponible.</p>;
  const event = initial.event.id;
  const back = match.phase === "knockout" ? "eliminatorias" : "calendario";
  const destination = "/admin/" + back + "?evento=" + event + "&partido=" + matchId;
  const mayStart = match.active && unresolved(match.kind) && Boolean(match.home && match.away);
  const canScore = clock && ["playing", "golden_goal", "last_chance", "awaiting_finish", "paused"].includes(clock.state);
  const lock = pending || offline || Boolean(retry);

  async function submit(op: ClockOperation, side?: ScoreSide, previous?: RequestState) {
    if (executing.current) return;
    executing.current = true;
    const request = previous ?? { op, side, key: crypto.randomUUID(), version: control?.revision ?? 0 };
    setPending(true);
    setConfirm(undefined);
    setStatus("");
    try {
      const result = await changeMatchClock(event, matchId, request.op, request.version, request.key, request.side);
      if ("error" in result) {
        setStatus(result.error);
        setRetry(result.error.startsWith("No se pudo confirmar") ? request : undefined);
      } else {
        setAccepted(result);
        setStatus("Cambio guardado.");
        setRetry(undefined);
      }
    } catch {
      setStatus("Se perdió la respuesta. Puedes recuperar el resultado de la misma acción.");
      setRetry(request);
    } finally {
      executing.current = false;
      setPending(false);
    }
  }
  const canFinish = clock && control && clock.remaining === 0 && control.hg !== control.ag && !control.finished_at;
  return <section className="clock-board" aria-labelledby="clock-match-title">
    <header className="clock-header">
      <Link href={destination}>Volver a {back === "calendario" ? "calendario" : "eliminatorias"}</Link>
      <h2 id="clock-match-title">Marcador y cronómetro</h2>
      <p>{initial.event.name} · {match.phase_label}</p>
      <details><summary>Identificación del encuentro</summary><code>{matchId}</code></details>
    </header>
    <MatchDisplay match={match} control={control} tools={(side, name) => {
      const goals = side === "home" ? control?.hg : control?.ag;
      return <div className="clock-team-tools">
        <button type="button" className="trophy-button" aria-label={"Restar gol a " + name} disabled={lock || !canScore || !goals} onClick={() => void submit("subtract", side)}><Minus aria-hidden="true" /></button>
        <button type="button" className="action-link" aria-label={"Añadir gol a " + name} disabled={lock || !canScore || control?.paused} onClick={() => void submit("add", side)}><Plus aria-hidden="true" /></button>
      </div>;
    }} />
    {control ? <MatchClock control={control} now={now} received={received} stale={offline} /> : <div className="match-clock">
      <MatchState state={mayStart ? "Por jugar" : match.kind === "sport" ? "Finalizado" : "Resolución administrativa"} />
      <p>Duración reglamentaria · {duration} min</p>
    </div>}
    {offline && <p role="status">Sin conexión con el marcador. Se conserva la última lectura.</p>}
    {status && <p role="status">{status}</p>}
    {retry && <button className="trophy-button" type="button" disabled={pending || offline} onClick={() => void submit(retry.op, retry.side, retry)}>Recuperar acción</button>}
    <div className="clock-actions">
      {!control && mayStart && <button className="action-link" type="button" disabled={lock} onClick={() => setConfirm("start")}>Iniciar cuenta de 10 segundos</button>}
      {control?.paused && <button className="trophy-button" type="button" disabled={lock} onClick={() => void submit("resume")}>Reanudar</button>}
      {clock && ["playing", "golden_goal", "last_chance"].includes(clock.state) && <button className="trophy-button" type="button" disabled={lock} onClick={() => void submit("pause")}>Pausar</button>}
      {canFinish && <button className="action-link" type="button" disabled={lock} onClick={() => setConfirm("finish")}>Finalizar partido</button>}
      {confirm && <div className="clock-confirm">
        <p>{confirm === "start" ? "Confirma que ambos equipos y la sala estén listos." : "Confirma el marcador para registrarlo como resultado oficial."}</p>
        <button className="trophy-button" type="button" onClick={() => setConfirm(undefined)}>Cancelar</button>
        <button className="action-link" type="button" disabled={lock || (confirm === "finish" && !canFinish)} onClick={() => void submit(confirm)}>{confirm === "start" ? "Confirmar inicio" : "Confirmar resultado"}</button>
      </div>}
    </div>
    {control && <p><Link href={"/admin/live?evento=" + event + "#live-history"}>Consultar historial privado de LIVE</Link></p>}
  </section>;
}
