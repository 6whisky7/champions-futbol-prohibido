"use client";

import { useEffect, useRef, useState } from "react";
import { readMatchRosterVerification, type MatchRosterVerification } from "@/app/admin/match-roster-review";
import { reviewApplication } from "@/app/admin/solicitudes/actions";
import type { RosterSettings } from "@/lib/applications";
import { RequirementChecks } from "./requirement-checks";
import { notifyTeamUpdate } from "./team-update";
import type { RosterDraftState } from "./team-roster-editor";

export function MatchRosterVerification({ event, match, team, revision, roster, saved, onDraftState }: {
  event: string; match: string; team: string; revision: number; roster: RosterSettings; saved: boolean;
  onDraftState: (state: RosterDraftState) => void;
}) {
  const [record, setRecord] = useState<MatchRosterVerification | null>(null);
  const [visible, setVisible] = useState(!saved);
  const [problem, setProblem] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [checkedRevision, setCheckedRevision] = useState<number>();
  const [busy, setBusy] = useState(false);
  const [checksDraft, setChecksDraft] = useState<RosterDraftState>({ dirty: false, saving: false });
  const form = useRef<HTMLDivElement>(null);
  const captainChecked = !!record && checkedRevision === record.review_version;
  useEffect(() => {
    let ignore = false;
    readMatchRosterVerification(event, match, team).then((value) => {
      if (ignore) return;
      if (!value) {
        setRecord(null);
        setProblem("La revisión ya no está disponible para este encuentro.");
        return;
      }
      setRecord((previous) => !previous || previous.review_version <= value.review_version ? value : previous);
      setProblem("");
    }).catch(() => {
      if (!ignore) setProblem("No se pudo consultar la revisión. Reintenta para actualizarla.");
    });
    return () => { ignore = true; };
  }, [event, match, team, revision, refresh]);
  useEffect(() => {
    onDraftState({ dirty: checksDraft.dirty || captainChecked, saving: checksDraft.saving || busy });
  }, [checksDraft, captainChecked, busy, onDraftState]);
  useEffect(() => () => onDraftState({ dirty: false, saving: false }), [onDraftState]);

  async function confirmCaptain() {
    if (!record || busy || !captainChecked || checksDraft.saving) return;
    setBusy(true);
    setProblem("");
    try {
      const result = await reviewApplication(team, "confirm", record.review_version);
      if (result !== "Guardado.") {
        setProblem(result);
        setRefresh((value) => value + 1);
        return;
      }
      setRecord({ ...record, captain_confirmed: true, roster_review_pending: !record.requirements_checked,
        review_version: record.review_version + 1 });
      setCheckedRevision(undefined);
      notifyTeamUpdate(event);
      setRefresh((value) => value + 1);
    } catch {
      setProblem("No se pudo confirmar la respuesta. Puedes consultar la versión actual.");
    } finally {
      setBusy(false);
    }
  }

  const pendingChecks = record ? record.payload.members.reduce((sum, _, index) => {
    const row = record.member_checks?.[index];
    return sum + (row ? Number(!row.follow) + Number(!row.group) + Number(!row.friend) : record.requirements_checked ? 0 : 3);
  }, Number(!record.captain_confirmed)) : null;
  return <div className="match-roster-verification" ref={form} tabIndex={-1}>
    {saved && <p role="status">Plantilla guardada.{pendingChecks ? " Debes verificar " + pendingChecks +
      (pendingChecks === 1 ? " requisito." : " requisitos.") : pendingChecks === 0 ? " Revisión completa." : ""}</p>}
    {problem && <div role="status"><p>{problem}</p><button type="button" className="trophy-button" onClick={() => {
      setProblem("");
      setRefresh((value) => value + 1);
    }}>Reintentar consulta</button></div>}
    {!record && !problem && <p role="status">Consultando verificaciones…</p>}
    {record && !visible && <button type="button" className="trophy-button" onClick={() => {
      setVisible(true);
      form.current?.focus({ preventScroll: true });
    }}>Revisar ahora</button>}
    {record && visible && <>
      {!record.captain_confirmed && <fieldset className="captain-verification" disabled={busy || checksDraft.saving}>
        <legend>Confirmación del capitán</legend>
        <label><input type="checkbox" checked={captainChecked} onChange={(event) =>
          setCheckedRevision(event.target.checked ? record.review_version : undefined)} /> He comprobado la confirmación de su cuenta declarada.</label>
        <button type="button" className="trophy-button" disabled={!captainChecked || checksDraft.dirty}
          onClick={() => void confirmCaptain()}>{busy ? "Guardando…" : "Confirmar capitán"}</button>
      </fieldset>}
      <RequirementChecks application={record} eventId={event} roster={roster} readOnly={busy} manualOnly
        onDraftState={setChecksDraft} onSaved={(result) => setRecord({ ...record, ...result })} />
    </>}
  </div>;
}
