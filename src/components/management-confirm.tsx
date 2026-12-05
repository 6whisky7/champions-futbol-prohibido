"use client";

import { useActionState, type ReactNode } from "react";
export function ManagementConfirm({ submit, label, children, optionalReason = false }: {
  submit: (previous: string, form: FormData) => Promise<string>; label: string; children: ReactNode; optionalReason?: boolean;
}) {
  const [message, action, busy] = useActionState(submit, "");
  return <form className="event-form management-confirm" action={action}>
    {children}
    <label>Motivo{optionalReason && " (opcional)"} <textarea name="reason" minLength={3} maxLength={1000} required={!optionalReason} rows={2} /></label>
    {!optionalReason && <label className="management-ack"><input type="checkbox" name="confirm" required /> Confirmo esta acción</label>}
    <button type="submit" name={optionalReason ? "confirm" : undefined} value="on" className="action-link" disabled={busy}>{busy ? "Guardando…" : label}</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
