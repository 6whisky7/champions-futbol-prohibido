"use client";
import { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { RegistrationUsernameHelp } from "./registration-username-help";
import { crestCategories, crests } from "@/lib/crests";
import {Lookup} from "./astra-lookup";
import {accountsEnabled} from "@/lib/astra";
import { submitApplication } from "@/app/eventos/actions";
import { teamContactNoticeVersion, teamContactStatement } from "@/lib/team-contact-notice";
import type { ApplicationPayload, Member } from "@/lib/applications";
import { defaultRoster, memberRole, stateLabels, type RosterSettings } from "@/lib/applications";
import { validateApplication, usernameError, usernameSuggestion, validReceipt, uncertainMessage, type ApplicationIssue, type ApplicationReceipt } from "@/lib/application-validation";
import styles from "./registration-wizard.module.css";
const steps = ["Equipo", "Jugadores", "Requisitos y revisión"];
const issueStep = (id: string) => ["team-name", "crest", "captain"].includes(id) ? 0 : id.endsWith("-confirmation") ? 2 : 1;

export function ApplicationForm({
  eventId,
  reserved,
  initial,
  initialCrest = '',
  onSave,
  defaultWaiting = false,
  privacyVersion = null,
  roster = defaultRoster,
  forceWaiting = false,
}: {
  eventId: string;
  defaultWaiting?: boolean;
  privacyVersion?: string | null;
  reserved: string[];
  roster?: RosterSettings;
  forceWaiting?: boolean;
  initial?: ApplicationPayload;
  initialCrest?: string;
  onSave?: (p: ApplicationPayload) => Promise<string>;
}) {
  const [p, setP] = useState<ApplicationPayload>(
    initial ?? {
      name: "",
      crest: initialCrest,
      captain: "0",
      members: Array.from({ length: roster.starters }, () => ({ roblox: "", tiktok: "" })),
    },
  );
  const [key] = useState(() => crypto.randomUUID());
  const [step, setStep] = useState(0);
  const review = step === 2;
  const [league, setLeague] = useState("");
  const [crestLimit, setCrestLimit] = useState(8);
  const filteredCrests = league ? crests.filter((crest) => crest.league === league) : crests;
  const maxMembers = Math.min(roster.roster_max, roster.starters + roster.substitutes);
  const [waiting, setWaiting] = useState(defaultWaiting);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  const [contactAccepted, setContactAccepted] = useState(false);
  const [requirementsAccepted, setRequirementsAccepted] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [serverIssues, setServerIssues] = useState<ApplicationIssue[]>([]);
  const [uncertain, setUncertain] = useState(false);
  const sending = useRef(false);
  const serverError = useRef<HTMLDivElement>(null);
  const options = { strictSpaces: !onSave, waiting, roster, reserved: onSave ? [] : reserved,
    confirmations: onSave ? undefined : { requirements: requirementsAccepted, privacy: privacyAccepted } };
  const issues = validateApplication(p, options);
  const visibleIssues = [...issues.filter(issue => attempted || touched[issue.field]),
    ...serverIssues.filter(issue => !issues.some(local => local.field === issue.field))];
  const visibleStepIssues = visibleIssues.filter(issue => issueStep(issue.field) === step);
  const issueFor = (id: string) => visibleIssues.find(issue => issue.field === id);
  const describedBy = (id: string, hint?: string) => [hint, issueFor(id) ? `${id}-error` : undefined].filter(Boolean).join(" ") || undefined;
  const mark = (id: string) => { setTouched(value => ({ ...value, [id]: true })); setServerIssues([]); setError(""); };
  function focusField(id: string) {
    requestAnimationFrame(() => {
      const input = document.getElementById(id);
      input?.focus({ preventScroll: true });
      input?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    });
  }
  function go(next: number, target = "registration-step") {
    setStep(next);
    focusField(target);
  }
  function feedback(id: string) {
    const issue = issueFor(id);
    return issue ? <p id={`${id}-error`} className="application-field-error"><AlertCircle size={18} aria-hidden="true" />{issue.message}</p> : null;
  }
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<ApplicationReceipt>();
  const selectedCrest = crests.find((crest) => crest.id === p.crest);
  function field(k: "name" | "crest" | "captain", v: string) {
    mark(k === "name" ? "team-name" : k);
    if (k === "captain") setContactAccepted(false);
    setP((value) => ({ ...value, [k]: v }));
  }
  function memberField(index: number, key: keyof Member, value: string) {
    mark(key === "number" ? `player-number-${index}` : `${key}-${index}`);
    if (key !== "number") setContactAccepted(false);
    setTouched(previous => ({ ...previous, [`confirm-${key}-${index}`]: false }));

    setP((previous) => ({
      ...previous,
      members: previous.members.map((member, i) => i === index ? { ...member, [key]: value } : member),
    }));
  }
  async function send() {
    if (sending.current) return;
    sending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (onSave) {
        const outcome = await onSave(p);
        if (outcome === "Guardado.") setNotice(outcome);
        else setError(outcome);
      } else {
        const r = await submitApplication(eventId, p, key, waiting, privacyVersion ? {
          version: privacyVersion, accepted: privacyAccepted, requirements: requirementsAccepted,
          contactVersion: contactAccepted ? teamContactNoticeVersion : undefined,
        } : undefined);
        if (r.error) {
          setError(r.error); setUncertain(!!r.uncertain);
          setServerIssues(r.issues ?? []);
          if (r.issues?.length) go(issueStep(r.issues[0].field), r.issues[0].field);
          else requestAnimationFrame(() => serverError.current?.focus());
        } else if (validReceipt(r.result)) { setResult(r.result); setUncertain(false); focusField("application-result"); }
        else { setError(uncertainMessage); setUncertain(true); requestAnimationFrame(() => serverError.current?.focus()); }
      }
    } catch {
      setError(onSave ? "No se pudo confirmar la corrección. Conservamos tus datos; revisa el estado antes de repetirla." : uncertainMessage);
      if (!onSave) setUncertain(true);
      requestAnimationFrame(() => serverError.current?.focus());
    } finally {
      setBusy(false);
      sending.current = false;
    }
  }
  if (result)
    return (
      <section className="registration-lock" role="status">
        <h2 id="application-result" tabIndex={-1}>
          {result.state === "waiting"
            ? "Solicitud en lista de espera"
            : result.state === "pending" ? "Solicitud recibida: pendiente de revisión" : "Solicitud registrada: " + stateLabels[result.state]}
        </h2>
        <p className="application-reference">Referencia: {result.id}</p>
        <p>Guarda esta referencia para consultar al organizador.</p>
        {result.secret&&<p style={{overflowWrap:"anywhere"}}>Guarda tu clave privada para <a href="/mi-cuenta#comprobante">consultar o sustituir plazas</a>. <code>{result.secret}</code></p>}
        {result.expires_at && (
          <p>
            Vence:{" "}
            {new Date(result.expires_at).toLocaleString("es-CR", {
              timeZone: "America/Costa_Rica",
            })}{" "}
            · Costa Rica.
          </p>
        )}
        <p>
          {result.state === "waiting"
            ? "La espera no reserva plaza, escudo ni jugadores."
            : result.state === "pending" ? "El capitán debe escribir a @whiskyzc desde el TikTok declarado antes del vencimiento indicado. El equipo queda pendiente de aprobación." : "Este es el estado que confirmó el servidor para tu solicitud. Consulta al organizador si necesitas más información."}
        </p>
      </section>
    );
  return (
    <form
      noValidate
      aria-busy={busy}
      className={"event-form application-form " + styles.wizard}
      onSubmit={(e) => {
        e.preventDefault();
        if (busy || uncertain) return;
        const first = issues.find((item) => review || issueStep(item.field) === step);
        if (first) { setAttempted(true); go(issueStep(first.field), first.field); return; }
        if (review) void send();
        else go(step + 1);
      }}
    >
      <div className={styles.progress}>
        <p>Paso {step + 1} de 3</p>
        <progress value={step + 1} max={3} aria-label="Progreso de inscripción" />
        <ol aria-label="Pasos">
          {steps.map((label, i) => <li key={label} aria-current={step === i ? "step" : undefined}>{label}</li>)}
        </ol>
      </div>
      <h3 id="registration-step" tabIndex={-1}>{steps[step]}</h3>
      {visibleStepIssues.length > 1 && <div className="application-error-summary" role="alert">
        <p>Revisa estos {visibleStepIssues.length} campos</p>
        <ul>{visibleStepIssues.map(issue => <li key={issue.field}><button type="button" onClick={() => focusField(issue.field)}>{issue.label}: {issue.message}</button></li>)}</ul>
      </div>}
      {step === 0 && <fieldset disabled={busy || uncertain}>
        <legend className="sr-only">Identidad del equipo</legend>
        <label htmlFor="team-name">Nombre del equipo</label>
        <input
          id="team-name"
          aria-invalid={!!issueFor("team-name")}
          aria-describedby={describedBy("team-name")}
          required
          minLength={3}
          maxLength={60}
          value={p.name}
          onChange={(e) => field("name", e.target.value)}
        />
        {feedback("team-name")}
        {!onSave && <label className={styles.waiting}>
          <input type="checkbox" checked={waiting} disabled={forceWaiting} onChange={(e) => {
            setWaiting(e.target.checked);
            if (!e.target.checked && reserved.includes(p.crest)) field("crest", "");
          }} /> Enviar a lista de espera, sin reservas
        </label>}
        <fieldset className={styles.crestChoice} aria-describedby={describedBy("crest", "crest-help")}>
          <legend id="crest" tabIndex={-1}>Escudo</legend>
          <p id="crest-help">{onSave ? "Las reservas se comprueban al guardar." : "Selecciona un escudo. Puedes explorar el catálogo sin reservarlo."}</p>
          {feedback("crest")}
          {selectedCrest && <div className={styles.selection} aria-live="polite">
            <Image src={"/escudos-mini/" + selectedCrest.id + ".png"} alt="" width={92} height={92} unoptimized />
            <div><strong>{selectedCrest.club}</strong><p>Escudo seleccionado</p></div>
          </div>}
          <label htmlFor="crest-country">Filtrar escudos por liga</label>
          <select id="crest-country" value={league} onChange={(e) => { setLeague(e.target.value); setCrestLimit(8); }}>
            <option value="">Todas las ligas</option>
            {crestCategories.map((category) => <option key={category}>{category}</option>)}
          </select>
          <div className={styles.crests}>
            {filteredCrests.slice(0, crestLimit).map((c) => {
              const occupied = !onSave && reserved.includes(c.id);
              return <label key={c.id} className={styles.crest}>
                <input type="radio" name="crest" value={c.id} checked={p.crest === c.id}
                  disabled={occupied && !waiting} onChange={() => field("crest", c.id)} />
                <Image src={"/escudos-mini/" + c.id + ".png"} width={52} height={52} alt="" loading="lazy" unoptimized />
                <span>{c.club}</span><small>{onSave ? c.league : occupied ? "Ocupado" : "Disponible"}</small>
              </label>;
            })}
          </div>
          {filteredCrests.length > crestLimit && <button className="trophy-button" type="button" onClick={() => setCrestLimit(crestLimit + 12)}>Mostrar más escudos</button>}
        </fieldset>
        <p>El escudo se reserva al guardar una solicitud con plaza.</p>
        <label htmlFor="captain">Capitán</label>
        <select
          id="captain"
          aria-invalid={!!issueFor("captain")} aria-describedby={describedBy("captain")}
          value={p.captain}
          onChange={(e) => field("captain", e.target.value)}
        >
          {p.members.slice(0, roster.starters).map((m, i) => (
            <option key={i} value={i}>
              Titular {i + 1}
              {m.roblox ? ` · ${m.label??m.roblox}` : ""}
            </option>
          ))}
        </select>
        {feedback("captain")}
      </fieldset>}
      {step === 1 && <fieldset disabled={busy || uncertain} id="roster-members" tabIndex={-1}>
        <legend>Plantilla</legend>
        <p>
          Registra {roster.starters} titulares{maxMembers > roster.starters && " y hasta " + (maxMembers - roster.starters) + " suplentes"}. Para empezar el partido se requieren {roster.min_start}.
        </p>
        {feedback("roster-members")}
        {p.members.map((m, i) => (
          <div className="member-fields" key={i}>
            <h3>{memberRole(i, roster)}</h3>
            {accountsEnabled&&!onSave&&<Lookup disabled={busy||uncertain} selected={m.label} onPick={(ref,label)=>{
 setContactAccepted(false);setServerIssues([]);setError("")
 const marker=ref?"cfp_"+ref.replaceAll("-","").slice(0,14):""
 setP(before=>({...before,members:before.members.map((x,j)=>i===j?{roblox:marker,tiktok:marker,number:x.number,binding:ref,label}:x)}))
 }}/>}
 {(!m.binding||onSave)&&(["roblox", "tiktok"] as const).map((k) => (
              <div key={k}>
                <label htmlFor={`${k}-${i}`}>
                  {k === "roblox"
                    ? "Usuario de Roblox"
                    : "Usuario de TikTok (privado)"}
                </label>
                <input
                  id={`${k}-${i}`}
                  required
                  maxLength={80}
                  autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  placeholder={k === "roblox" ? "Jugador_10" : "@jugador.10"}
                  aria-invalid={!!issueFor(`${k}-${i}`)}
                  aria-describedby={describedBy(`${k}-${i}`, `${k}-${i}-help`)}
                  value={m[k]}
                  onChange={(e) => memberField(i, k, e.target.value)}
                />
                <p className="application-field-help" id={`${k}-${i}-help`}>{k === "roblox" ? "Identificador del perfil, con o sin @. De 3 a 20 letras, números o guion bajo." : "Identificador del perfil, con o sin @. De 2 a 24 letras, números, puntos o guiones bajos."}</p>
                <RegistrationUsernameHelp platform={k} />
                {feedback(`${k}-${i}`)}
                {touched[`${k}-${i}`] && m[k] && !usernameError(m[k], k, !onSave) && !issueFor(`${k}-${i}`) && <p className="application-format-ok"><CheckCircle2 size={16} aria-hidden="true" />Formato válido; no verifica la cuenta.</p>}
                {issueFor(`${k}-${i}`) && usernameSuggestion(m[k], k) && <div className="application-suggestion">
                  <p>Sin los espacios: <strong>{usernameSuggestion(m[k], k)}</strong>. No hemos comprobado que esa cuenta exista.</p>
                  <label><input type="checkbox" checked={!!touched[`confirm-${k}-${i}`]} onChange={e => setTouched(previous => ({ ...previous, [`confirm-${k}-${i}`]: e.target.checked }))} />He comprobado que este usuario corresponde a la cuenta del integrante.</label>
                  <button className="trophy-button" type="button" disabled={!touched[`confirm-${k}-${i}`]} onClick={() => {
                    const suggestion = usernameSuggestion(m[k], k);
                    if (suggestion) { memberField(i, k, suggestion); setTouched(previous => ({ ...previous, [`confirm-${k}-${i}`]: false })); focusField(`${k}-${i}`); }
                  }}>Usar sugerencia</button>
                </div>}
              </div>
            ))}
            <div className="player-number">
              <label htmlFor={"player-number-" + i}>Número del jugador (opcional)</label>
              <input id={"player-number-" + i} inputMode="numeric" placeholder="01–99"
                pattern="0[1-9]|[1-9][0-9]" maxLength={8} value={m.number ?? ""}
                aria-invalid={!!issueFor(`player-number-${i}`)} aria-describedby={describedBy(`player-number-${i}`, "player-number-help")} onChange={(e) => memberField(i, "number", e.target.value)} />
              {feedback(`player-number-${i}`)}
            </div>
          </div>
        ))}
        <p id="player-number-help">Del 01 al 99. Puede repetirse entre jugadores y queda privado.</p>
        <div className="admin-tabs">
          {p.members.length < maxMembers && <button className="trophy-button" type="button" onClick={() => {
            setContactAccepted(false);
            setP((before) => ({...before, members: [...before.members, { roblox: "", tiktok: "" }]}));
            focusField("roblox-" + p.members.length);
          }}>Añadir suplente</button>}
          {p.members.length > roster.starters && <button className="trophy-button" type="button" onClick={() => {
            setContactAccepted(false);
            setP((before) => ({...before, members: before.members.slice(0, -1)}));
          }}>Quitar último suplente</button>}
        </div>
      </fieldset>}
      {review && !onSave && (
        <fieldset disabled={busy || uncertain}>
          <legend>Antes de enviar</legend>
          <p>
            Cada integrante debe seguir a @whiskyzc, estar en{" "}
            <a
              href="https://tiktok.me/group/ZSgLCxnLr/"
              target="_blank"
              rel="noreferrer"
            >
              La Chapizza
            </a>{" "}
            y tener aceptada la amistad con SOYWHYSKY en Roblox.
          </p>
          <label className={issueFor("requirements-confirmation") ? "application-confirmation-invalid" : undefined}>
            <input id="requirements-confirmation" type="checkbox" required checked={requirementsAccepted} aria-invalid={!!issueFor("requirements-confirmation")} aria-describedby={describedBy("requirements-confirmation")} onChange={e => { setRequirementsAccepted(e.target.checked); mark("requirements-confirmation"); }} /> He revisado la plantilla, los requisitos y la publicación de los nombres de Roblox.
          </label>
          {feedback("requirements-confirmation")}
          <p>Si quieres apoyar el torneo, puedes seguir a <strong>Whisky ZC</strong> en Kick. Es voluntario.</p>
        </fieldset>
      )}
      {review && (
        <section className="registration-lock">
          <h2 id="application-review" tabIndex={-1}>{onSave ? "Revisa la corrección" : "Revisa tu solicitud"}</h2>
          <div className={styles.selection}>{selectedCrest && <Image src={"/escudos-mini/" + selectedCrest.id + ".png"} alt="" width={64} height={64} unoptimized />}<strong>{p.name}{selectedCrest && " · " + selectedCrest.club}</strong></div>
          <ul>
            {p.members.map((m, i) => (
              <li key={i}>
                {m.binding?m.label+" · Datos vinculados":m.roblox+" · TikTok: "+m.tiktok}
                {String(i) === p.captain ? " · Capitán" : ""}
                {" · " + memberRole(i, roster)}
                {m.number && " · Nº " + m.number}
              </li>
            ))}
          </ul>
          {!onSave && <p>Todavía no has enviado los datos. {waiting ? "Lista de espera sin reservas." : "La solicitud quedará pendiente de confirmación y revisión."}</p>}
        </section>
      )}
      {review && !onSave && <section className="registration-lock">
        <p>Whisky usa estos datos para organizar el torneo. Equipo, escudo y Roblox pueden publicarse. El número del jugador y los perfiles de TikTok sin autorización quedan privados. <a href="/privacidad" target="_blank" rel="noopener noreferrer">Aviso de privacidad</a>.</p>
        {privacyVersion ? <label className={issueFor("privacy-confirmation") ? "application-confirmation-invalid" : undefined}><input id="privacy-confirmation" type="checkbox" disabled={busy || uncertain} checked={privacyAccepted} aria-invalid={!!issueFor("privacy-confirmation")} aria-describedby={describedBy("privacy-confirmation")} onChange={e=> { setPrivacyAccepted(e.target.checked); mark("privacy-confirmation"); }} required /> He leído el aviso de privacidad presentado (versión {privacyVersion}).</label> : <p>Falta completar el aviso definitivo y el procedimiento de autorización de los integrantes y menores. El envío todavía no está habilitado.</p>}
        {feedback("privacy-confirmation")}
      </section>}
      {review && !onSave && privacyVersion && !p.members.some(x=>x.binding) && <fieldset className="registration-lock">
        <legend>Autorización de contacto del equipo</legend>
        <label className={styles.contactDeclaration}>
          <input type="checkbox" checked={contactAccepted} disabled={busy || uncertain}
            aria-describedby="team-contact-explanation" onChange={e => setContactAccepted(e.target.checked)} />
          <span>{teamContactStatement}</span>
        </label>
        <p id="team-contact-explanation">Es opcional. Solo se podrán mostrar enlaces confirmados del capitán y los titulares. Cada integrante puede pedir que retiren su enlace.</p>
      </fieldset>}
      <p role="status">{notice}</p>
      {error && <div className="application-error-summary" role="alert" tabIndex={-1} ref={serverError}><p><AlertCircle size={20} aria-hidden="true" />{error}</p></div>}
      {uncertain && <button className="action-link" type="button" disabled={busy} onClick={() => void send()}>{busy ? "Comprobando…" : "Comprobar este mismo envío"}</button>}
      <div className={styles.actions}>
        {step > 0 && !uncertain && <button className="trophy-button" type="button" disabled={busy} onClick={() => go(step - 1)}>Anterior</button>}
        {!uncertain && <button className="action-link" type="submit" disabled={busy || (review && !onSave && !privacyVersion)}>
          {busy && <LoaderCircle className="application-spinner" size={20} aria-hidden="true" />}
          {busy ? onSave ? "Guardando…" : "Enviando solicitud…" : review ? onSave ? "Guardar corrección" : "Enviar solicitud" : "Siguiente"}
        </button>}
      </div>
    </form>
  );
}
