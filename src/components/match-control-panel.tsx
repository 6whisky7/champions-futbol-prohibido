"use client";
import { StatsDesk } from "./stats-desk";
import { QuickResolution } from "./quick-resolution";

import { Prepare,Pitch,SyncStatus } from "./participation";
import Link from "next/link";
import { MatchClock, MatchDisplay, MatchState } from "./match-display";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import { readClock, type ClockOperation, type MatchControl, type ScoreSide } from "@/lib/live";
import { matchStartBlock, unresolved } from "@/lib/public-matches";
import { adminKnockoutCalendarHref } from "@/lib/match-navigation";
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
import { canFinishClock, MatchClockButtons, MatchGoalButtons, useClockOperation } from "./clock-operations";



const interval = () => feedIntervals.adminMatch;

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
  const [prep,prepare]=useState<"start"|"correct">();
  const [accepted, setAccepted] = useState<{ now: string; control: MatchControl }>();
  const [confirm, setConfirm] = useState<"start" | "finish">();
  const match = sample.data.live?.matches.find((m) => m.id === matchId);
  const optimistic = accepted && Date.parse(accepted.now) > Date.parse(sample.data.now) ? accepted : undefined;
  const control = optimistic?.control ?? match?.control;
  const now = optimistic?.now ?? sample.data.now;
  const received = optimistic ? null : sample.received;
  const stamp = useServerTime(now, received, Boolean(control && !control.finished_at && !control.paused) && !offline);
  const [remove,setRemove]=useState<ScoreSide>();
  const clock = control ? readClock(control, stamp) : null;
  const operation = useClockOperation(event, matchId, control?.revision ?? 0, (result) => {
    try{if(prep&&sample.data.lineups?.scope)sessionStorage.removeItem(["cfp-picks",sample.data.lineups.scope,"v2",event,matchId,prep==="start"?"new":sample.data.lineups.j00?.attempt].join(":"))}catch{ /* pestaña sin almacenamiento */ }
    setAccepted(result.control.finish_reason==="superseded"?undefined:result);
    prepare(undefined);
    if (result.control.finished_at) refresh();
  },sample.data.lineups?.scope,refresh);
  const { status, setStatus, pending, retry } = operation;
  if (!match || unavailable) return <p role="status">El encuentro ya no está disponible.</p>;
  const round = sample.data.round;
  const knockout = match.phase === "knockout";
  const destination = knockout && round
    ? adminKnockoutCalendarHref(event, round.number, matchId)
    : "/admin/calendario?evento=" + event + "&partido=" + matchId;
  const pendingMatch = unresolved(match.kind);
  const startBlock = pendingMatch ? matchStartBlock(match) : null;
  const mayStart = pendingMatch && !startBlock;
  const lock = pending || offline || Boolean(retry);
  const lineups = sample.data.lineups;
  const card=lineups?.j00;
  const editors = lineups?.editors ?? [];
  const editing = editors.find(({ id }) => id === editingTeam);
  const shortLineups = editors.filter((team) => team.payload.members.length < roster.min_start);
  const startBlocked = Boolean(card&&(!card.roster.home||!card.roster.away)) || Boolean(lineups?.review_pending) || editors.length < 2 || shortLineups.length > 0;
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

  function submit(op: ClockOperation, side?: ScoreSide) {
    setConfirm(undefined);
    void operation.submit(op, side);
  }
  const canFinish = canFinishClock(clock, control);
  return <div className="match-arena"><section className="clock-board" aria-labelledby="clock-match-title">
    <header className="clock-header">
      <Link href={destination} prefetch={false} onNavigate={(event) => guard(destination, event)}>
        {knockout ? "Volver al calendario de eliminatorias" : "Volver a calendario"}
      </Link>
      <h2 id="clock-match-title">Marcador y cronómetro</h2>
      <p>{sample.data.live?.event.name} · {match.phase_label}</p>
      <details><summary>Identificación del encuentro</summary><code>{matchId}</code></details>
    </header>
    <MatchDisplay match={match} control={operation.display(control)} tools={(side, name) =>
      <MatchGoalButtons onRemove={card?.stats?setRemove:undefined} side={side} name={name} clock={clock} control={control} locked={lock} submit={submit} />} />
    {control ? <MatchClock control={control} now={now} received={received} stale={offline} serverTime={stamp} /> : <div className="match-clock">
      <MatchState state={mayStart ? "Por jugar" : pendingMatch ? "Inicio bloqueado" : match.kind === "sport" ? "Finalizado" : "Resolución administrativa"} />
      <p>Duración reglamentaria · {duration} min</p>
    </div>}
    {!control && startBlock && <p className="match-review-warning" role="status">{startBlock}</p>}
    <SyncStatus offline={offline} now={sample.data.now} received={sample.received} rtt={sample.rtt}/>
    {offline && <p className="save-status" data-state="error" role="status">Sin conexión con el marcador. Se conserva la última lectura.</p>}
    {(pending || status) && <p className="save-status" role="status"
      data-state={pending ? "saving" : status === "Cambio guardado." ? "saved" : undefined}>
      {pending ? operation.adding?"Gol sin confirmar…":"Guardando…" : status}
    </p>}
    {retry && <button className="trophy-button" type="button" disabled={pending || offline} onClick={() => void operation.recover()}>Recuperar acción</button>}
    {retry&&!retry.roster&&status.startsWith("Sin recibo.")&&<button type="button" className="trophy-button" onClick={()=>void operation.resend()}>Reenviar misma acción</button>}
    <div className="clock-actions">
      {!control && mayStart && <>
        <button ref={lineupButton} className="trophy-button" type="button" disabled={lock || !editors.length}
          aria-expanded={showLineup} aria-controls={showLineup ? "prepare-match-lineup" : undefined}
          onClick={() => {
            prepare(undefined);setConfirm(undefined);
            if (showLineup) exitDraft(closeLineup); else setShowLineup(true);
          }}>{card?"Editar plantilla":"Editar titulares"}</button>
        <button className="action-link" type="button" disabled={lock || startBlocked}
          onClick={() => exitDraft(() => { setShowLineup(false); setEditingTeam(undefined); setReviewingTeam(undefined); if(card)prepare("start");else setConfirm("start"); })}>Iniciar partido</button>
      </>}
      {mayStart && !control?.finished_at && <QuickResolution key={matchId} event={event}
        match={{...match, control}} disabled={lock || draft.dirty || draft.saving || clock?.state === "countdown"}
        refresh={() => { prepare(undefined); setConfirm(undefined); setAccepted(undefined); refresh(); router.refresh(); }} />}
      <MatchClockButtons clock={clock} control={control} locked={lock} submit={submit} onFinish={() => setConfirm("finish")} />
      {confirm && <div className="clock-confirm">
        <p>{confirm === "start" ? "Confirma que ambos equipos y la sala estén listos." : "Confirma el marcador para registrarlo como resultado oficial."}</p>
        <button className="trophy-button" type="button" onClick={() => setConfirm(undefined)}>Cancelar</button>
        <button className="action-link" type="button" disabled={lock || (confirm === "finish" && !canFinish) || (confirm === "start" && startBlocked)} onClick={() => void submit(confirm)}>{confirm === "start" ? "Confirmar inicio" : "Confirmar resultado"}</button>
      </div>}
    </div>
    {card&&prep&&lineups?.scope&&<Prepare lastRead={sample.data.now} key={prep} match={match} event={event} scope={lineups.scope} card={card}
      locked={lock} correction={prep==="correct"} close={()=>prepare(undefined)} send={p=>void operation.submit("start",undefined,p)} />}
    {card?.attempt&&!prep&&<Pitch card={card} countdown={clock?.state==="countdown"} locked={lock}
      fix={()=>prepare("correct")} send={p=>void operation.submit("start",undefined,p)} />}
    {card&&!card.attempt&&startBlocked&&!lineups?.review_pending&&<p role="status">Faltan datos habilitados para preparar la alineación. Revisa las dos plantillas.</p>}
    {card?.stats && <StatsDesk key={card.stats.attempt} card={card} stats={card.stats} scope={lineups?.scope} remove={remove} clearRemove={()=>setRemove(undefined)} locked={lock} operation={operation} now={sample.data.now} received={sample.received}/>}
    <MatchNeighbors round={sample.data.round} matchId={matchId} eventId={event} admin guard={guard} />
    {!control && mayStart && startBlocked && <div className="match-review-warning" role="status">
      {editors.length < 2 && <p>Falta una plantilla habilitada. Revisa el equipo en Inscripciones y equipos.</p>}
      {shortLineups.map((team) => <p key={team.id}>{team.payload.name} necesita al menos {roster.min_start} jugadores habilitados para iniciar.</p>)}
      {lineups?.review_pending && <strong>Hay cuentas por revisar antes del inicio.</strong>}
      {editors.filter((team) => team.roster_review_pending).map((team) => <button key={team.id} type="button" className="trophy-button"
        onClick={() => exitDraft(() => {
          setShowLineup(true);
          setEditingTeam(undefined);
          setReviewingTeam({ id: team.id, saved: false });
        })}>Revisar {team.payload.name}</button>)}
    </div>}
    {showLineup && !control && mayStart && <section id="prepare-match-lineup" className="match-prepare" aria-labelledby="prepare-match-title">
      <h3 id="prepare-match-title" ref={lineupHeading} tabIndex={-1}>Editar plantilla inscrita</h3>
      <p className="admin-note">Estos cambios afectan a los próximos encuentros. Para elegir quién juega hoy usa Iniciar partido.</p>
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
