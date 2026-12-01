"use client";

import { useActionState, type ReactNode } from "react";
export function ManagementConfirm({ submit, label, children }: {
  submit: (previous: string, form: FormData) => Promise<string>; label: string; children: ReactNode;
}) {
  const [message, action, busy] = useActionState(submit, "");
  return <form className="event-form management-confirm" action={action}>
    {children}
    <label>Motivo <textarea name="reason" minLength={3} maxLength={1000} required rows={2} /></label>
    <label className="management-ack"><input type="checkbox" name="confirm" required /> Confirmo esta acción</label>
    <button type="submit" className="action-link" disabled={busy}>{busy ? "Guardando…" : label}</button>
    {message && <p role="status">{message}</p>}
  </form>;
}
