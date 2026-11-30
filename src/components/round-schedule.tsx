"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { localDate } from "@/lib/events";
import { costaRicaInstant } from "@/lib/event-setup";
import { knockoutDate as eventDate } from "@/lib/knockout";
import type { League } from "@/lib/league/types";
import { unresolved } from "@/lib/public-matches";
import { proposeRound, scheduleIssues, scheduleSettings, type ScheduleRow } from "@/lib/round-planning";
import { saveRoundSchedule } from "@/app/admin/round-schedule-action";
import { Button } from "./ui/button";

type DraftRow = { date: string; room: number };
type Review = { key: string; rows: ScheduleRow[]; changed: number };
type Result = Awaited<ReturnType<typeof saveRoundSchedule>>;

export function RoundSchedule({ data, eventId, round, locked, startOperation, finishOperation }: {
  data: League;
  eventId: string;
  round: number;
  locked: boolean;
  startOperation: () => boolean;
  finishOperation: () => void;
}) {
  const config = scheduleSettings(data);
  const matches = data.matches.filter((m) => m.round === round && unresolved(m.kind));
  const initialDates = () => Object.fromEntries(matches.map((m) =>
    [m.id, { date: localDate(m.scheduled_at), room: m.room ?? 1 }]));
  const [open, setOpen] = useState(false);
  const [dates, setDates] = useState<Record<string, DraftRow>>(initialDates);
  const [start, setStart] = useState(() => localDate(matches.flatMap((m) => m.scheduled_at ? [m.scheduled_at] : [])
    .toSorted((a, b) => Date.parse(a) - Date.parse(b))[0] ?? (round === 1 ? data.schedule_defaults?.first_match_at : null)));
  const [gap, setGap] = useState(config.interval);
  const [reason, setReason] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [revision, setRevision] = useState(data.revision);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [issues, setIssues] = useState<Map<string, string>>(new Map());
  const router = useRouter();
  const name = (id: string) => data.teams.find((t) => t.id === id)?.name ?? "Equipo";
  const details = (id: string) => data.matches.find((m) => m.id === id);
  const stale = revision !== data.revision;
  const slot = config.duration + config.setup;
  const roomOptions = Array.from({ length: config.rooms }, (_, i) => i + 1);

  function reload() {
    setDates(initialDates());
    setRevision(data.revision);
    setIssues(new Map());
    setReview(null);
  }

  function prepare() {
    const initial = costaRicaInstant(start);
    if (!initial) return;
    const rows = proposeRound(matches, initial, gap, config.parallel, slot);
    setDates(Object.fromEntries(rows.map((row) => [row.id, { date: localDate(row.date), room: row.room ?? 1 }])));
    setIssues(scheduleIssues(data, rows));
    setResult(null);
  }

  function reviewDates() {
    const checks = new Map<string, string>();
    const rows = matches.flatMap((m) => {
      const date = costaRicaInstant(dates[m.id]?.date ?? "");
      const room = dates[m.id]?.room;
      if (!date || !room) {
        checks.set(m.id, "Indica una hora y una sala válidas.");
        return [];
      }
      return [{ id: m.id, date, room }];
    });
    const conflicts = checks.size ? checks : scheduleIssues(data, rows);
    setIssues(conflicts);
    setResult(null);
    if (conflicts.size) return;
    const changed = rows.filter((row) => {
      const match = details(row.id);
      return !match?.scheduled_at || Date.parse(match.scheduled_at) !== Date.parse(row.date) || match.room !== row.room;
    }).length;
    setReview({ key: crypto.randomUUID(), rows, changed });
    requestAnimationFrame(() => document.getElementById("schedule-review-heading")?.focus());
  }

  async function confirm() {
    if (!review || !startOperation()) return;
    setBusy(true);
    try {
      const saved = await saveRoundSchedule(eventId, round, review.rows, revision, reason, review.key);
      setResult(saved);
      if (!saved.error) setReview(null);
      if (!saved.uncertain) router.refresh();
      if (saved.saved.length) window.dispatchEvent(new Event("cfp-admin-refresh"));
    } catch {
      setResult({ saved: [], unchanged: [], replayed: false, uncertain: true,
        error: "Se cortó la conexión. Reintenta la misma revisión para recuperar el resultado." });
    } finally {
      setBusy(false);
      finishOperation();
    }
  }

  if (!matches.length) return <p className="admin-note">Jornada resuelta. Conserva los horarios y resultados guardados.</p>;
  return <section className="round-schedule" id="round-schedule">
    <Button variant="outline" disabled={locked || busy || result?.uncertain} onClick={() => {
      if (!open) reload();
      setOpen(!open);
    }} aria-expanded={open} aria-controls="round-schedule-form">
      Asignar fechas a la jornada
    </Button>
    {open && <div id="round-schedule-form">
      <h3>Horarios de jornada {round}</h3>
      <p>{matches.length} partidos por programar · {config.rooms} {config.rooms === 1 ? "sala" : "salas"} · hasta {config.parallel} simultáneos.</p>
      <p className="admin-note">{config.duration} min de juego y {config.setup} min de preparación por reserva. El fin real puede variar.</p>
      {result && <div className="schedule-result" role={result.error ? "alert" : "status"}>
        <strong>{result.uncertain ? "Confirmación pendiente" : result.error ? "No se guardó la jornada" : "Fechas guardadas"}</strong>
        <p>{result.error ?? (result.saved.length + " horarios guardados y " + result.unchanged.length + " sin cambios.")}</p>
      </div>}
      {stale && !result?.uncertain && <div role="status">
        <p>La competición cambió. Carga los horarios vigentes antes de preparar otra revisión.</p>
        <Button type="button" variant="outline" onClick={reload}>Cargar horarios vigentes</Button>
      </div>}
      {!review ? <form className="event-form" onSubmit={(e) => { e.preventDefault(); reviewDates(); }}>
        <fieldset className="schedule-sequence" disabled={locked || stale}>
          <legend>Preparar una propuesta</legend>
          <label htmlFor="round-start">Primer partido · hora de Costa Rica</label>
          <input id="round-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
          <label htmlFor="round-gap">Separación entre inicios distintos · minutos</label>
          <input id="round-gap" type="number" min={config.interval} max={1440} value={gap} onChange={(e) => setGap(Number(e.target.value))} />
          <Button variant="outline" type="button" disabled={!start || !Number.isInteger(gap) || gap < config.interval || gap > 1440}
            onClick={prepare}>Preparar horarios sin guardar</Button>
        </fieldset>
        {issues.size > 0 && <p role="alert">Hay {issues.size} {issues.size === 1 ? "partido por corregir" : "partidos por corregir"}. Revisa las indicaciones debajo de cada encuentro.</p>}
        {matches.map((m) => <div className="schedule-match" key={m.id}>
          <label htmlFor={"date-" + m.id}>{name(m.home)} contra {name(m.away)}</label>
          <input required id={"date-" + m.id} type="datetime-local" value={dates[m.id]?.date ?? ""}
            aria-invalid={issues.has(m.id) || undefined} aria-describedby={issues.has(m.id) ? "issue-" + m.id : undefined}
            onChange={(e) => setDates({ ...dates, [m.id]: { room: dates[m.id]?.room ?? 1, date: e.target.value } })} />
          {config.rooms > 1 && <label>Sala
            <select value={dates[m.id]?.room ?? 1} onChange={(e) => setDates({
              ...dates, [m.id]: { date: dates[m.id]?.date ?? "", room: Number(e.target.value) },
            })}>{roomOptions.map((room) => <option key={room} value={room}>Sala {room}</option>)}</select>
          </label>}
          {issues.has(m.id) && <p role="status" id={"issue-" + m.id}>{issues.get(m.id)}</p>}
        </div>)}
        <label htmlFor="round-reason">Motivo de las fechas</label>
        <input id="round-reason" required minLength={3} maxLength={900} value={reason} onChange={(e) => setReason(e.target.value)} />
        <Button type="submit" disabled={locked || stale || reason.trim().length < 3}>Revisar fechas</Button>
      </form> : <section className="schedule-review" aria-labelledby="schedule-review-heading">
        <h4 id="schedule-review-heading" tabIndex={-1}>Revisión antes de guardar</h4>
        <p>Se modificarán {review.changed} de {review.rows.length} horarios. Motivo: {reason.trim()}.</p>
        <ol>{review.rows.map((r) => {
          const m = details(r.id);
          if (!m) return null;
          const changed = !m.scheduled_at || Date.parse(m.scheduled_at) !== Date.parse(r.date) || m.room !== r.room;
          return <li key={r.id}>
            <strong>{name(m.home)} contra {name(m.away)}</strong>
            {changed && <span>Horario anterior · {m.scheduled_at ? eventDate(m.scheduled_at) : "Sin horario"}{m.room ? " · Sala " + m.room : ""}</span>}
            <time dateTime={r.date}>{changed ? "Propuesta" : "Sin cambios"} · {eventDate(r.date)} · Sala {r.room}</time>
          </li>;
        })}</ol>
        <p>La jornada completa se guarda en una operación. Si cambia la competición, prepara otra revisión.</p>
        <div className="admin-tabs">
          <Button variant="outline" disabled={busy || result?.uncertain} onClick={() => setReview(null)}>Volver a editar fechas</Button>
          <Button disabled={locked || busy || (stale && !result?.uncertain)} onClick={() => void confirm()}>
            {busy ? "Guardando…" : result?.uncertain ? "Reintentar guardado" : "Guardar fechas revisadas"}
          </Button>
        </div>
      </section>}
    </div>}
  </section>;
}
