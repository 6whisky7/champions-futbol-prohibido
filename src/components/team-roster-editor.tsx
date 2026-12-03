"use client";

import { useEffect, useId, useRef, useState } from "react";
import { editTeam } from "@/app/admin/solicitudes/actions";
import { canonicalHandle, validateApplication } from "@/lib/application-validation";
import { approvedRosterSettings, memberRole, type Member, type RosterSettings } from "@/lib/applications";
import type { EditableRoster } from "@/lib/match-lineups";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./ui/alert-dialog";
import { notifyTeamUpdate } from "./team-update";

const empty = (): Member => ({ roblox: "", tiktok: "", number: "" });
export type RosterDraftState = { dirty: boolean; saving: boolean };
type DraftRow = { key: number; member: Member; origin: number | null; replacing?: Member };

export function TeamRosterEditor({ eventId, team, roster, matchId, approved = Boolean(matchId), onSaved, onDraftState }: {
  eventId: string; team: EditableRoster; roster: RosterSettings; matchId?: string; approved?: boolean; onSaved: (reviewPending: boolean, verified: boolean) => void; onDraftState?: (state: RosterDraftState) => void;
}) {
  const prefix = useId();
  const [original] = useState(team);
  const [rows, setRows] = useState<DraftRow[]>(() => team.payload.members.map((member, index) => ({ key: index, member, origin: index })));
  const [captain, setCaptain] = useState(Number(team.payload.captain));
  const [starter, setStarter] = useState("");
  const [substitute, setSubstitute] = useState("");
  const [review, setReview] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(0);
  const [message, setMessage] = useState("");
  const [issueField, setIssueField] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const next = useRef(rows.length);
  const request = useRef<{ key: string; verified: boolean } | undefined>(undefined);
  const running = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const reviewTrigger = useRef<HTMLButtonElement>(null);
  const limits = approved ? approvedRosterSettings(roster) : roster;
  const maximum = Math.min(limits.roster_max, limits.starters + limits.substitutes);
  const previous = original.payload.members;
  const captainIndex = rows.findIndex(({ key }) => key === captain);
  const changes = rows.map(({ member, origin }) => {
    const saved = origin === null ? undefined : previous[origin];
    return {
      roblox: canonicalHandle(member.roblox) !== canonicalHandle(saved?.roblox ?? ""),
      tiktok: canonicalHandle(member.tiktok) !== canonicalHandle(saved?.tiktok ?? ""),
    };
  });
  const captainChanged = rows[captainIndex]?.origin !== Number(original.payload.captain) || changes[captainIndex]?.tiktok;
  const needsReview = captainChanged || changes.some(({ roblox, tiktok }) => roblox || tiktok);
  const retained = new Set(rows.map(({ origin }) => origin));
  const departures = previous.filter((_, index) => !retained.has(index));
  const dirty = captain !== Number(original.payload.captain) || rows.length !== previous.length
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
  function openReview() {
    const members = rows.map((row) => row.member);
    const issues = validateApplication({ ...original.payload, members, captain: String(captainIndex) }, {
      strictSpaces: false, roster: limits,
    });
    if (issues.length) {
      const issue = issues[0];
      setMessage(issue.message);
      setIssueField(issue.field);
      const index = Number(issue.field.split("-").at(-1));
      if (rows[index]) setExpanded(rows[index].key);
      requestAnimationFrame(() => form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
      return;
    }
    setReview(true);
  }

  async function save(verified: boolean) {
    if (running.current || (!uncertain && team.review_version !== original.review_version)) return;
    const members = rows.map((row) => row.member);
    const command = request.current ?? { key: crypto.randomUUID(), verified };
    request.current = command;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      const result = await editTeam(eventId, original.id, {
        members, origins: rows.map((row) => row.origin), captain: captainIndex,
      }, original.review_version, command.key, command.verified, matchId);
      if (result.reviewPending !== undefined) {
        notifyTeamUpdate(eventId);
        onSaved(result.reviewPending, command.verified);
        return;
      }
      setUncertain(result.error.startsWith("No se pudo confirmar"));
      if (!result.error.startsWith("No se pudo confirmar")) request.current = undefined;
      setMessage(result.error);
    } catch {
      setUncertain(true);
      setMessage("Se perdió la respuesta. Reintenta el mismo guardado para comprobar el resultado.");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return <><form ref={form} className="team-roster-editor" data-match-editor={matchId ? "true" : undefined}
    onSubmit={(event) => { event.preventDefault(); openReview(); }} noValidate>
    <h3>Editar plantilla · {original.payload.name}</h3>
    <p className="admin-note">Hasta {maximum - roster.starters} suplentes. Los cambios se reflejan en los próximos partidos habilitados.</p>
    {!uncertain && team.review_version !== original.review_version && <p role="status">El equipo cambió en otra ventana. Cierra y vuelve a abrir el editor para ver la versión nueva.</p>}
    <fieldset disabled={busy || uncertain} className="roster-editor-controls">
      <legend>Integrantes</legend>
      <label htmlFor={prefix + "captain"}>Capitán titular</label>
      <select id={prefix + "captain"} value={captain} onChange={(event) => {
        request.current = undefined;
        setCaptain(Number(event.target.value));
      }}>
        {rows.slice(0, roster.starters).map((row, i) => <option key={row.key} value={row.key}>{row.member.roblox || memberRole(i, roster)}</option>)}
      </select>
      {rows.length > roster.starters && <div className="roster-swap">
        <div><label htmlFor={prefix + "starter"}>Titular a intercambiar</label><select id={prefix + "starter"} value={starter} onChange={(event) => setStarter(event.target.value)}>
          <option value="">Elige titular</option>
          {rows.slice(0, roster.starters).map((row, i) => <option key={row.key} value={i}>{row.member.roblox || memberRole(i, roster)}</option>)}
        </select></div>
        <div><label htmlFor={prefix + "substitute"}>Suplente a intercambiar</label><select id={prefix + "substitute"} value={substitute} onChange={(event) => setSubstitute(event.target.value)}>
          <option value="">Elige suplente</option>
          {rows.slice(roster.starters).map((row, i) => <option key={row.key} value={i + roster.starters}>{row.member.roblox || memberRole(i + roster.starters, roster)}</option>)}
        </select></div>
        <button className="trophy-button" type="button" disabled={starter === "" || substitute === ""} onClick={exchange}>{matchId ? "Intercambiar titular y suplente" : "Intercambiar puestos"}</button>
      </div>}
      <div className="roster-editor-players">
        {rows.map((row, i) => <fieldset key={row.key}>
          <legend>{memberRole(i, roster)}{row.key === captain ? " · Capitán" : ""}</legend>
          {matchId && <button type="button" className="roster-player-toggle trophy-button"
            aria-expanded={expanded === row.key} onClick={() => setExpanded(expanded === row.key ? null : row.key)}>
            {row.member.roblox || "Cuenta nueva"} <span>{expanded === row.key ? "Ocultar campos" : "Editar cuentas"}</span>
          </button>}
          {(!matchId || expanded === row.key) && <div className="roster-player-detail">
          {row.replacing && <p className="admin-note">Sustituye a <strong>{row.replacing.roblox}</strong>.</p>}
          <div className="roster-editor-fields">
            <label>Usuario de Roblox<input aria-invalid={issueField === "roblox-" + i || undefined} autoComplete="off" maxLength={40} value={row.member.roblox} onChange={(event) => field(i, "roblox", event.target.value)} /></label>
            <label>Usuario de TikTok<input aria-invalid={issueField === "tiktok-" + i || undefined} autoComplete="off" maxLength={48} value={row.member.tiktok} onChange={(event) => field(i, "tiktok", event.target.value)} /></label>
            <label>Número opcional<input aria-invalid={issueField === "player-number-" + i || undefined} inputMode="numeric" maxLength={2} value={row.member.number ?? ""} onChange={(event) => field(i, "number", event.target.value)} /></label>
          </div>
          <div className="roster-player-actions">
            {row.replacing ? <button type="button" className="trophy-button" onClick={() => {
              const previous = original.payload.members.indexOf(row.replacing!);
              change(rows.map((value, index) => index === i ? { key: row.key, origin: previous, member: row.replacing! } : value));
            }}>Deshacer reemplazo</button> : row.origin !== null && <button type="button" className="trophy-button"
              aria-label={"Reemplazar jugador " + original.payload.members[row.origin].roblox}
              onClick={() => {
                change(rows.map((value, index) => index === i ? { ...row, replacing: original.payload.members[row.origin!], origin: null, member: empty() } : value));
              }}>Reemplazar jugador</button>}
            {i >= roster.starters && <button type="button" className="trophy-button" onClick={() => {
              change(rows.filter(({ key }) => key !== row.key));
              setSubstitute("");
            }}>Retirar suplente</button>}
          </div>
          </div>}
        </fieldset>)}
      </div>
      {rows.length < maximum && <button className="trophy-button" type="button" onClick={() => {
        const key = next.current++;
        change([...rows, { key, member: empty(), origin: null }]);
        setExpanded(key);
      }}>Añadir suplente</button>}
    </fieldset>
    {message && <p role="alert">{message}</p>}
    {uncertain ? <button type="button" className="action-link" disabled={busy} onClick={() => void save(false)}>
      {busy ? "Comprobando…" : "Reintentar el mismo guardado"}
    </button> : <button ref={reviewTrigger} type="submit" className="action-link" disabled={busy || !dirty || team.review_version !== original.review_version}>
      {busy ? "Guardando…" : "Revisar cambios"}
    </button>}
  </form>
  <AlertDialog open={review} onOpenChange={setReview}>
    <AlertDialogContent finalFocus={reviewTrigger}
      className="max-h-[calc(100dvh-1rem)] overflow-y-auto sm:data-[size=default]:max-w-2xl">
      <AlertDialogHeader>
        <AlertDialogTitle>Revisar cambios</AlertDialogTitle>
        <AlertDialogDescription>{original.payload.name} · {needsReview
          ? "Confirma solo si comprobaste todos los requisitos indicados. Las verificaciones independientes se conservan."
          : "Se conservan las verificaciones de las cuentas vigentes."}</AlertDialogDescription>
      </AlertDialogHeader>
      {departures.length > 0 && <p>Salen de la plantilla: {departures.map(({ roblox }) => roblox).join(", ")}.</p>}
      <ul className="roster-confirmation">
        {rows.map((row, i) => {
          const { roblox, tiktok } = changes[i];
          const moved = row.origin !== null && row.origin !== i;
          const confirmsCaptain = i === captainIndex && captainChanged;
          const numberChanged = row.origin !== null && (row.member.number ?? "") !== (previous[row.origin].number ?? "");
          if (!roblox && !tiktok && !moved && !confirmsCaptain && !numberChanged) return null;
          return <li key={row.key}>
            <strong>{memberRole(i, roster)} · {row.member.roblox}{i === captainIndex ? " · Capitán" : ""}</strong>
            {moved && <span>Antes: {memberRole(row.origin!, roster).toLowerCase()}.</span>}
            {roblox && <span>Roblox: comprobar amistad con WhiskyZC.</span>}
            {tiktok && <span>TikTok @{canonicalHandle(row.member.tiktok)}: comprobar seguimiento y La Chapizza.</span>}
            {confirmsCaptain && <span>Capitán: comprobar la confirmación desde @{canonicalHandle(row.member.tiktok)}.</span>}
            {numberChanged && <span>{row.member.number ? "Dorsal " + row.member.number : "Sin dorsal"}.</span>}
          </li>;
        })}
      </ul>
      <AlertDialogFooter className="flex-wrap">
        <AlertDialogCancel>Cancelar</AlertDialogCancel>
        {needsReview && <AlertDialogAction variant="outline" disabled={busy || team.review_version !== original.review_version}
          onClick={() => { setReview(false); void save(false); }}>Guardar con verificaciones pendientes</AlertDialogAction>}
        <AlertDialogAction disabled={busy || team.review_version !== original.review_version}
          onClick={() => { setReview(false); void save(Boolean(needsReview)); }}>
          {needsReview ? "Confirmar y guardar · Ya verifiqué" : "Confirmar y guardar"}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
  </>;
}
