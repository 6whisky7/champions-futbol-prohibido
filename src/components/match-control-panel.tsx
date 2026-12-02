"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { changeMatchClock } from "@/app/admin/match-control-actions";
import { getCrest } from "@/lib/crests";
import { clockDigits, clockStates, readClock, type ClockOperation, type LiveMatch, type MatchControl, type ScoreSide } from "@/lib/live";
import { unresolved } from "@/lib/public-matches";
import { useMatchFeed, useServerTime } from "./use-match-feed";
import { matchupActive, type MatchDetailFeed } from "@/lib/match-lineups";
import type { RosterSettings } from "@/lib/applications";
import { MatchLineupCards } from "./match-lineups";
import { MiniStandings } from "./mini-standings";
import { TeamRosterEditor, type RosterDraftState } from "./team-roster-editor";
import { MatchNeighbors, RoundSchedule, type MatchLinkGuard } from "./match-round";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "./ui/alert-dialog";
import { listenTeamUpdates } from "./team-update";

export { clockStates } from "@/lib/live";

export function MatchState({ state }: { state: string }) {
  return <span className="clock-state" data-state={state === "En juego" || state.startsWith("Tiempo adicional") || state === "En vivo" ? "live" : undefined}>{state}</span>;
}

export function MatchClock({ control, now, received, stale = false }: {
  control: MatchControl; now: string; received: number | null; stale?: boolean;
}) {
  const stamp = useServerTime(now, received, !control.finished_at && !control.paused && !stale);
  const clock = readClock(control, stamp);
  const kickoff = stamp - Date.parse(control.kickoff_at);
  const justStarted = clock.state === "playing" && kickoff >= 0 && kickoff < 225;
  return <div className="match-clock">
    <MatchState state={clockStates[clock.state]} />
    <div className="clock-digits" role="timer" aria-label={clock.state === "countdown" ? "Segundos para el inicio" : "Cronómetro del partido"}>
      {justStarted ? 0 : clock.state === "countdown" ? clock.countdown
        : clock.state === "finished" ? clockDigits(clock.played)
          : clock.extra > 0 || clock.state === "golden_goal" || clock.state === "last_chance" ? "+" + clockDigits(clock.extra)
            : clockDigits(clock.remaining)}
    </div>
    <p className="clock-breakdown">
      <span>Jugado <strong>{clockDigits(clock.played)}</strong></span>
      <span>Restante <strong>{clockDigits(clock.remaining)}</strong></span>
      <span>Reglamentario <strong>{clockDigits(control.duration_ms / 1000)}</strong></span>
    </p>
    {control.finish_reason && <p>{control.finish_reason}</p>}
  </div>;
}

export function MatchDisplay({ match, control, tools, showScore = true }: {
  match: Pick<LiveMatch, "home_name" | "home_crest" | "away_name" | "away_crest" | "kind" | "hg" | "ag">;
  control?: MatchControl | null;
  tools?: (side: ScoreSide, name: string) => React.ReactNode;
  showScore?: boolean;
}) {
  const official = !unresolved(match.kind);
  const value = (side: ScoreSide) => side === "home" ? official ? match.hg : control?.hg ?? 0 : official ? match.ag : control?.ag ?? 0;
  const team = (side: ScoreSide) => {
    const name = match[side === "home" ? "home_name" : "away_name"] ?? "Por definir";
    const crest = match[side === "home" ? "home_crest" : "away_crest"];
    return <div className={"clock-team clock-team-" + side}>
      {crest && <Image src={getCrest(crest).src} alt="" width={104} height={104} />}
      <h2>{name}</h2>
      {tools?.(side, name)}
    </div>;
  };
  return <div className="clock-teams">
    {team("home")}
    <div className="clock-score" role="group" aria-label={showScore && value("home") != null && value("away") != null ? "Marcador: " + value("home") + " a " + value("away") : "Sin marcador"}>
      {showScore && value("home") != null && value("away") != null
        ? <>{value("home")}<span aria-hidden="true">–</span>{value("away")}</>
        : <span aria-hidden="true">·</span>}
    </div>
    {team("away")}
  </div>;
}

type RequestState = { op: ClockOperation; key: string; version: number; side?: ScoreSide };
export function MatchControlPanel({ initial, eventId: event, matchId, duration, roster }: {
  initial: MatchDetailFeed; eventId: string; matchId: string; duration: number; roster: RosterSettings;
}) {
  const { sample, offline, unavailable } = useMatchFeed("/api/live/" + event + "?partido=" + matchId, initial, matchupActive);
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
  const optimistic = accepted && accepted.now > sample.data.now ? accepted : undefined;
  const control = optimistic?.control ?? match?.control;
  const now = optimistic?.now ?? sample.data.now;
  const received = optimistic ? null : sample.received;
  const stamp = useServerTime(now, received, Boolean(control && !control.finished_at && !control.paused) && !offline);
  const clock = control ? readClock(control, stamp) : null;
  if (!match || unavailable) return <p role="status">El encuentro ya no está disponible.</p>;
  const back = match.phase === "knockout" ? "eliminatorias" : "calendario";
  const destination = "/admin/" + back + "?evento=" + event + "&partido=" + matchId;
  const mayStart = match.active && unresolved(match.kind) && Boolean(match.home && match.away);
  const canScore = clock && ["playing", "golden_goal", "last_chance", "awaiting_finish", "paused"].includes(clock.state);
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
      }
    } catch {
      setStatus("Se perdió la respuesta. Puedes recuperar el resultado de la misma acción.");
      setRetry(request);
    } finally {
      executing.current = false;
      setPending(false);
    }
  }
  const canFinish = clock && control && clock.remaining === 0 && control.hg !== control.ag && !control.finished_at;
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
        <button type="button" className="action-link" aria-label={"Añadir gol a " + name} disabled={lock || !canScore || control?.paused} onClick={() => void submit("add", side)}><Plus aria-hidden="true" /></button>
      </div>;
    }} />
    {control ? <MatchClock control={control} now={now} received={received} stale={offline} /> : <div className="match-clock">
      <MatchState state={mayStart ? "Por jugar" : match.kind === "sport" ? "Finalizado" : "Resolución administrativa"} />
      <p>Duración reglamentaria · {duration} min</p>
    </div>}
    {offline && <p role="status">Sin conexión con el marcador. Se conserva la última lectura.</p>}
    {status && <p role="status">{status}</p>}
    {retry && <button className="trophy-button" type="button" disabled={pending || offline} onClick={() => void submit(retry.op, retry.side, retry)}>Recuperar acción</button>}
    <div className="clock-actions">
      {!control && mayStart && <>
        <button ref={lineupButton} className="trophy-button" type="button" disabled={lock || !editors.length}
          aria-expanded={showLineup} aria-controls={showLineup ? "prepare-match-lineup" : undefined}
          onClick={() => {
            setConfirm(undefined);
            if (showLineup) exitDraft(closeLineup); else setShowLineup(true);
          }}>Iniciar alineación</button>
        <button className="action-link" type="button" disabled={lock || startBlocked}
          onClick={() => exitDraft(() => { setShowLineup(false); setEditingTeam(undefined); setConfirm("start"); })}>Iniciar partido</button>
      </>}
      {control?.paused && <button className="trophy-button" type="button" disabled={lock} onClick={() => void submit("resume")}>Reanudar</button>}
      {clock && ["playing", "golden_goal", "last_chance"].includes(clock.state) && <button className="trophy-button" type="button" disabled={lock} onClick={() => void submit("pause")}>Pausar</button>}
      {canFinish && <button className="action-link" type="button" disabled={lock} onClick={() => setConfirm("finish")}>Finalizar partido</button>}
      {confirm && <div className="clock-confirm">
        <p>{confirm === "start" ? "Confirma que ambos equipos y la sala estén listos." : "Confirma el marcador para registrarlo como resultado oficial."}</p>
        <button className="trophy-button" type="button" onClick={() => setConfirm(undefined)}>Cancelar</button>
        <button className="action-link" type="button" disabled={lock || (confirm === "finish" && !canFinish) || (confirm === "start" && startBlocked)} onClick={() => void submit(confirm)}>{confirm === "start" ? "Confirmar inicio" : "Confirmar resultado"}</button>
      </div>}
    </div>
    <MatchNeighbors round={sample.data.round} matchId={matchId} eventId={event} admin guard={guard} />
    {!control && mayStart && startBlocked && <div className="match-review-warning" role="status">
      <strong>{lineups?.review_pending ? "Hay cuentas por revisar antes del inicio." : "Falta una plantilla habilitada."}</strong>
      {editors.filter((team) => team.roster_review_pending).map((team) => <Link key={team.id}
        href={"/admin/solicitudes?evento=" + event + "&vista=approved&solicitud=" + team.id}>Revisar {team.payload.name}</Link>)}
    </div>}
    {showLineup && !control && mayStart && <section id="prepare-match-lineup" className="match-prepare" aria-labelledby="prepare-match-title">
      <h3 id="prepare-match-title" ref={lineupHeading} tabIndex={-1}>Preparar alineación</h3>
      <p className="admin-note">Elige un equipo. El cronómetro permanece detenido hasta que confirmes el inicio.</p>
      <div className="review-actions">
        {editors.map((team) => <button key={team.id} type="button" className="trophy-button"
          aria-pressed={editingTeam === team.id} onClick={() => { if (team.id !== editingTeam) exitDraft(() => setEditingTeam(team.id)); }}>
          {team.id === match.home ? "Local" : "Visitante"} · {team.payload.name}
        </button>)}
        <button type="button" className="trophy-button" onClick={() => exitDraft(closeLineup)}>Cerrar alineación</button>
      </div>
      {editing && <TeamRosterEditor key={editing.id} eventId={event} team={editing} roster={roster} matchId={matchId} onDraftState={setDraft} onSaved={() => {
        closeLineup();
        setStatus("Plantilla y alineación actualizadas.");
      }} />}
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
