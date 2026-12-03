"use client";

import { useEffect, useState } from "react";
import { memberRole, type Application, type MemberChecks, type RosterSettings, type SavedChecks } from "@/lib/applications";
import { saveRequirements } from "@/app/admin/solicitudes/actions";
import type { RosterDraftState } from "./team-roster-editor";
import { notifyTeamUpdate } from "./team-update";

const keys = [
  { key: "follow", label: "Seguir en TikTok" },
  { key: "group", label: "La Chapizza" },
  { key: "friend", label: "Amistad Roblox" },
] as const;
const empty = (checked: boolean): MemberChecks => ({ follow: checked, group: checked, friend: checked });

export function RequirementChecks({ application: a, eventId, roster, onSaved, readOnly, manualOnly = false, onDraftState }: {
  application: Pick<Application, "id" | "payload" | "state" | "anonymized_at" | "review_version" | "requirements_checked" | "member_checks">; eventId: string; roster: RosterSettings; onSaved: (result: SavedChecks) => void; readOnly: boolean;
  manualOnly?: boolean; onDraftState?: (state: RosterDraftState) => void;
}) {
  const [draft, setDraft] = useState<{ revision: number; checks: MemberChecks[] }>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const canCheck = !readOnly && (a.state === "pending" || a.state === "approved") && !a.anonymized_at;
  const detailed = a.member_checks?.length === a.payload.members.length;
  const stored = a.payload.members.map((_, i) => a.member_checks?.[i] ?? empty(a.requirements_checked));
  const checks = draft?.checks ?? stored;
  const stale = draft && draft.revision !== a.review_version;
  const completed = checks.reduce((sum, m) => sum + keys.filter((k) => m[k.key]).length, 0);

  const dirty = Boolean(draft);
  useEffect(() => { onDraftState?.({ dirty, saving: busy }); }, [dirty, busy, onDraftState]);
  useEffect(() => () => { onDraftState?.({ dirty: false, saving: false }); }, [onDraftState]);

  function change(next: MemberChecks[]) {
    setDraft({ revision: draft?.revision ?? a.review_version, checks: next });
    setStatus("");
  }
  async function save() {
    if (!draft || busy) return;
    setBusy(true);
    try {
      const response = await saveRequirements(a.id, draft.revision, draft.checks);
      if (response.result) {
        onSaved(response.result);
        setDraft(undefined);
        setStatus("Comprobaciones guardadas.");
        notifyTeamUpdate(eventId);
      } else setStatus(response.error);
    } catch {
      setStatus("No se pudo confirmar el guardado. Tus marcas siguen aquí.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="requirement-checks">
    <h4>Revisión por integrante</h4>
    <p className="admin-note">Registra solo lo que ya comprobaste. Seguir Whisky ZC en Kick es opcional.</p>
    {!detailed && a.requirements_checked && !draft && <p className="admin-note">Revisión global anterior. Puedes registrar el detalle si compruebas cada cuenta.</p>}
    {stale && <p role="status">La ficha cambió en otra ventana. Descarta las marcas para revisar la versión actual.</p>}
    {canCheck && !stale && !manualOnly && <div className="review-actions">
      <button type="button" className="trophy-button" disabled={busy} onClick={() => change(checks.map(() => empty(true)))}>Marcar todas</button>
      <button type="button" className="trophy-button" disabled={busy} onClick={() => change(checks.map(() => empty(false)))}>Desmarcar todas</button>
    </div>}
    <p><strong>{completed} de {checks.length * keys.length}</strong> comprobaciones {draft ? "marcadas para guardar" : "registradas"}.</p>
    {a.payload.members.map((member, i) => <fieldset key={i} disabled={!canCheck || busy || Boolean(stale)}>
      <legend>{member.roblox} · {memberRole(i, roster)}{String(i) === a.payload.captain ? " · Capitán" : ""}</legend>
      <div className="requirement-grid">
        {keys.map(({ key, label }) => <label key={key} className={(checks[i]?.[key] ?? false) ? "requirement-done" : "requirement-pending"}>
          <input type="checkbox" checked={checks[i]?.[key] ?? false} onChange={(event) => change(checks.map((m, row) => row === i ? { ...m, [key]: event.target.checked } : m))} />
          <span>{label}<small>{(checks[i]?.[key] ?? false) ? "Revisado" : "Pendiente"}</small></span>
        </label>)}
      </div>
    </fieldset>)}
    {canCheck && draft && <div className="review-actions">
      <button type="button" className="action-link" disabled={busy} onClick={() => void save()}>{busy ? "Guardando…" : "Guardar comprobaciones"}</button>
      <button type="button" className="trophy-button" disabled={busy} onClick={() => { setDraft(undefined); setStatus(""); }}>Descartar cambios</button>
    </div>}
    {status && <p role="status">{status}</p>}
  </section>;
}
