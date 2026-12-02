"use client";

import { useEffect, useId, useRef, useState } from "react";
import { editTeam } from "@/app/admin/solicitudes/actions";
import { validateApplication } from "@/lib/application-validation";
import { memberRole, type Member, type RosterSettings } from "@/lib/applications";
import type { EditableRoster } from "@/lib/match-lineups";
import { notifyTeamUpdate } from "./team-update";

const empty = (): Member => ({ roblox: "", tiktok: "", number: "" });
export type RosterDraftState = { dirty: boolean; saving: boolean };
type DraftRow = { key: number; member: Member; origin: number | null; replacing?: Member };

export function TeamRosterEditor({ eventId, team, roster, matchId, onSaved, onDraftState }: {
  eventId: string; team: EditableRoster; roster: RosterSettings; matchId?: string; onSaved: () => void; onDraftState?: (state: RosterDraftState) => void;
}) {
  const prefix = useId();
  const [original] = useState(team);
  const [rows, setRows] = useState<DraftRow[]>(() => team.payload.members.map((member, index) => ({ key: index, member, origin: index })));
  const [captain, setCaptain] = useState(Number(team.payload.captain));
  const [starter, setStarter] = useState("");
  const [substitute, setSubstitute] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [issueField, setIssueField] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const next = useRef(rows.length);
  const request = useRef<string | undefined>(undefined);
  const running = useRef(false);
  const replacements = rows.flatMap((row) => row.replacing ? [row.replacing.roblox] : []);
  const maximum = Math.min(roster.roster_max, roster.starters + roster.substitutes);
  const previous = original.payload.members;
  const dirty = Boolean(note.trim()) || captain !== Number(original.payload.captain) || rows.length !== previous.length
    || rows.some(({ origin, member }, index) => {
      const saved = previous[index];
      return origin !== index || !saved || member.roblox.trim() !== saved.roblox.trim()
        || member.tiktok.trim() !== saved.tiktok.trim() || (member.number ?? "") !== (saved.number ?? "");
    });
  useEffect(() => { onDraftState?.({ dirty, saving: busy }); }, [onDraftState, dirty, busy]);
  useEffect(() => () => { onDraftState?.({ dirty: false, saving: false }); }, [onDraftState]);

  function change(nextRows: DraftRow[]) {
    request.current = undefined;
    setIssueField(undefined);
    setMessage("");
    setRows(nextRows);
  }
  function field(index: number, key: keyof Member, value: string) {
    change(rows.map((row, i) => i === index ? { ...row, member: { ...row.member, [key]: value } } : row));
  }
  function exchange() {
    const from = Number(starter), to = Number(substitute);
    if (rows[from].key === captain) {
      setMessage("Elige otro capitán titular antes de pasar al actual a suplente.");
      return;
    }
    const moved = [...rows];
    [moved[from], moved[to]] = [moved[to], moved[from]];
    change(moved);
    setStarter("");
    setSubstitute("");
  }
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    const captainIndex = rows.findIndex(({ key }) => key === captain);
    const members = rows.map((row) => row.member);
    const issues = validateApplication({ ...original.payload, members, captain: String(captainIndex) }, { strictSpaces: false, roster });
    if (issues.length) {
      setMessage(issues[0].message);
      setIssueField(issues[0].field);
      return;
    }
    if (replacements.length && !confirmed) {
      setMessage("Confirma a quién sustituye el nuevo integrante.");
      return;
    }
    const key = request.current ?? crypto.randomUUID();
    request.current = key;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await editTeam(eventId, original.id, {
        members, origins: rows.map((row) => row.origin), captain: captainIndex,
      }, original.review_version, key, matchId, note);
      if (result === "Guardado.") {
        notifyTeamUpdate(eventId);
        onSaved();
        return;
      }
      setMessage(result);
    } catch {
      setMessage("Se perdió la respuesta. Puedes volver a guardar con la misma referencia.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <form className="team-roster-editor" onSubmit={(event) => void save(event)} noValidate>
    <h3>Editar plantilla · {original.payload.name}</h3>
    <p className="admin-note">Los cambios se guardan en la ficha del equipo y se reflejan en sus próximos partidos. Las cuentas nuevas quedan por revisar.</p>
    {team.review_version !== original.review_version && <p role="status">El equipo cambió en otra ventana. Cierra y vuelve a abrir el editor para ver la versión nueva.</p>}
    <fieldset disabled={busy} className="roster-editor-controls">
      <legend>Integrantes</legend>
      <label htmlFor={prefix + "captain"}>Capitán titular</label>
      <select id={prefix + "captain"} value={captain} onChange={(event) => {
        request.current = undefined;
        setCaptain(Number(event.target.value));
      }}>
        {rows.slice(0, roster.starters).map((row, i) => <option key={row.key} value={row.key}>{row.member.roblox || memberRole(i, roster)}</option>)}
      </select>
      {rows.length > roster.starters && <div className="roster-swap">
        <label>Titular a intercambiar<select value={starter} onChange={(event) => setStarter(event.target.value)}>
          <option value="">Elige titular</option>
          {rows.slice(0, roster.starters).map((row, i) => <option key={row.key} value={i}>{row.member.roblox || memberRole(i, roster)}</option>)}
        </select></label>
        <label>Suplente a intercambiar<select value={substitute} onChange={(event) => setSubstitute(event.target.value)}>
          <option value="">Elige suplente</option>
          {rows.slice(roster.starters).map((row, i) => <option key={row.key} value={i + roster.starters}>{row.member.roblox || memberRole(i + roster.starters, roster)}</option>)}
        </select></label>
        <button className="trophy-button" type="button" disabled={starter === "" || substitute === ""} onClick={exchange}>Intercambiar puestos</button>
      </div>}
      <div className="roster-editor-players">
        {rows.map((row, i) => <fieldset key={row.key}>
          <legend>{memberRole(i, roster)}{row.key === captain ? " · Capitán" : ""}</legend>
          {row.replacing && <p className="admin-note">Sustituye a <strong>{row.replacing.roblox}</strong>.</p>}
          <div className="roster-editor-fields">
            <label>Usuario de Roblox<input aria-invalid={issueField === "roblox-" + i || undefined} autoComplete="off" maxLength={40} value={row.member.roblox} onChange={(event) => field(i, "roblox", event.target.value)} /></label>
            <label>Usuario de TikTok<input aria-invalid={issueField === "tiktok-" + i || undefined} autoComplete="off" maxLength={48} value={row.member.tiktok} onChange={(event) => field(i, "tiktok", event.target.value)} /></label>
            <label>Número opcional<input inputMode="numeric" maxLength={2} value={row.member.number ?? ""} onChange={(event) => field(i, "number", event.target.value)} /></label>
          </div>
          <div className="roster-player-actions">
            {row.replacing ? <button type="button" className="trophy-button" onClick={() => {
              const previous = original.payload.members.indexOf(row.replacing!);
              change(rows.map((value, index) => index === i ? { key: row.key, origin: previous, member: row.replacing! } : value));
              setConfirmed(false);
            }}>Deshacer reemplazo</button> : row.origin !== null && <button type="button" className="trophy-button"
              aria-label={"Reemplazar jugador " + original.payload.members[row.origin].roblox}
              onClick={() => {
                change(rows.map((value, index) => index === i ? { ...row, replacing: original.payload.members[row.origin!], origin: null, member: empty() } : value));
                setConfirmed(false);
              }}>Reemplazar jugador</button>}
            {i >= roster.starters && <button type="button" className="trophy-button" onClick={() => {
              change(rows.filter(({ key }) => key !== row.key));
              setSubstitute("");
            }}>Retirar suplente</button>}
          </div>
        </fieldset>)}
      </div>
      {rows.length < maximum && <button className="trophy-button" type="button" onClick={() => {
        change([...rows, { key: next.current++, member: empty(), origin: null }]);
      }}>Añadir suplente</button>}
      {replacements.length > 0 && <label className="roster-replacement-confirm">
        <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
        Confirmo el reemplazo de {replacements.join(", ")}.
      </label>}
      <label htmlFor={prefix + "reason"}>Nota privada (opcional)</label>
      <textarea id={prefix + "reason"} name="reason" maxLength={1000} value={note} onChange={(event) => { request.current = undefined; setNote(event.target.value); }} />
    </fieldset>
    {message && <p role="alert">{message}</p>}
    <button type="submit" className="action-link" disabled={busy}>{busy ? "Guardando…" : "Guardar plantilla"}</button>
  </form>;
}
