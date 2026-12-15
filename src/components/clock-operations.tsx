"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import {
  changeMatchClock,
  updateParticipation,
  clockReceipt,
} from "@/app/admin/match-control-actions";
import type {
  ClockOperation,
  MatchControl,
  ScoreSide,
  readClock,
} from "@/lib/live";
import type { Change } from "@/lib/participation";

type RequestState = {
  op: ClockOperation;
  key: string;
  version: number;
  side?: ScoreSide;
  stamp: number;
  roster: boolean;
};
export type ClockReceipt = { now: string; control: MatchControl };
type ClockState = ReturnType<typeof readClock> | null;
type SubmitClock = (op: ClockOperation, side?: ScoreSide) => void;

function store(slot: string, request?: RequestState) {
  try {
    if (request) sessionStorage.setItem(slot, JSON.stringify(request));
    else sessionStorage.removeItem(slot);
  } catch {
    /* Recovery stays in memory when storage is unavailable. */
  }
}
export function useClockOperation(
  event: string,
  match: string,
  version: number,
  onSaved: (receipt: ClockReceipt) => void,
  scope?: string,
  refresh?: () => void,
) {
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<RequestState>();
  const [adding, setAdding] = useState<RequestState>();
  const [capture, setCapture] = useState<string>();
  const executing = useRef(false);
  const slot = ["cfp-clock", scope, event, match].join(":");
  function clear() {
    store(slot);
    setRetry(undefined);
  }
  async function perform(
    request: RequestState,
    command?: Change,
    lookup = false,
  ) {
    if (executing.current) return;
    executing.current = true;
    setPending(true);
    if (!lookup && request.op === "add") setAdding(request);
    setStatus("");
    try {
      if (!lookup) store(slot, request);
      const receipt = lookup
        ? await clockReceipt(event, match, request.key)
        : null;
      if (lookup && !receipt) {
        // A lost request is not proof of a failed transaction. Explicit retries only.
        if (request.roster || version !== request.version) {
          clear();
          refresh?.();
          setStatus(
            "Sin recibo. Comprueba la última lectura y vuelve a confirmar la selección si sigue pendiente.",
          );
        } else {
          setRetry(request);
          setStatus(
            "Sin recibo. Revisa el estado antes de reenviar la misma acción.",
          );
        }
        return;
      }
      const result =
        receipt ??
        (command
          ? await updateParticipation(
              event,
              match,
              request.version,
              request.key,
              command,
            )
          : await changeMatchClock(
              event,
              match,
              request.op,
              request.version,
              request.key,
              request.side,
            ));
      if ("error" in result) {
        setStatus(result.error);
        if (result.error.startsWith("No se pudo")) setRetry(request);
        else {
          clear();
          refresh?.();
        }
      } else {
        clear();
        if (request.op === "add") setCapture(result.now);
        onSaved(result);
        setStatus(lookup ? "Acción recuperada." : "Cambio guardado.");
        if (lookup || request.roster || request.op === "add") refresh?.();
        return true;
      }
    } catch {
      setStatus("Respuesta pendiente. Consulta el recibo antes de repetir.");
      setRetry(request);
    } finally {
      executing.current = false;
      setPending(false);
      setAdding(undefined);
    }
  }
  const restore = useEffectEvent(() => {
    if (!scope || executing.current) return;
    try {
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith("cfp-stats:")) {
          const x = JSON.parse(sessionStorage.getItem(key) ?? "null");
          if (
            key.split(":")[1] !== scope ||
            !x ||
            Date.now() - x.time > 1800000
          )
            sessionStorage.removeItem(key);
          continue;
        }
        if (!key.startsWith("cfp-clock:") && !key.startsWith("cfp-picks:"))
          continue;
        const data = JSON.parse(sessionStorage.getItem(key) ?? "null");
        if (
          key.split(":")[1] !== scope ||
          !data ||
          Date.now() - data.stamp > 1800000
        ) {
          sessionStorage.removeItem(key);
          continue;
        }
        if (key === slot) {
          setRetry(data);
          void perform(data, undefined, true);
        }
      }
    } catch {
      store(slot);
    }
  });
  useEffect(() => {
    const check = () => restore();
    const start = window.setTimeout(check, 0);
    window.addEventListener("online", check);
    return () => {
      window.clearTimeout(start);
      window.removeEventListener("online", check);
    };
  }, [scope, slot]);
  function submit(op: ClockOperation, side?: ScoreSide, command?: Change) {
    if (!retry)
      return perform(
        {
          op,
          side,
          key: crypto.randomUUID(),
          version,
          stamp: Date.now(),
          roster: !!command,
        },
        command,
      );
  }
  return {
    capture,
    dismiss: () => setCapture(undefined),
    display: (control?: MatchControl | null) =>
      control && adding?.side && adding.version === control.revision
        ? {
            ...control,
            [adding.side === "home" ? "hg" : "ag"]:
              control[adding.side === "home" ? "hg" : "ag"] + 1,
          }
        : control,
    adding: !!adding,
    status,
    setStatus,
    pending,
    retry,
    submit,
    recover: () => retry && perform(retry, undefined, true),
    resend: () =>
      retry && !retry.roster && retry.version === version && perform(retry),
  };
}

export function MatchGoalButtons({
  onRemove,
  side,
  name,
  control,
  clock,
  locked,
  submit,
}: {
  onRemove?: (s: ScoreSide) => void;
  side: ScoreSide;
  name: string;
  control?: MatchControl | null;
  clock: ClockState;
  locked: boolean;
  submit: SubmitClock;
}) {
  const goals = side === "home" ? control?.hg : control?.ag;
  const canScore =
    clock &&
    [
      "playing",
      "golden_goal",
      "last_chance",
      "awaiting_finish",
      "paused",
      "goal_pause",
    ].includes(clock.state);
  return (
    <div className="clock-team-tools">
      <button
        type="button"
        className="trophy-button"
        aria-label={"Restar gol a " + name}
        disabled={locked || !canScore || !goals}
        onClick={() => (onRemove ? onRemove(side) : submit("subtract", side))}
      >
        <Minus aria-hidden="true" />
      </button>
      <button
        type="button"
        className="action-link"
        aria-label={"Añadir gol a " + name}
        disabled={
          locked ||
          !canScore ||
          control?.paused ||
          clock?.state === "goal_pause"
        }
        onClick={() => submit("add", side)}
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  );
}

export function canFinishClock(
  clock: ClockState,
  control?: MatchControl | null,
) {
  return Boolean(
    clock &&
      clock.state !== "goal_pause" &&
      control &&
      clock.remaining === 0 &&
      control.hg !== control.ag &&
      !control.finished_at,
  );
}

export function MatchClockButtons({
  clock,
  control,
  locked,
  submit,
  onFinish,
}: {
  clock: ClockState;
  control?: MatchControl | null;
  locked: boolean;
  submit: SubmitClock;
  onFinish: () => void;
}) {
  return (
    <>
      {(control?.paused || clock?.state === "goal_pause") && (
        <button
          className="trophy-button"
          type="button"
          disabled={locked}
          onClick={() => submit("resume")}
        >
          Reanudar
        </button>
      )}
      {clock &&
        ["playing", "golden_goal", "last_chance", "goal_pause"].includes(
          clock.state,
        ) && (
          <button
            className="trophy-button"
            type="button"
            disabled={locked}
            onClick={() => submit("pause")}
          >
            Pausar
          </button>
        )}
      {canFinishClock(clock, control) && (
        <button
          className="trophy-button"
          type="button"
          data-danger="true"
          disabled={locked}
          onClick={onFinish}
        >
          Finalizar partido
        </button>
      )}
    </>
  );
}
