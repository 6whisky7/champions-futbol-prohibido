"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { contactInvitation } from "./actions";
import styles from "./confirmation.module.css";

export function ContactConfirmation() {
  const [result, setResult] = useState<Awaited<ReturnType<typeof contactInvitation>> | undefined>();
  const [account, setAccount] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const token = useRef("");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    token.current = window.location.hash.slice(1);
    if (window.location.hash) history.replaceState(history.state, "", window.location.pathname);
    void contactInvitation(token.current).then(setResult).catch(() => setResult({ unavailable: true }));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!result || !("purpose" in result) || pending || !accepted) return;
    setError("");
    setPending(true);
    try {
      const response = await contactInvitation(token.current, { version: result.version, approved: accepted, account });
      if (response && "mismatch" in response) setError("Escribe el usuario exacto de TikTok al que llegó la invitación.");
      else if (response && "unavailable" in response) setError("No se pudo confirmar ahora. Reintenta con esta misma invitación.");
      else setResult(response);
    } catch {
      setError("No se pudo confirmar ahora. Reintenta con esta misma invitación.");
    } finally {
      setPending(false);
    }
  }

  if (result === undefined) return <p role="status">Buscando la invitación…</p>;
  if (result && "done" in result) return <p role="status">La confirmación quedó registrada. Puedes cerrar esta página.</p>;
  if (result && "unavailable" in result) return <p role="alert">No pudimos consultar la invitación. Vuelve a abrir el enlace original en unos minutos.</p>;
  if (!result || !("purpose" in result)) return <p role="status">La invitación no está disponible. Pide al organizador un enlace nuevo.</p>;
  return <form className={styles.form} onSubmit={submit}>
    <h2>{result.purpose === "captain" ? "Declaración del equipo" : "Publicar mi enlace"}</h2>
    <p><strong>{result.team}</strong> · {result.event} · Roblox: <b translate="no">{result.name}</b></p>
    <p>{result.purpose === "captain"
      ? "Una sola declaración para la plantilla actual. Cada enlace requiere confirmación antes de hacerse público."
      : "Este enlace es personal y solo para mayores de edad. Si eres menor, pide a tu responsable legal que contacte al organizador."}</p>
    <label className={styles.field}>Tu usuario de TikTok
      <input required maxLength={25} autoComplete="off" autoCapitalize="none" spellCheck={false}
        value={account} onChange={e => setAccount(e.target.value)} />
    </label>
    <label className={styles.choice}>
      <input type="checkbox" required checked={accepted} onChange={e => setAccepted(e.target.checked)} />
      <span>{result.statement}</span>
    </label>
    {error && <p role="alert">{error}</p>}
    <button type="submit" className="action-link" disabled={pending}>{pending ? "Confirmando…" : "Registrar confirmación"}</button>
  </form>;
}
