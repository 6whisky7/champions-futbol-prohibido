"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { matchLabels, type League } from "@/lib/league/types";
import { knockoutDate, knockoutLabels, knockoutRoundName, knockoutScheduleLabel, type Knockout } from "@/lib/knockout";
import { adminMatchControlHref, matchHref } from "@/lib/match-navigation";
import { matchStartBlock, publicMatches, unresolved, type PublicMatch } from "@/lib/public-matches";
import { scheduleSettings } from "@/lib/round-planning";
import { KnockoutSchedule } from "./knockout-schedule";
import { TeamIdentity } from "./team-identity";
import { VisitorTime } from "./visitor-time";

const calendarViews = [["fase", "Por fase"], ["fecha", "Por fecha"], ["proximos", "Próximos"], ["finalizados", "Finalizados"]] as const;
const costaRica = "America/Costa_Rica";
const subscribe = () => () => {};
const visitorZone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;
const serverZone = () => costaRica;
const byDate = (a: PublicMatch, b: PublicMatch) =>
  (a.scheduled_at ? Date.parse(a.scheduled_at) : Infinity) - (b.scheduled_at ? Date.parse(b.scheduled_at) : Infinity) || a.order - b.order;

export function UnifiedCalendar({ eventId, league, knockout, admin = false, controlAvailable = false, children }: {
  eventId: string; league: League | null; knockout: Knockout | null; admin?: boolean; controlAvailable?: boolean; children: ReactNode;
}) {
  const params = useSearchParams();
  const localZone = useSyncExternalStore(subscribe, visitorZone, serverZone);
  const dayFormat = new Intl.DateTimeFormat("sv-SE", { timeZone: admin ? costaRica : localZone, dateStyle: "short" });
  const view = calendarViews.find(([id]) => id === params.get("vista"))?.[0] ?? "fase";
  const stages = knockout && (admin || knockout.state !== "preview") ? knockout : null;
  const useKnockout = params.get("fase") === "eliminatoria" ? stages : null;
  const rounds = Array.from(new Set(stages?.matches.map((m) => m.round))).sort((a, b) => a - b);
  const final = rounds.at(-1) ?? 0;
  const parsedRound = params.get("ronda");
  const selectedMatch = admin ? params.get("partido") : null;
  const pendingRound = stages?.matches.find((m) => unresolved(m.kind))?.round;
  const round = parsedRound !== null && rounds.includes(Number(parsedRound)) ? Number(parsedRound) : pendingRound ?? rounds[0];
  const schedule = league && scheduleSettings(league);
  const knownMatches = view !== "fase" || useKnockout
    ? publicMatches(view === "fase" ? null : league, stages?.state === "preview" ? { ...stages, state: "active" } : stages)
    : [];
  const dates = view === "fecha" && !params.has("dia") ? knownMatches.flatMap((m) =>
    m.scheduled_at ? [dayFormat.format(new Date(m.scheduled_at))] : []).sort() : [];
  const day = params.get("dia") ?? dates[0] ?? "";
  const koMatches = new Map(stages?.matches.map((m) => [m.id, m]));
  const leagueMatches = new Map(league?.matches.map((m) => [m.id, m]));
  const list = view === "fase" ? knownMatches.filter((m) => koMatches.get(m.id)?.round === round)
    : view === "fecha" ? knownMatches.filter((m) => m.scheduled_at && dayFormat.format(new Date(m.scheduled_at)) === day).sort(byDate)
    : view === "proximos" ? knownMatches.filter((m) => unresolved(m.kind)).sort(byDate)
    : knownMatches.filter((m) => !unresolved(m.kind)).sort((a, b) =>
      Date.parse(b.scheduled_at ?? "1970-01-01") - Date.parse(a.scheduled_at ?? "1970-01-01") || b.order - a.order);
  useEffect(() => {
    const target = "partido-" + selectedMatch;
    if (selectedMatch && window.location.hash === "#" + target) {
      document.getElementById(target)?.focus({ preventScroll: true });
    }
  }, [selectedMatch]);
  function navigate(values: Record<string, string>) {
    const url = new URL(window.location.href);
    Object.entries(values).forEach(([key, value]) => value ? url.searchParams.set(key, value) : url.searchParams.delete(key));
    if (values.partido === "") url.hash = "";
    window.history.replaceState(null, "", url);
  }
  const bracketLink = (r: number) => "/admin/eliminatorias?evento=" + eventId + "&ronda=" + r;
  const nextRound = stages?.matches.filter((m) => m.round > round && unresolved(m.kind))
    .reduce<number | undefined>((next, m) => next === undefined ? m.round : Math.min(next, m.round), undefined);
  const allRoundDone = Boolean(list.length && list.every((m) => !unresolved(m.kind)));
  const preview = admin && stages?.state === "preview" &&
    (Boolean(useKnockout) && view === "fase" || view !== "fase" && list.some((m) => koMatches.has(m.id)));
  return <section className="unified-calendar" aria-label="Calendario de la competición">
    {admin && params.get("cierre") === "jornada" && <p className="save-status" role="status" data-state="saved">Jornada cerrada y registrada.</p>}
    <div className="calendar-navigation">
      <h2>Calendario de la competición</h2>
      <div className="guided-actions" role="group" aria-label="Vista del calendario">
        {calendarViews.map(([id, label]) => <button key={id} className="trophy-button" type="button" aria-pressed={id === view}
          onClick={() => navigate({ vista: id === "fase" ? "" : id, cierre: "" })}>{label}</button>)}
      </div>
      {view === "fase" && rounds.length > 0 && <div className="calendar-phase-fields">
        <label>Fase <select value={useKnockout ? "eliminatoria" : "liguilla"}
          onChange={(e) => navigate({ fase: e.target.value === "eliminatoria" ? "eliminatoria" : "", partido: "" })}>
          <option value="liguilla">Liguilla</option>
          <option value="eliminatoria">Eliminatorias</option>
        </select></label>
        {useKnockout && <label>Ronda <select value={round}
          onChange={(e) => navigate({ ronda: e.target.value, partido: "" })}>
          {rounds.map((r) => <option key={r} value={r}>{knockoutRoundName(r, final)}</option>)}
        </select></label>}
      </div>}
      {view === "fecha" && <div className="calendar-phase-fields">
        <label>Día <input type="date" value={day} onChange={(e) => navigate({ dia: e.target.value })} /></label>
        <span>{admin || localZone === costaRica ? "Hora de Costa Rica (UTC−6)" : "Hora local de tu dispositivo"}</span>
      </div>}
    </div>
    {preview && <section className="calendar-ko-tools">
      <h3>Cuadro en revisión privada</h3>
      <p>Confirma los emparejamientos para habilitar el inicio de los partidos.</p>
      <div className="guided-actions">
        <Link className="action-link" prefetch={false} href={bracketLink(round) + "#ko-confirm"}>Revisar y confirmar cuadro</Link>
      </div>
    </section>}
    {view === "fase" && !useKnockout ? children : <>
      {view === "fase" && useKnockout && <section className="calendar-ko-tools">
        <h3>{knockoutRoundName(round, final)}</h3>
        <p>{list.filter((m) => !unresolved(m.kind)).length} de {list.length} partidos resueltos</p>
        {admin && useKnockout.state !== "preview" && <div className="guided-actions">
          <Link className="trophy-button" prefetch={false} href={bracketLink(round)}>Abrir cuadro de la ronda</Link>
          {allRoundDone && nextRound !== undefined &&
            <button className="action-link" type="button" onClick={() => navigate({ ronda: String(nextRound), partido: "" })}>
              Continuar a {knockoutRoundName(nextRound, final).toLowerCase()}
            </button>}
          {allRoundDone && round === final && useKnockout.matches.some((m) => m.round === final && m.winner) &&
            <Link className="action-link" href={bracketLink(final) + "#ko-final"}>Revisar campeón</Link>}
        </div>}
        {admin && <KnockoutSchedule bounds={schedule ?? undefined} key={eventId + ":" + round} eventId={eventId} data={useKnockout} round={round}
          duration={schedule ? schedule.duration + schedule.setup : undefined} interval={schedule?.interval} />}
      </section>}
      {list.length === 0 && <p className="public-event-empty">No hay partidos en esta vista.</p>}
      <ol className="unified-calendar-matches">
        {list.map((m) => {
          const ko = koMatches.get(m.id);
          const leagueMatch = leagueMatches.get(m.id);
          const completed = !unresolved(m.kind);
          const phase = ko ? knockoutRoundName(ko.round, final) + " · Partido " + ko.number : m.phase;
          const status = ko ? knockoutLabels[m.kind] : matchLabels[m.kind];
          const homeSource = ko?.home_source ? koMatches.get(ko.home_source) : null;
          const awaySource = ko?.away_source ? koMatches.get(ko.away_source) : null;
          const homeName = !m.home && homeSource ? "Ganador del partido " + homeSource.number : m.homeName;
          const awayName = !m.away && awaySource ? "Ganador del partido " + awaySource.number : m.awayName;
          const context = { ronda: ko ? String(ko.round) : undefined, jornada: leagueMatch ? String(leagueMatch.round) : undefined,
            vista: view === "fase" ? undefined : view, dia: view === "fecha" ? day : undefined };
          const block = admin && ko && !completed && stages?.state !== "preview"
            ? controlAvailable ? matchStartBlock({ ...ko, active: stages?.state === "active" })
              : "El control requiere un evento publicado y visible por enlace." : null;
          const bracketHref = ko && bracketLink(ko.round) + "&partido=" + m.id + "#ko-detail";
          const href = !admin ? matchHref(eventId, m.id, "calendario", context)
            : !ko ? "/admin/calendario?evento=" + eventId + "&jornada=" + leagueMatch?.round + "&partido=" + m.id
            : stages?.state === "preview" ? null
            : completed || block ? bracketHref : adminMatchControlHref(eventId, m.id);
          const action = !admin ? "Ver partido" : !ko ? "Gestionar partido"
            : completed ? "Ver resultado" : block ? "Revisar cruce" : "Abrir control del partido";
          const selected = Boolean(ko && selectedMatch === m.id);
          return <li className="match-row calendar-match" key={m.id}
            id={admin && ko ? "partido-" + m.id : undefined} data-selected={selected || undefined} tabIndex={selected ? -1 : undefined}>
            <div className="calendar-match-meta">
              <strong>{phase}</strong>
              {selected && <span className="calendar-status">Seleccionado</span>}
              <span className="calendar-status">{status ?? (completed ? "Finalizado" : "Pendiente")}</span>
              {(m.reprogrammed || ko?.schedule_reprogrammed) && <span className="calendar-status">Reprogramado</span>}
              {ko && !completed && <span className="calendar-status">{knockoutScheduleLabel(ko)}</span>}
              {m.scheduled_at && (admin ? <time dateTime={m.scheduled_at}>{knockoutDate(m.scheduled_at)}</time> : <VisitorTime date={m.scheduled_at} />)}
            </div>
            <div className="match-teams">
              <TeamIdentity name={homeName} crest={m.homeCrest} />
              <strong className="match-center">{completed && m.kind !== "null" && m.hg !== null && m.ag !== null ? m.hg + " – " + m.ag : "—"}</strong>
              <TeamIdentity name={awayName} crest={m.awayCrest} />
            </div>
            {block && <p className="calendar-match-block">{block}</p>}
            {href && <Link prefetch={false} href={href} className={admin && ko ? completed || block ? "trophy-button" : "action-link" : undefined}
              aria-label={(admin && ko ? action + " · " : admin ? "Gestionar " : "Ver ") + homeName + " contra " + awayName}>{action}</Link>}
          </li>;
        })}
      </ol>
    </>}
  </section>;
}
