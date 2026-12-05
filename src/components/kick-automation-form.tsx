"use client";

import { useActionState } from "react";
import { manageKickAutomation } from "@/app/admin/(panel)/kick/actions";

export function KickAutomationForm({ ready, enabled }: { ready: boolean; enabled: boolean }) {
  const [message, submit, pending] = useActionState(manageKickAutomation, "");
  return <form action={submit}>
    <div className="guided-actions">
      {ready && <button className="action-link" type="submit" name="automation" value={enabled ? "reconcile" : "enable"} disabled={pending}>
        {enabled ? "Comprobar estado en Kick" : "Conectar canal de Kick"}</button>}
      {ready && enabled && <button className="trophy-button" type="submit" name="automation" value="enable" disabled={pending}>
        Revisar suscripción</button>}
      {enabled && <button className="trophy-button" type="submit" name="automation" value="disable" disabled={pending}>
        Pausar automatización</button>}
    </div>
    <p role="status">{pending ? "Consultando Kick…" : message}</p>
  </form>;
}
