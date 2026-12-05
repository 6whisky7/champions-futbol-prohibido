"use client";

import { useActionState, useState } from "react";
import { issueContactLinks } from "./actions";

export function ContactLinks({ event, team, captainHandle, exceptions, purpose }: {
  event: string;
  team: string;
  captainHandle: string | null;
  purpose: "captain" | "adult";
  exceptions: { slot: number; name: string }[];
}) {
  const [state, action, pending] = useActionState(issueContactLinks, {});
  const [copy, setCopy] = useState("");

  async function copyLink(token: string, name: string) {
    try {
      await navigator.clipboard.writeText(window.location.origin + "/contactos/confirmar#" + token);
      setCopy("Enlace copiado para " + name + ".");
    } catch {
      setCopy("No se pudo copiar. Usa el enlace de esa fila para copiar su dirección.");
    }
  }

  return <div className="admin-stack">
    <form action={action} className="admin-stack">
      <input type="hidden" name="evento" value={event} />
      <input type="hidden" name="equipo" value={team} />
      <input type="hidden" name="purpose" value={purpose} />
      {purpose === "adult" && exceptions.length > 0 && <details>
        <summary>Excluir a menores o casos por verificar</summary>
        <p>Marca aquí a quien no puedas identificar como adulto. Esos perfiles quedan en revisión y se anulan sus invitaciones pendientes.</p>
        {exceptions.map(person => <label className="admin-check" key={person.slot}>
          <input name="exception" type="checkbox" value={person.slot} /> Excluir a {person.name}
        </label>)}
      </details>}
      <label className="admin-check"><input name="delivery" type="checkbox" value="verified" required />
        {purpose === "captain"
          ? <>Entregaré el enlace solo a la cuenta verificada <strong>@{captainHandle}</strong>.</>
          : "Entregaré cada enlace por separado a la cuenta exacta del titular adulto. Los casos sin verificar quedan fuera."}
      </label>
      <button className="action-link" type="submit" disabled={pending}>
        {pending ? "Preparando…" : purpose === "captain" ? "Preparar enlace del capitán" : "Preparar enlaces personales"}
      </button>
      <p>Los enlaces duran siete días. Volver a generarlos reemplaza los que siguen pendientes.</p>
    </form>
    {state.error && <p role="alert">{state.error}</p>}
    {state.complete && !state.links?.length && <p role="status">No se generaron enlaces. Revisa la declaración y los perfiles incluidos.</p>}
    {state.links && state.links.length > 0 && <div className="admin-stack">
      <strong>Comparte cada enlace por mensaje privado</strong>
      {state.links.map(link => <div key={link.token}>
        <button className="trophy-button" type="button" onClick={() => void copyLink(link.token, link.name)}>Copiar enlace de {link.name}</button>
        {" "}<a href={"/contactos/confirmar#" + link.token} target="_blank" rel="noopener noreferrer">Enlace para @{link.handle}</a>
      </div>)}
      <span role="status">{copy}</span>
    </div>}
  </div>;
}
