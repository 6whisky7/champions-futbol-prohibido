"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { saveKnockoutSchedule, type KnockoutScheduleDraft } from "@/app/admin/knockout-schedule-action";
import { costaRicaInstant } from "@/lib/event-setup";
import Link from "next/link";
import { outsideEvent, type EventBounds } from "@/lib/round-planning";
import { localDate } from "@/lib/events";
import { knockoutDate, type Knockout } from "@/lib/knockout";

type ScheduleProps = {
  eventId: string; data: Knockout; round: number; bounds?: EventBounds; matchId?: string; duration?: number; interval?: number;
};

export function KnockoutSchedule(props: ScheduleProps) {
  const [session, setSession] = useState(0);
  return <ScheduleEditor key={session} {...props} reset={() => setSession((value) => value + 1)} />;
}

function ScheduleEditor({ eventId, data, round, bounds, matchId, duration = 5, interval = 15, reset }: ScheduleProps & { reset: () => void }) {
  const router = useRouter();
  const matches = data.matches.filter((m) => m.round === round && (!matchId || m.id === matchId) &&
    !m.winner && !m.control && ["pending", "postponed", "replay"].includes(m.kind));
  const team = (id: string | null) => data.teams.find((t) => t.id === id)?.name ?? "Por definir";
  const initial = matches.map((m) => ({
    id: m.id, date: localDate(m.scheduled_at), tentative: Boolean(m.schedule_tentative || !m.home || !m.away),
  }));
  const [drafts, setDrafts] = useState(initial);
  const [start, setStart] = useState(initial.find((d) => d.date)?.date ?? "");
  const [gap, setGap] = useState(Math.max(interval, duration));
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<KnockoutScheduleDraft[]>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [saved, setSaved] = useState(false);
  const [version] = useState(data.revision);
  const pending = useRef(false);
  const retry = useRef<{ payload: string; key: string }>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const editHeading = useRef<HTMLHeadingElement>(null);
  const outOfDate = data.revision !== version;
  const label = (id: string) => {
    const m = matches.find((match) => match.id === id);
    return m ? "Partido " + m.number + " · " + team(m.home) + " — " + team(m.away) : "Partido";
  };
  function propose() {
    const date = costaRicaInstant(start);
    if (!date || !Number.isInteger(gap) || gap < duration || gap > 1440) {
      setMessage("Indica un inicio válido y un intervalo de " + duration + " a 1440 minutos.");
      return;
    }
    setDrafts(drafts.map((d, i) => ({
      ...d, date: localDate(new Date(Date.parse(date) + i * gap * 60000).toISOString()),
    })));
    setMessage("");
  }
  function prepare(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (outOfDate) return;
    const changes: KnockoutScheduleDraft[] = [];
    for (const match of matches) {
      const draft = drafts.find((d) => d.id === match.id);
      if (!draft) continue;
      const previous = localDate(match.scheduled_at);
      const date = draft.date === previous ? match.scheduled_at : costaRicaInstant(draft.date);
      if (draft.date && !date) {
        setMessage("Indica una fecha y hora válidas para " + label(draft.id) + ".");
        return;
      }
      const tentative = Boolean(date && (draft.tentative || !match.home || !match.away));
      if (date !== match.scheduled_at || tentative !== Boolean(match.scheduled_at && match.schedule_tentative)) {
        if (date && bounds && outsideEvent(date, bounds)) {
          setMessage(label(draft.id) + " queda fuera de las fechas del evento. Cambia la hora o revisa los límites antes de guardar.");
          return;
        }
        changes.push({ id: match.id, date, tentative });
      }
    }
    if (!changes.length) {
      setMessage("Cambia al menos un horario o su confirmación.");
      return;
    }
    const changesById = new Map(changes.map((d) => [d.id, d]));
    const schedule = data.matches.flatMap((m) => {
      if (m.winner || !["pending", "postponed", "replay"].includes(m.kind)) return [];
      const change = changesById.get(m.id);
      const date = change ? change.date : m.scheduled_at;
      return date ? [{ m, start: Date.parse(date), changed: Boolean(change) }] : [];
    });
    const slot = duration * 60000;
    const conflict = schedule.find((a) => a.changed && schedule.some((b) => a.m.id !== b.m.id &&
      ((a.start < b.start + slot && b.start < a.start + slot) ||
       ([a.m.home_source, a.m.away_source].includes(b.m.id) && b.start + slot > a.start) ||
       ([b.m.home_source, b.m.away_source].includes(a.m.id) && a.start + slot > b.start))));
    if (conflict) {
      setMessage(label(conflict.m.id) + ": coincide con otro horario o se adelanta al partido que define un participante.");
      return;
    }
    if (reason.trim().length < 3) {
      setMessage("Indica un motivo de al menos tres caracteres.");
      return;
    }
    setReview(changes);
    setMessage("");
    requestAnimationFrame(() => reviewHeading.current?.focus());
  }
  async function save() {
    if (!review || pending.current || outOfDate) return;
    pending.current = true;
    setBusy(true);
    setMessage("");
    const payload = JSON.stringify([review, reason.trim()]);
    if (retry.current?.payload !== payload) retry.current = { payload, key: crypto.randomUUID() };
    try {
      const result = await saveKnockoutSchedule(eventId, version, review, reason, retry.current.key);
      setMessage(result.message);
      if (result.ok) {
        setSaved(true);
        setReview(undefined);
        router.refresh();
        window.dispatchEvent(new Event("cfp-admin-refresh"));
      }
    } catch {
      setMessage("No se pudo confirmar el guardado. Puedes reintentar con estos mismos horarios.");
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (data.state === "finished" || (!matches.length && !saved)) return null;
  return <details className="guided-options knockout-schedule">
    <summary>{matchId ? "Programar este partido" : "Programar horarios de la ronda"}</summary>
    <div className="admin-surface">
      <h4 ref={editHeading} tabIndex={-1}>Horarios en Costa Rica (UTC−6)</h4>
      {bounds?.starts && <p>Inicios permitidos desde {localDate(bounds.starts).replace("T", " ")}
        {bounds.ends ? " hasta " + localDate(bounds.ends).replace("T", " ") : ", sin fecha final"}{" "}
        <Link href={"/admin/eventos/" + eventId} target="_blank" rel="noopener">Revisar fechas del evento (otra pestaña)</Link>
      </p>}
      <p><strong>Horario provisional.</strong> Fecha y hora previstas, todavía pueden cambiar.</p>
      <p><strong>Horario confirmado.</strong> Fecha y hora oficialmente programadas.</p>
      {message && <p role={saved ? "status" : "alert"}>{message}</p>}
      {outOfDate && !saved && <p role="alert">El cuadro cambió mientras editabas. <button type="button" className="trophy-button" onClick={reset}>Cargar fechas actuales</button></p>}
      {saved ? <p>Consulta las fechas actualizadas en esta ronda.{" "}
        <button type="button" className="trophy-button" disabled={!outOfDate} onClick={reset}>Editar de nuevo</button></p> : review
        ? <div className="schedule-review">
          <h4 ref={reviewHeading} tabIndex={-1}>Revisión antes de guardar</h4>
          <ol>{review.map((d) => {
            const date = d.date;
            const previous = matches.find((m) => m.id === d.id)?.scheduled_at;
            return <li key={d.id}><strong>{label(d.id)}</strong>
              <span>Antes · {previous ? knockoutDate(previous) : "Sin horario"}</span>
              <span>Ahora · {date ? knockoutDate(date) + (d.tentative ? " · Provisional" : " · Confirmado") : "Sin horario"}</span>
            </li>;
          })}</ol>
          <div className="guided-actions">
            <button className="trophy-button" type="button" disabled={busy} onClick={() => {
              setReview(undefined);
              setMessage("");
              requestAnimationFrame(() => editHeading.current?.focus());
            }}>Volver a editar</button>
            <button className="action-link" type="button" disabled={busy || outOfDate}
              onClick={() => void save()}>{busy ? "Guardando…" : "Confirmar horarios"}</button>
          </div>
        </div>
        : <form className="event-form" onSubmit={prepare}>
          {!matchId && drafts.length > 1 && <fieldset className="schedule-sequence">
            <legend>Proponer un horario por intervalos</legend>
            <label>Comienzo <input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label>Intervalo en minutos <input type="number" min={duration} max={1440} value={gap}
              onChange={(e) => setGap(e.target.valueAsNumber || 0)} /></label>
            <button type="button" className="trophy-button" onClick={propose}>Preparar horarios</button>
          </fieldset>}
          {drafts.map((draft) => {
            const m = matches.find((entry) => entry.id === draft.id);
            if (!m) return null;
            const known = Boolean(m.home && m.away);
            return <fieldset className="schedule-sequence" key={draft.id}>
              <legend>{label(draft.id)}</legend>
              <label>Fecha y hora <input type="datetime-local" value={draft.date}
                onChange={(e) => setDrafts(drafts.map((d) => d.id === draft.id ? { ...d, date: e.target.value } : d))} /></label>
              <label>Estado del horario <select value={draft.tentative || !known ? "provisional" : "confirmed"}
                onChange={(e) => setDrafts(drafts.map((d) => d.id === draft.id ? { ...d, tentative: e.target.value === "provisional" } : d))}>
                <option value="provisional">Provisional</option>
                <option value="confirmed" disabled={!known}>Confirmado</option>
              </select></label>
              {!known && <p>Se puede confirmar cuando estén definidos los dos equipos.</p>}
            </fieldset>;
          })}
          <label>Motivo del cambio <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={1000} /></label>
          <button className="action-link" type="submit" disabled={outOfDate}>Revisar horarios</button>
        </form>}
    </div>
  </details>;
}
