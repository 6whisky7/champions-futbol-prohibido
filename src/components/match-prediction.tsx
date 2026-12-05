"use client";

import { useState } from "react";
import type { Prediction } from "@/lib/whisky-community";
import { useCommunityCommand } from "./use-community-command";

export function MatchPrediction({ event, match, homeName, awayName }: {
  event: string; match: string; homeName: string; awayName: string;
}) {
  const { busy, send } = useCommunityCommand();
  const [result, setResult] = useState<Prediction | null>();
  const [reading, setReading] = useState(false);
  const [choice, setChoice] = useState<"home" | "away">();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  async function load() {
    if (reading) return;
    setReading(true);
    setMessage(undefined);
    try {
      const query = new URLSearchParams({ recurso: "prediccion", evento: event, partido: match });
      const response = await fetch("/api/comunidad?" + query);
      if (!response.ok) throw Error("unavailable");
      setResult(await response.json() as Prediction | null);
    } catch { setMessage({ text: "No se pudo consultar la predicción.", error: true }); }
    finally { setReading(false); }
  }
  async function vote(side: "home" | "away") {
    const response = await send<Prediction>("predict", { event, match, side });
    if (!response) return;
    if (response.ok) {
      setResult(response.value);
      setChoice(side);
      setMessage({ text: "Predicción registrada." });
    } else {
      if (response.closed) setResult(result && { ...result, open: false });
      setMessage({ text: response.message, error: true });
    }
  }
  const total = result ? result.home + result.away : 0;
  const support = result && total > 0 ? Math.round(result.home * 100 / total) : null;
  return <details className="community-card match-prediction" onToggle={(event) => {
    if (event.currentTarget.open && result === undefined && !reading) void load();
  }}>
    <summary>Predicciones del partido</summary>
    {reading && <p role="status">Consultando predicciones…</p>}
    {result?.open && <div>
      <h2>¿Quién ganará?</h2>
      <p>Puedes cambiar tu voto hasta que se inicie el partido.</p>
      <div className="guided-actions" role="group" aria-label="Elige al ganador">
        <button className="trophy-button" disabled={busy} aria-pressed={choice === "home"} type="button" onClick={() => void vote("home")}>{homeName}</button>
        <button className="trophy-button" disabled={busy} aria-pressed={choice === "away"} type="button" onClick={() => void vote("away")}>{awayName}</button>
      </div>
    </div>}
    {!reading && result !== undefined && !result?.open && <p>La votación está cerrada o aún no está disponible.</p>}
    {support !== null && <ul className="prediction-results">
      <li><strong>{homeName}</strong> <span>{support} %</span></li>
      <li><strong>{awayName}</strong> <span>{100 - support} %</span></li>
    </ul>}
    {result && (total > 0 || result.open) && <p>{total === 0 ? "Todavía no hay votos." : total + (total === 1 ? " voto emitido" : " votos emitidos")}</p>}
    {message && <p role={message.error ? "alert" : "status"}>{message.text}</p>}
    {!reading && result === undefined && message?.error && <button type="button" className="trophy-button" onClick={() => void load()}>Reintentar</button>}
  </details>;
}
