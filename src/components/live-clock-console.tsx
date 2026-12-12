"use client";

import { useState } from "react";
import { MatchClock, MatchDisplay } from "./match-display";
import { canFinishClock, MatchClockButtons, MatchGoalButtons, useClockOperation, type ClockReceipt } from "./clock-operations";
import { useServerTime } from "./use-match-feed";
import { readClock, type LiveMatch, type MatchControl } from "@/lib/live";

export function LiveClockConsole({ scope,eventId, match, control, now, offline, onSaved }: {
  scope?:string; eventId: string; match: LiveMatch; control: MatchControl; now: string; offline: boolean; onSaved: (receipt: ClockReceipt) => void;
}) {
  const clockTime = useServerTime(now, null, !offline && !control.paused && !control.finished_at);
  const clock = readClock(control, clockTime);
  const operation = useClockOperation(eventId, match.id, control.revision, onSaved,scope);
  const [confirm, setConfirm] = useState(false);
  const locked = offline || operation.pending || Boolean(operation.retry);
  return <div className="live-clock-console">
    <MatchDisplay match={match} control={control} tools={control.finished_at ? undefined : (side, name) =>
      <MatchGoalButtons side={side} name={name} clock={clock} control={control} locked={locked}
        submit={(op, side) => void operation.submit(op, side)} />} />
    <MatchClock control={control} now={now} received={null} stale={offline} serverTime={clockTime} />
    <div className="clock-actions">
      <MatchClockButtons clock={clock} control={control} locked={locked}
        submit={(op) => void operation.submit(op)} onFinish={() => setConfirm(true)} />
      {operation.retry && <button className="trophy-button" type="button" disabled={offline || operation.pending}
        onClick={() => void operation.recover()}>Recuperar acción</button>}
    </div>
    {operation.retry&&!operation.retry.roster&&operation.status.startsWith("Sin recibo.")&&<button className="trophy-button" type="button" onClick={()=>void operation.resend()}>Reenviar misma acción</button>}
    {confirm && <div className="clock-confirm">
      <p>Confirma el marcador para registrarlo como resultado oficial.</p>
      <button className="trophy-button" type="button" onClick={() => setConfirm(false)}>Cancelar</button>
      <button className="action-link" type="button" disabled={locked || !canFinishClock(clock, control)}
        onClick={() => { setConfirm(false); void operation.submit("finish"); }}>Confirmar resultado</button>
    </div>}
    {(operation.pending || operation.status) && <p className="save-status" role="status"
      data-state={operation.pending ? "saving" : operation.status === "Cambio guardado." ? "saved" : "error"}>
      {operation.pending ? "Guardando…" : operation.status}
    </p>}
  </div>;
}
