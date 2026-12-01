"use client";

import { useState } from "react";
import { editTeamIdentity } from "@/app/admin/solicitudes/actions";
import { crests } from "@/lib/crests";
import type { Application } from "@/lib/applications";
import { notifyTeamUpdate } from "./team-update";

export function TeamIdentityEditor({ eventId, application, onSaved }: {
  eventId: string; application: Application; onSaved: () => void;
}) {
  const [base] = useState(application);
  const [name, setName] = useState(base.payload.name);
  const [crest, setCrest] = useState(base.payload.crest);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const stale = application.review_version !== base.review_version;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setStatus("");
    try {
      const result = await editTeamIdentity(eventId, base.id, base.review_version, name.trim(), crest);
      setStatus(result);
      if (result === "Guardado.") {
        notifyTeamUpdate(eventId);
        onSaved();
      }
    } catch {
      setStatus("No se pudo confirmar el guardado. Consulta la ficha antes de repetir.");
    } finally {
      setBusy(false);
    }
  }
  return <form className="event-form" onSubmit={(event) => void submit(event)}>
    <label>Nombre del equipo<input required minLength={3} maxLength={60} value={name} onChange={(event) => setName(event.target.value)} /></label>
    <label>Escudo<select value={crest} onChange={(event) => setCrest(event.target.value)}>
      {crests.map((item) => <option key={item.id} value={item.id}>{item.id} · {item.club}</option>)}
    </select></label>
    {stale && <p role="status">La ficha cambió. Cierra y vuelve a abrir este editor.</p>}
    {status && <p role="status">{status}</p>}
    <button type="submit" className="action-link" disabled={busy || stale || (base.payload.name === name.trim() && base.payload.crest === crest)}>
      {busy ? "Guardando…" : "Guardar nombre y escudo"}
    </button>
  </form>;
}
