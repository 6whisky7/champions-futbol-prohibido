"use client";

import { useEffect, useState } from "react";
import type { Prediction } from "@/lib/whisky-community";
import { useCommunityCommand } from "./use-community-command";

export function MatchPrediction({ event, match, homeName, awayName, closed }: {
  event: string; match: string; homeName: string; awayName: string; closed: boolean;
}) {
  const { busy, send } = useCommunityCommand();
  const [reading, setReading] = useState<{ id: number; result: Prediction | null }>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState<number>();
  const [choice, setChoice] = useState<"home" | "away">();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const result = reading?.id === retry ? reading.result : undefined;
  const open = result?.open && !closed;
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ recurso: "prediccion", evento: event, partido: match });
    async function load() {
      try {
        const response = await fetch("/api/comunidad?" + query, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw Error("unavailable");
        const result = await response.json() as Prediction | null;
        if (!controller.signal.aborted) setReading({ id: retry, result });
      } catch {
        if (!controller.signal.aborted) setFailed(retry);
      }
    }
    void load();
    return () => controller.abort();
  }, [event, match, retry]);
  async function vote(side: "home" | "away") {
    if (!open) return;
    const response = await send<Prediction>("predict", { event, match, side });
    if (!response) return;
    if (response.ok) {
      setReading({ id: retry, result: response.value });
      setChoice(side);
      setMessage({ text: "Predicción registrada." });
    } else {
      if (response.closed && result) setReading({ id: retry, result: { ...result, open: false } });
      setMessage({ text: response.message, error: true });
    }
  }
  const total = result ? result.home + result.away : 0;
  const support = result && total > 0 ? Math.round(result.home * 100 / total) : null;
  return <section className="match-prediction" aria-labelledby="match-prediction-title">
    <div className="prediction-heading">
      <h2 id="match-prediction-title">¿Quién ganará?</h2>
      {result !== undefined && <span>{open ? "Votación abierta" : closed ? "Votación cerrada" : "Votación no disponible"}</span>}
    </div>
    {result !== undefined && <div className="prediction-results" aria-live="polite">
      <ul>
        <li><strong>{homeName}</strong>{support !== null && <span>{support} %</span>}</li>
        <li><strong>{awayName}</strong>{support !== null && <span>{100 - support} %</span>}</li>
      </ul>
      <div className="prediction-bar" aria-hidden="true" data-voted={support !== null}>
        <div style={{ width: support === null ? "0%" : support + "%" }} />
      </div>
    </div>}
    {open && <>
      <div className="prediction-votes" role="group" aria-label="Elige al ganador">
        <button className="prediction-vote" disabled={busy} aria-pressed={choice === "home"} type="button" onClick={() => void vote("home")}><span>Votar por</span> {homeName}</button>
        <button className="prediction-vote" disabled={busy} aria-pressed={choice === "away"} type="button" onClick={() => void vote("away")}><span>Votar por</span> {awayName}</button>
      </div>
    </>}
    {result !== undefined && <p aria-live="polite">{total === 0 ? "Todavía no hay votos." : total + (total === 1 ? " voto emitido" : " votos emitidos")}</p>}
    {open && <p>Puedes cambiar tu voto antes del inicio.</p>}
    {result === undefined && (failed === retry ? <>
      <p role="alert">No se pudo consultar la predicción.</p>
      <button type="button" className="trophy-button" onClick={() => setRetry(retry + 1)}>Reintentar</button>
    </> : <p role="status">Consultando predicciones…</p>)}
    {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
  </section>;
}
