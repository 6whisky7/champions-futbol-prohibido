"use client";

import Link from "next/link";
import { MatchClock, MatchDisplay, MatchState } from "./match-display";
import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { changeMatchClock } from "@/app/admin/match-control-actions";

import { readClock, type ClockOperation, type MatchControl, type ScoreSide } from "@/lib/live";
import { unresolved } from "@/lib/public-matches";
import { useMatchFeed, useServerTime } from "./use-match-feed";
import type { MatchDetailFeed } from "@/lib/match-lineups";
import { feedIntervals } from "@/lib/feed-intervals";
import type { RosterSettings } from "@/lib/applications";
import { MatchRosterVerification } from "./match-roster-verification";
import { TeamIdentity } from "./team-identity";
import { MatchLineupCards } from "./match-lineups";
import { MiniStandings } from "./mini-standings";
import { TeamRosterEditor, type RosterDraftState } from "./team-roster-editor";
import { MatchNeighbors, RoundSchedule, type MatchLinkGuard } from "./match-round";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "./ui/alert-dialog";
import { listenTeamUpdates } from "./team-update";



const interval = () => feedIntervals.adminMatch;

type RequestState = { op: ClockOperation; key: string; version: number; side?: ScoreSide };
export function MatchControlPanel({ initial, eventId: event, matchId, duration, roster }: {
  initial: MatchDetailFeed; eventId: string; matchId: string; duration: number; roster: RosterSettings;
}) {
  const { sample, offline, unavailable, refresh } = useMatchFeed("/api/live/" + event + "?partido=" + matchId, initial, interval);
  useEffect(() => listenTeamUpdates(event, () => window.dispatchEvent(new Event("cfp-team-refresh"))), [event]);
  const router = useRouter();
  const [draft, setDraft] = useState<RosterDraftState>({ dirty: false, saving: false });
  const [departure, setDeparture] = useState<{ action: () => void; navigation: boolean }>();
  const [showLineup, setShowLineup] = useState(false);
  useEffect(() => {
    if (!draft.dirty && !draft.saving) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [draft.dirty, draft.saving]);
  const [editingTeam, setEditingTeam] = useState<string>();
  const [reviewingTeam, setReviewingTeam] = useState<{ id: string; saved: boolean }>();
  const lineupButton = useRef<HTMLButtonElement>(null);
  const lineupHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (showLineup) lineupHeading.current?.focus();
  }, [showLineup]);
  const [accepted, setAccepted] = useState<{ now: string; control: MatchControl }>();
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState<RequestState>();
  const [confirm, setConfirm] = useState<"start" | "finish">();
  const executing = useRef(false);
  const match = sample.data.live?.matches.find((m) => m.id === matchId);
  const optimistic = accepted && Date.parse(accepted.now) > Date.parse(sample.data.now) ? accepted : undefined;
  const control = optimistic?.control ?? match?.control;
  const now = optimistic?.now ?? sample.data.now;
  const received = optimistic ? null : sample.received;
  const stamp = useServerTime(now, received, Boolean(control && !control.finished_at && !control.paused) && !offline);
  const clock = control ? readClock(control, stamp) : null;
  if (!match || unavailable) return <p role="status">El encuentro ya no está disponible.</p>;
  const back = match.phase === "knockout" ? "eliminatorias" : "calendario";
  const destination = "/admin/" + back + "?evento=" + event + "&partido=" + matchId;
  const mayStart = match.active && unresolved(match.kind) && Boolean(match.home && match.away);
  const canScore = clock && ["playing", "golden_goal", "last_chance", "awaiting_finish", "paused", "goal_pause"].includes(clock.state);
  const inGoalPause = clock?.state === "goal_pause";
  const lock = pending || offline || Boolean(retry);
  const lineups = sample.data.lineups;
  const editors = lineups?.editors ?? [];
  const editing = editors.find(({ id }) => id === editingTeam);
  const startBlocked = Boolean(lineups?.review_pending) || editors.length < 2;
  function exitDraft(action: () => void, navigation = false) {
    if (draft.saving) {
      setStatus("Espera a que termine el guardado de la alineación.");
    } else if (draft.dirty) {
      setDeparture({ action, navigation });
    } else action();
  }
  const guard: MatchLinkGuard = (href, event) => {
    if (!draft.dirty && !draft.saving) return;
    event.preventDefault();
    exitDraft(() => router.push(href), true);
  };

  function closeLineup() {
    setShowLineup(false);
    setEditingTeam(undefined);
    setReviewingTeam(undefined);
    lineupButton.current?.focus();
  }

  async function submit(op: ClockOperation, side?: ScoreSide, previous?: RequestState) {
    if (executing.current) return;
    executing.current = true;
    const request = previous ?? { op, side, key: crypto.randomUUID(), version: control?.revision ?? 0 };
    setPending(true);
    setConfirm(undefined);
    setStatus("");
    try {
      const result = await changeMatchClock(event, matchId, request.op, request.version, request.key, request.side);
      if ("error" in result) {
        setStatus(result.error);
        setRetry(result.error.startsWith("No se pudo confirmar") ? request : undefined);
      } else {
        setAccepted(result);
        setStatus("Cambio guardado.");
        setRetry(undefined);
        if (result.control.finished_at) refresh();
      }
    } catch {
      setStatus("Se perdió la respuesta. Puedes recuperar el resultado de la misma acción.");
      setRetry(request);
    } finally {
      executing.current = false;
      setPending(false);
    }
  }
  const canFinish = clock && !inGoalPause && control && clock.remaining === 0 && control.hg !== control.ag && !control.finished_at;
  return <div className="match-arena"><section className="clock-board" aria-labelledby="clock-match-title">
    <header className="clock-header">
      <Link href={destination} onNavigate={(event) => guard(destination, event)}>Volver a {back === "calendario" ? "calendario" : "eliminatorias"}</Link>
      <h2 id="clock-match-title">Marcador y cronómetro</h2>
      <p>{sample.data.live?.event.name} · {match.phase_label}</p>
      <details><summary>Identificación del encuentro</summary><code>{matchId}</code></details>
    </header>
    <MatchDisplay match={match} control={control} tools={(side, name) => {
      const goals = side === "home" ? control?.hg : control?.ag;
      return <div className="clock-team-tools">
        <button type="button" className="trophy-button" aria-label={"Restar gol a " + name} disabled={lock || !canScore || !goals} onClick={() => void submit("subtract", side)}><Minus aria-hidden="true" /></button>
        <button type="button" className="action-link" aria-label={"Añadir gol a " + name} disabled={lock || !canScore || control?.paused || inGoalPause} onClick={() => void submit("add", side)}><Plus aria-hidden="true" /></button>
      </div>;
    }} />
    {control ? <MatchClock control={control} now={now} received={received} stale={offline} serverTime={stamp} /> : <div className="match-clock">
      <MatchState state={mayStart ? "Por jugar" : match.kind === "sport" ? "Finalizado" : "Resolución administrativa"} />
      <p>Duración reglamentaria · {duration} min</p>
    </div>}
    {offline && <p className="save-status" data-state="error" role="status">Sin conexión con el marcador. Se conserva la última lectura.</p>}
    {(pending || status) && <p className="save-status" role="status"
      data-state={pending ? "saving" : status === "Cambio guardado." ? "saved" : undefined}>
      {pending ? "Guardando…" : status}
    </p>}
    {retry && <button className="trophy-button" type="button" disabled={pending || offline} onClick={() => void submit(retry.op, retry.side, retry)}>Recuperar acción</button>}
    <div className="clock-actions">
      {!control && mayStart && <>
        <button ref={lineupButton} className="trophy-button" type="button" disabled={lock || !editors.length}
          aria-expanded={showLineup} aria-controls={showLineup ? "prepare-match-lineup" : undefined}
          onClick={() => {
            setConfirm(undefined);
            if (showLineup) exitDraft(closeLineup); else setShowLineup(true);
          }}>Editar titulares</button>
        <button className="action-link" type="button" disabled={lock || startBlocked}
          onClick={() => exitDraft(() => { setShowLineup(false); setEditingTeam(undefined); setReviewingTeam(undefined); setConfirm("start"); })}>Iniciar partido</button>
      </>}
      {(control?.paused || inGoalPause) && <button className="trophy-button" type="button" disabled={lock} onClick={() => void submit("resume")}>Reanudar</button>}
      {clock && ["playing", "golden_goal", "last_chance", "goal_pause"].includes(clock.state) && <button className="trophy-button" type="button" disabled={lock} onClick={() => void submit("pause")}>Pausar</button>}
      {canFinish && <button className="trophy-button" type="button" data-danger="true" disabled={lock} onClick={() => setConfirm("finish")}>Finalizar partido</button>}
      {confirm && <div className="clock-confirm">
        <p>{confirm === "start" ? "Confirma que ambos equipos y la sala estén listos." : "Confirma el marcador para registrarlo como resultado oficial."}</p>
        <button className="trophy-button" type="button" onClick={() => setConfirm(undefined)}>Cancelar</button>
        <button className="action-link" type="button" disabled={lock || (confirm === "finish" && !canFinish) || (confirm === "start" && startBlocked)} onClick={() => void submit(confirm)}>{confirm === "start" ? "Confirmar inicio" : "Confirmar resultado"}</button>
      </div>}
    </div>
    <MatchNeighbors round={sample.data.round} matchId={matchId} eventId={event} admin guard={guard} />
    {!control && mayStart && startBlocked && <div className="match-review-warning" role="status">
      <strong>{lineups?.review_pending ? "Hay cuentas por revisar antes del inicio." : "Falta una plantilla habilitada."}</strong>
      {editors.filter((team) => team.roster_review_pending).map((team) => <button key={team.id} type="button" className="trophy-button"
        onClick={() => exitDraft(() => {
          setShowLineup(true);
          setEditingTeam(undefined);
          setReviewingTeam({ id: team.id, saved: false });
        })}>Revisar {team.payload.name}</button>)}
    </div>}
    {showLineup && !control && mayStart && <section id="prepare-match-lineup" className="match-prepare" aria-labelledby="prepare-match-title">
      <h3 id="prepare-match-title" ref={lineupHeading} tabIndex={-1}>Preparar alineación</h3>
      <p className="admin-note">Titulares, suplentes y capitán. Elige un equipo.</p>
      <div className="match-editor-teams">
        {editors.toSorted((a, b) => Number(b.id === match.home) - Number(a.id === match.home)).map((team) =>
          <section key={team.id} className="match-editor-team" aria-label={team.id === match.home ? "Equipo local" : "Equipo visitante"}>
            <h4>{team.id === match.home ? "Equipo local" : "Equipo visitante"}</h4>
            <TeamIdentity name={team.payload.name} crest={team.payload.crest} />
            <ul>{team.payload.members.map((member, i) => <li key={i}>
              <strong translate="no">{member.roblox}</strong> <span>{i < roster.starters ? "Titular" : "Suplente"}{String(i) === team.payload.captain ? " · Capitán" : ""}</span>
            </li>)}</ul>
            <button aria-label={(team.id === match.home ? "Local" : "Visitante") + " · " + team.payload.name + " · Editar plantilla"}
              type="button" className="trophy-button" aria-pressed={editingTeam === team.id}
              onClick={() => { if (editingTeam !== team.id) exitDraft(() => {
                setReviewingTeam(undefined);
                setEditingTeam(team.id);
              }); }}>Editar plantilla</button>
            <button type="button" className="trophy-button"
              aria-pressed={reviewingTeam?.id === team.id} onClick={() => {
                if (reviewingTeam?.id !== team.id) exitDraft(() => {
                  setEditingTeam(undefined);
                  setReviewingTeam({ id: team.id, saved: false });
                });
              }}>Verificaciones<span className="sr-only"> de {team.payload.name}</span></button>
          </section>)}
      </div>
      <button type="button" className="plain-link" onClick={() => exitDraft(closeLineup)}>Cerrar editor</button>
      {editing && <TeamRosterEditor key={editing.id} eventId={event} team={editing} roster={roster} matchId={matchId} onDraftState={setDraft} onSaved={(reviewPending, verified) => {
        setEditingTeam(undefined);
        setReviewingTeam(reviewPending && !verified ? { id: editing.id, saved: true } : undefined);
        setStatus(reviewPending ? "Plantilla guardada con verificaciones pendientes." : "Plantilla guardada. Verificaciones al día.");
      }} />}
      {reviewingTeam && editors.some((item) => item.id === reviewingTeam.id) && <MatchRosterVerification key={reviewingTeam.id}
        event={event} match={matchId} team={reviewingTeam.id} roster={roster} saved={reviewingTeam.saved}
        revision={editors.find((item) => item.id === reviewingTeam.id)!.review_version} onDraftState={setDraft} />}
    </section>}
    <MatchLineupCards lineups={lineups} home={match.home_name} away={match.away_name} />
    {control && <p><Link href={"/admin/live?evento=" + event + "#live-history"}>Consultar historial privado de LIVE</Link></p>}
  </section><div className="match-arena-sidebar">
    <MiniStandings rows={sample.data.standings} eventId={event} home={match.home} away={match.away} />
    <RoundSchedule round={sample.data.round} matchId={matchId} eventId={event} admin guard={guard} />
  </div>
  <AlertDialog open={Boolean(departure)} onOpenChange={(open) => { if (!open) setDeparture(undefined); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>Cambios de alineación sin guardar</AlertDialogTitle>
        <AlertDialogDescription>{departure?.navigation
          ? "Puedes seguir editando o descartar el borrador y cambiar de partido."
          : "Puedes seguir editando o descartar el borrador para continuar."}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Continuar editando</AlertDialogCancel>
        <AlertDialogAction variant="destructive" onClick={() => {
          setDeparture(undefined);
          setDraft({ dirty: false, saving: false });
          departure?.action();
        }}>{departure?.navigation ? "Descartar cambios y cambiar de partido" : "Descartar cambios"}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
  </div>;
}
