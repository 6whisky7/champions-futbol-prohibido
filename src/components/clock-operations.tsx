"use client";

import { useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { changeMatchClock } from "@/app/admin/match-control-actions";
import type { ClockOperation, MatchControl, ScoreSide, readClock } from "@/lib/live";

type RequestState = { op: ClockOperation; key: string; version: number; side?: ScoreSide };
export type ClockReceipt = { now: string; control: MatchControl };
type ClockState = ReturnType<typeof readClock> | null;
type SubmitClock = (op: ClockOperation, side?: ScoreSide) => void;

export function useClockOperation(event: string, match: string, version: number, onSaved: (receipt: ClockReceipt) => void) {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<RequestState>();
  const executing = useRef(false);
  async function submit(op: ClockOperation, side?: ScoreSide, previous?: RequestState) {
    if (executing.current) return;
    executing.current = true;
    const request = previous ?? { op, side, key: crypto.randomUUID(), version };
    setPending(true);
    setStatus("");
    try {
      const result = await changeMatchClock(event, match, request.op, request.version, request.key, request.side);
      if ("error" in result) {
        setStatus(result.error);
        setRetry(result.error.startsWith("No se pudo confirmar") ? request : undefined);
      } else {
        onSaved(result);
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
  return { status, setStatus, pending, submit, retry, recover: () => retry && submit(retry.op, retry.side, retry) };
}

export function MatchGoalButtons({ side, name, control, clock, locked, submit }: {
  side: ScoreSide; name: string; control?: MatchControl | null; clock: ClockState; locked: boolean; submit: SubmitClock;
}) {
  const goals = side === "home" ? control?.hg : control?.ag;
  const canScore = clock && ["playing", "golden_goal", "last_chance", "awaiting_finish", "paused", "goal_pause"].includes(clock.state);
  return <div className="clock-team-tools">
    <button type="button" className="trophy-button" aria-label={"Restar gol a " + name}
      disabled={locked || !canScore || !goals} onClick={() => submit("subtract", side)}><Minus aria-hidden="true" /></button>
    <button type="button" className="action-link" aria-label={"Añadir gol a " + name}
      disabled={locked || !canScore || control?.paused || clock?.state === "goal_pause"}
      onClick={() => submit("add", side)}><Plus aria-hidden="true" /></button>
  </div>;
}

export function canFinishClock(clock: ClockState, control?: MatchControl | null) {
  return Boolean(clock && clock.state !== "goal_pause" && control && clock.remaining === 0 &&
    control.hg !== control.ag && !control.finished_at);
}

export function MatchClockButtons({ clock, control, locked, submit, onFinish }: {
  clock: ClockState; control?: MatchControl | null; locked: boolean; submit: SubmitClock; onFinish: () => void;
}) {
  return <>
    {(control?.paused || clock?.state === "goal_pause") && <button className="trophy-button" type="button"
      disabled={locked} onClick={() => submit("resume")}>Reanudar</button>}
    {clock && ["playing", "golden_goal", "last_chance", "goal_pause"].includes(clock.state) && <button
      className="trophy-button" type="button" disabled={locked} onClick={() => submit("pause")}>Pausar</button>}
    {canFinishClock(clock, control) && <button className="trophy-button" type="button" data-danger="true"
      disabled={locked} onClick={onFinish}>Finalizar partido</button>}
  </>;
}
