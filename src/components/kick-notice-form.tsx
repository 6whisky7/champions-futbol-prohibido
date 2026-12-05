"use client";

import { useActionState, useEffect, useState } from "react";
import { updateKickNotice } from "@/app/admin/(panel)/kick/actions";
import { kickChannelUrl } from "@/lib/community";
import { knockoutDate } from "@/lib/knockout";

export function KickNoticeForm({ liveUntil, automatic = false }: { liveUntil: string | null; automatic?: boolean }) {
  const [result, save, pending] = useActionState(updateKickNotice, { liveUntil });
  const [expired, setExpired] = useState<string | null>(null);
  useEffect(() => {
    if (!result.liveUntil) return;
    const end = result.liveUntil;
    const timer = window.setTimeout(() => setExpired(end), Math.max(0, Date.parse(end) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [result.liveUntil]);
  const visible = result.liveUntil && expired !== result.liveUntil;
  return <form action={save} className="kick-notice-form">
    <p>El aviso manual de <a className="plain-link" href={kickChannelUrl} target="_blank"
      rel="noopener noreferrer">Kick (abre otra pestaña)</a> caduca a las cuatro horas.
      {automatic && " Si lo apagas durante un directo detectado, el siguiente directo volverá a poder anunciarse."}</p>
    <p><strong>{visible ? "Aviso activo" : "Aviso apagado"}</strong>
      {visible && <> · Hasta {knockoutDate(result.liveUntil!)}</>}</p>
    <div className="review-actions">
      <button className="action-link" name="operation" value="start" disabled={pending}>Activar aviso manual</button>
      {visible && <button className="trophy-button" name="operation" value="stop" disabled={pending}>Apagar aviso</button>}
    </div>
    <p role="status">{pending ? "Guardando…" : result.message}</p>
    {result.error && <p role="alert">{result.error}</p>}
  </form>;
}
