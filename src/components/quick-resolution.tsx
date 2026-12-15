"use client";

import { useRef, useState } from "react";
import { resolveMatch } from "@/app/admin/resolve-match";
import type { LiveMatch } from "@/lib/live";
import { TeamIdentity } from "./team-identity";
import styles from "./quick-resolution.module.css";

type Props = {
  event: string;
  match: LiveMatch;
  disabled: boolean;
  refresh: () => void;
};
type Request = Parameters<typeof resolveMatch>[0];

export function QuickResolution({ event, match, disabled, refresh }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = useRef(false);
  const [waiting, setWaiting] = useState(false);
  const [message, setMessage] = useState("");
  const [attempt, setAttempt] = useState<Request>();
  const [preview, setPreview] = useState<{ final: boolean; qualified: string | null }>();
  const [uncertain, setUncertain] = useState(false);
  const running = Boolean(match.control);
  const ko = match.phase === "knockout";
  const clock = match.control?.revision ?? null;
  const label = running ? "Resolver incidencia" : "Resolver sin jugar";
  const stale = attempt && (attempt.revision !== match.official_revision || attempt.clock !== clock || attempt.match !== match.id);
  const decision = attempt?.decision;
  const home = match.home_name, away = match.away_name;
  const winner = preview?.qualified ?? (decision?.endsWith("_away") ? match.home : decision?.endsWith("_home") ? match.away : null);
  const local = winner === match.home;
  const score = running ? 4 : 3;
  const replay = decision === "replay";
  const annul = decision === "null";

  function clear() {
    setAttempt(undefined);
    setPreview(undefined);
    setMessage("");
    setUncertain(false);
  }
  async function send(request: Request, commit: boolean) {
    if (busy.current) return;
    busy.current = true;
    setWaiting(true);
    setMessage("");
    setAttempt(request);
    try {
      const response = await resolveMatch(request, commit);
      setUncertain(false);
      if ("error" in response) {
        setMessage(response.error ?? "Revisa el partido.");
        setPreview(undefined);
        refresh();
      } else if (response.saved) {
        dialog.current?.close();
        clear();
        refresh();
      } else setPreview(response);
    } catch {
      setUncertain(commit);
      setMessage(commit ? "Respuesta perdida. Reintentá el mismo envío para comprobar el recibo." : "No pudimos consultar el partido. Intentá de nuevo.");
    } finally {
      setWaiting(false);
      busy.current = false;
    }
  }
  function choose(kind: string) {
    void send({event, match: match.id, phase: match.phase, revision: match.official_revision,
      clock, decision: kind, ticket: crypto.randomUUID()}, false);
  }
  return <>
    <button className={styles.open} type="button" disabled={disabled} onClick={() => {
      if (!uncertain) clear();
      dialog.current?.showModal();
    }}>{label}</button>
    <dialog ref={dialog} aria-labelledby="quick-heading" className={styles.dialog}
      onCancel={e => { if (busy.current) e.preventDefault(); }}>
      <h2 id="quick-heading">{label}</h2>
      <div className={styles.teams}>
        <TeamIdentity name={home ?? ""} crest={match.home_crest}/>
        <TeamIdentity name={away ?? ""} crest={match.away_crest}/>
      </div>
      {!preview ? <>
        <h3>{running ? "Abandono total" : "Ausencia de un equipo"}</h3>
        <p>{running ? "Solo si todo el equipo dejó el partido." : "Verificá que haya terminado la espera reglamentaria."}</p>
        {(["home","away"] as const).map(side =>
          <button key={side} type="button" disabled={waiting} onClick={()=>choose((running?"abandon_":"absence_")+(side==="home"?"away":"home"))}>
            Gana {side==="home"?home:away}<small>Pierde {side==="home"?away:home}</small>
          </button>)}
        {!running && !ko && <button disabled={waiting} onClick={()=>choose("null")}>Partido nulo · doble ausencia</button>}
        <h3>{running?"Repetición":ko?"Doble ausencia":"Reprogramación"}</h3>
        {running ? <button disabled={waiting} onClick={()=>choose("replay")}>Caída general · repetir desde cero</button>
          : ko ? <button disabled={waiting} onClick={()=>choose("double_absence")}>{match.attempt===1?"Aplazar y reprogramar":"Resolver por clasificación"}</button>
          : match.kind!=="postponed" ? <button disabled={waiting} onClick={()=>choose("postponed")}>Aplazar por doble ausencia</button>
          : <p>Ya aplazado. Cambiá la fecha desde Calendario.</p>}
      </> : <>
        <h3>{home} {winner && !preview.qualified ? (local ? score+"–0" : "0–"+score) : "vs."} {away}</h3>
        {winner ? <>
          <p>{preview.qualified?"Doble ausencia en el segundo intento. Decide la clasificación de liguilla, sin marcador.":(local?away:home)+(running?" abandonó el partido.":" no se presentó.")}</p>
          <p><strong>Gana {local?home:away}</strong> · Pierde {local?away:home}</p>
          <p>{!ko?"Victoria administrativa · 3 puntos al ganador y 0 al perdedor.":preview.final?"El ganador queda como campeón al confirmar el cierre del cuadro.":"El ganador avanza a la siguiente ronda."}</p>
        </> : <p>{annul?"Doble ausencia. Sin ganador ni puntos.":replay?"Caída general. Se repetirá desde cero. Sin ganador.":"Doble ausencia. Sin ganador. Programá la nueva fecha en Calendario."}</p>}
        <p>{running?"Se conserva el historial. Sin goles individuales añadidos.":"Sin goles ni participaciones individuales."}</p>
        {stale && !uncertain && <p role="alert">Cambió el partido. Cerrá y revisá el panel.</p>}
        <button className={styles.confirm} disabled={waiting || (!uncertain && (disabled || !!stale))}
          onClick={()=>{if(attempt)void send(attempt,true)}}>{uncertain?"Comprobar envío":annul||winner?"Confirmar resolución":replay?"Confirmar repetición":"Confirmar aplazamiento"}</button>
      </>}
      <p role="status">{waiting?"Consultando el acta…":message}</p>
      <button disabled={waiting} onClick={()=>dialog.current?.close()}>{uncertain?"Cerrar":"Cancelar"}</button>
    </dialog>
  </>;
}
