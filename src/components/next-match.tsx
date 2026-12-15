"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { VisitorTime } from "./visitor-time";
import type { PublicMatch } from "@/lib/public-matches";
export function NextMatch({ eventId, match, compact=false, onMatchPage=false }: { eventId: string; match: PublicMatch | null; compact?:boolean; onMatchPage?:boolean }) {
  const [clock, setClock] = useState<number | null>(null);
  useEffect(() => {
    if (!match?.scheduled_at) return;
    const kickoff = Date.parse(match.scheduled_at);
    if (!Number.isFinite(kickoff)) return;
    let timer: number | undefined;
    function update() {
      window.clearInterval(timer);
      if (document.hidden) return;
      const now = Date.now();
      setClock(now);
      if (now < kickoff) timer = window.setInterval(tick, 1000);
    }
    function tick() {
      const now = Date.now();
      if (document.hidden || now >= kickoff) window.clearInterval(timer);
      if (!document.hidden) setClock(now);
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [match?.scheduled_at]);
  const seconds = clock !== null && match?.scheduled_at ? Math.max(0, Math.ceil((Date.parse(match.scheduled_at) - clock) / 1000)) : null;
  const countdown = seconds === null ? "Preparando cuenta regresiva…" : seconds === 0 ? "Hora prevista alcanzada. Espera la convocatoria del organizador." : `${Math.floor(seconds / 86400)} d · ${String(Math.floor(seconds / 3600) % 24).padStart(2,"0")} h · ${String(Math.floor(seconds / 60) % 60).padStart(2,"0")} min · ${String(seconds % 60).padStart(2,"0")} s`;
  return <section className={compact?'next-match next-match-compact':'admin-surface next-match'}><p className="next-match-label">Próximo partido programado</p>
    {match?.scheduled_at ? <><h2>{match.homeName} <span>contra</span> {match.awayName}</h2><p>{match.phase}</p>
      <p><VisitorTime date={match.scheduled_at} />{match.schedule_tentative && " · Horario tentativo"}</p>
      <p className="match-countdown" aria-live="off">{countdown}</p>
      <div className="admin-tabs">{!onMatchPage && <Link className="action-link" href={`/eventos/${eventId}/partidos/${match.id}`}>Ver partido</Link>}<a className="trophy-button" href={`/eventos/${eventId}/partidos/${match.id}/calendario`}>Añadir a mi calendario (.ics)</a></div><p className="admin-note">La descarga no se sincroniza automáticamente. Revisa aquí los cambios de horario; la cuenta regresiva no inicia el partido ni la espera de cinco minutos.</p></> : <><h2>Horario por confirmar</h2><p>El organizador todavía no ha programado un próximo partido con ambos equipos definidos. Consulta el calendario para ver los cruces confirmados.</p><Link href={`/eventos/${eventId}/calendario`}>Consultar calendario</Link></>}
  </section>;
}
