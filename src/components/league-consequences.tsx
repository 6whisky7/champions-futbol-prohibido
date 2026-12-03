"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import type { League, LeagueMatch, LeagueRow } from "@/lib/league/types";
import { matchLabels } from "@/lib/league/types";
import { unresolved, classificationZone } from "@/lib/public-matches";
import { projectBracket, projectedTeam } from "@/lib/league/project-bracket";
import { leagueAction, reviewDisqualification, updateRankingRule } from "@/app/admin/league-actions";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { SaveStatus } from "./save-status";

type RankingPreview = { revision: number; before: LeagueRow[]; after: LeagueRow[]; effective_on?: string;
  changes?: { before: LeagueMatch; after: LeagueMatch; original?: LeagueMatch }[] };

function pairings(league: League, table: LeagueRow[]) {
  return projectBracket(league.format).flatMap((round) => round.matches.flatMap((match) => {
    if (!match.seats.some((seat) => seat.seed)) return [];
    return [{
      label: round.label + " · partido " + match.id,
      display: match.seats.map((seat) => seat.seed
        ? projectedTeam({ ...league, table }, seat.seed)?.name ?? seat.seed + ".º por definir"
        : "Ganador del partido " + seat.source).join(" vs. "),
    }];
  }));
}

export function LeagueConsequences({ data, eventId, kind }: { data: League; eventId: string; kind: "disqualify" | "rule" }) {
  const [teamId, setTeamId] = useState("");
  const [reason, setReason] = useState("");
  const [preview, setPreview] = useState<RankingPreview>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const rule = kind === "rule";
  const selected = data.teams.find((team) => team.id === teamId);
  const current = preview?.revision === data.revision;
  const names = new Map(data.teams.map((team) => [team.id, team.name]));
  const old = new Map(preview?.before.map((row) => [row.id, row]));
  const changes = preview?.after.filter((row) => {
    const before = old.get(row.id);
    return before && (row.position !== before.position || row.points !== before.points || row.dg !== before.dg || row.dq !== before.dq);
  }) ?? [];
  const oldPairs = preview ? pairings(data, preview.before) : [];
  const crossings = preview ? pairings(data, preview.after).flatMap((match, index) =>
    match.display !== oldPairs[index]?.display ? [{ ...match, before: oldPairs[index]?.display }] : []) : [];
  const canReview = !busy && (rule || Boolean(selected && reason.trim().length >= 3));
  async function review() {
    if (!canReview) return;
    setBusy(true); setMessage("");
    try {
      const result = await (rule ? updateRankingRule(eventId, data.revision, false) : reviewDisqualification(eventId, teamId, data.revision));
      if ("error" in result) setMessage(result.error);
      else setPreview(result);
    } catch { setMessage("No pudo prepararse la comparación. Intenta de nuevo."); }
    finally { setBusy(false); }
  }
  async function confirm() {
    if (!preview || !current || busy) return;
    setBusy(true); setMessage("");
    try {
      if (rule) {
        const result = await updateRankingRule(eventId, preview.revision, true);
        if ("error" in result) { setMessage(result.error); return; }
      } else {
        const message = await leagueAction(eventId, "disqualify", { id: teamId, reason: reason.trim() }, preview.revision);
        if (message !== "Guardado.") { setMessage(message); return; }
      }
      setPreview(undefined); setTeamId(""); setReason(""); setMessage("Guardado.");
      router.refresh(); window.dispatchEvent(new Event("cfp-admin-refresh"));
    } catch { setMessage("No se pudo confirmar el guardado. Recarga para comprobar la revisión vigente."); }
    finally { setBusy(false); }
  }
  return <details className="discipline-review">
    <summary>{rule ? "Reglamento de desempate de la edición" : "Descalificación administrativa"}</summary>
    {rule ? <p>EV09 aplica los nuevos desempates a toda la liguilla. Revisa la comparación antes de activarlo.</p> : <>
      <div className="event-form">
        <label htmlFor="dq-team">Equipo habilitado</label>
        <select id="dq-team" value={teamId} onChange={(event) => setTeamId(event.target.value)}>
          <option value="">Elige el equipo</option>
          {data.teams.filter((team) => !team.dq).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
        </select>
        <label htmlFor="dq-reason">Motivo de descalificación</label>
        <textarea id="dq-reason" value={reason} maxLength={1000} onChange={(event) => setReason(event.target.value)} rows={2} />
      </div>
    </>}
    <Button type="button" variant="outline" disabled={!canReview} onClick={() => void review()}>
      {rule ? "Comparar reglamentos" : "Revisar consecuencias"}
    </Button>
    {!preview && <SaveStatus busy={busy} message={message} />}
    <Dialog open={Boolean(preview)} onOpenChange={(open) => { if (!open && !busy) { setPreview(undefined); setMessage(""); } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{rule ? "Activar reglamento EV09" : "Revisar descalificación de " + selected?.name}</DialogTitle>
          <DialogDescription>{rule ? "Vigencia " + (preview?.effective_on ?? "") + ". Abarca toda la liguilla." :
            "El equipo queda excluido, con −12 puntos y +100 GC administrativos. La auditoría conserva los resultados originales."}</DialogDescription>
        </DialogHeader>
        {!current && <p role="alert"><AlertTriangle aria-hidden="true" /> Cambió la revisión. Cierra y vuelve a comparar.</p>}
        {!!preview?.changes?.length && <div><h3>Partidos afectados</h3><ul className="event-review-list">
          {preview.changes.map(({ before, after, original }) => {
            const actual = original ?? before;
            return <li key={before.id}><strong>{names.get(before.home)} vs. {names.get(before.away)}</strong>
              <p>Original · {unresolved(actual.kind) ? matchLabels[actual.kind] : actual.hg + "–" + actual.ag + " · " + matchLabels[actual.kind]}</p>
              <p>Previsto · {after.hg}–{after.ag} · {matchLabels[after.kind]}</p>
            </li>;
          })}
        </ul></div>}
        <div><h3>Clasificación y puntos</h3>
          {!rule && preview && <p>Elegibles: {preview.before.filter((row) => !row.dq).length} → {preview.after.filter((row) => !row.dq).length}
            {" · "}{data.qualified} plazas previstas.</p>}
          {changes.length ? <ul className="event-review-list">{changes.map((row) => {
            const previous = old.get(row.id)!;
            return <li key={row.id}><strong>{row.name}</strong><p>Puesto {previous.position} → {row.position} · {previous.points} → {row.points} puntos · {classificationZone(row, data).label}</p></li>;
          })}</ul> : <p>El orden y los puntos se conservan en esta comparación.</p>}
        </div>
        <div><h3>Cruces proyectados</h3>
          {crossings.length ? <ul className="event-review-list">{crossings.map((match) => <li key={match.label}>
            <strong>{match.label}</strong><p>{match.before} → {match.display}</p>
          </li>)}</ul> : <p>La proyección conserva los cruces que ya se pueden identificar.</p>}
        </div>
        <SaveStatus busy={busy} message={message} />
        <DialogFooter>
          <DialogClose render={<Button variant="outline" disabled={busy} />}>Volver a revisar</DialogClose>
          <Button type="button" disabled={busy || !current} onClick={() => void confirm()}>
            {rule ? "Confirmar nuevo reglamento" : "Confirmar descalificación"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </details>;
}
