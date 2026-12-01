"use client";
import { useActionState, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { saveEvent } from "@/app/admin/actions";
import { eventFormats, eventStatusTerminal, type EventFormat, type TournamentEvent } from "@/lib/events";
import {
  enabled, eventCapacityLimit, eventSetupSteps, eventSetupValues, matchOptions,
  plannedSetupIssues, setupFields, tournamentProjection, validateEventSetup, type EventSetup, type SetupIssue,
} from "@/lib/event-setup";
import { Button } from "./ui/button";
import styles from "./event-form.module.css";

type State = { message: string; issues?: SetupIssue[] };
type Props = {
  event?: TournamentEvent;
  config?: EventSetup;
  approved?: number;
  competitionLocked?: boolean;
  registrationAllowed?: boolean;
  rosterLocked?: boolean;
};

async function persistEvent(state: State, form: FormData): Promise<State> {
  try {
    return await saveEvent(state, form);
  } catch (error) {
    if (error instanceof TypeError) return { message: "Se cortó la conexión. Conservamos los campos. Comprueba el listado si estabas creando un evento." };
    throw error;
  }
}

const sectionHelp = [
  "Define la edición y cuándo se disputará.", "El cupo es el máximo de equipos que puedes admitir.",
  "Define quién puede inscribirse y cuántos jugadores deben presentarse.",
  "Revisa las reglas del partido y los ajustes de sala disponibles como propuesta.",
  "El formato fija cuántos equipos avanzan y dónde comienza el cuadro.",
  "Elige cuántos rivales tendrá cada equipo y prepara el horario de referencia.",
  "Comprueba qué se guardará y qué opciones necesitan trabajo adicional para publicarse.",
];

function dateLabel(value: string) {
  return value ? value.replace("T", " · ") + " (Costa Rica)" : "Sin definir";
}
const yesNo = (value: string) => enabled(value) ? "Sí" : "No";
const onOff = (value: string) => enabled(value) ? "Activada" : "Desactivada";

export function EventForm({ event, config, approved, competitionLocked = false, registrationAllowed = false, rosterLocked = false }: Props) {
  const [state, action, pending] = useActionState(persistEvent, { message: "" });
  const [values, setValues] = useState(() => eventSetupValues(event, config));
  const [step, setStep] = useState(0);
  const [furthest, setFurthest] = useState(0);
  const [attempted, setAttempted] = useState<number[]>([]);
  const heading = useRef<HTMLHeadingElement>(null);
  const terminal = event ? eventStatusTerminal(event.status) : false;
  const clean = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]));
  const issues = terminal ? [] : validateEventSetup(clean, event?.capacity);
  const advanced = plannedSetupIssues(clean);
  const blocking = values.status === "published" ? [...issues, ...advanced] : issues;
  const currentIssues = attempted.includes(step) ? blocking.filter((issue) => issue.step === step) : [];
  const projection = tournamentProjection(values);
  const actual = approved !== undefined ? tournamentProjection(values, approved) : null;
  const format = eventFormats[values.format as EventFormat] ?? eventFormats.quarters;
  const publicLabel = values.status === "published" ? "Publicado" : values.status === "draft" ? "Borrador privado" : values.status === "finished" ? "Finalizado" : "Cancelado";
  const typeLabel = event?.is_test === null ? "Edición anterior" : enabled(values.is_test) ? "Ensayo privado" : "Oficial";

  function jump(next: number, field?: string) {
    setStep(next);
    setFurthest(Math.max(furthest, next));
    requestAnimationFrame(() => {
      const target = field && document.getElementById("setup-" + field);
      (target || heading.current)?.focus();
    });
  }

  function advance() {
    const first = issues.find((issue) => issue.step === step);
    if (!first) return jump(step + 1);
    setAttempted([...new Set([...attempted, step])]);
    requestAnimationFrame(() => document.getElementById("setup-" + first.field)?.focus());
  }

  function report(issue: SetupIssue) {
    setAttempted([...new Set([...attempted, issue.step])]);
    jump(issue.step, issue.field);
  }

  const isLocked = (key: string) => pending || terminal ||
    ((competitionLocked || rosterLocked || event?.registration_status === "open") && (
      (setupFields[2] as readonly string[]).includes(key) ||
      (competitionLocked && ((setupFields[3] as readonly string[]).includes(key) ||
        ["capacity", "format", "eliminate_after_league", "league_mode", "rivals", "status"].includes(key)))
    ));
  const errorFor = (key: string) => currentIssues.find((issue) => issue.field === key)?.message;
  function bind(key: string, help?: ReactNode) {
    const id = "setup-" + key;
    return {
      id, value: values[key], disabled: isLocked(key), "aria-invalid": errorFor(key) ? true : undefined,
      "aria-describedby": [help ? id + "-help" : "", errorFor(key) ? id + "-error" : ""].filter(Boolean).join(" ") || undefined,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        const newValue = e.currentTarget.value;
        setValues((before) => ({ ...before, [key]: newValue, ...(key === "status" && newValue === "draft" ? { registration_status: "closed" } : {}) }));
      },
    };
  }
  function wrap(key: string, label: string, control: ReactNode, help?: ReactNode) {
    return <div className={styles.field}>
      <label htmlFor={"setup-" + key}>{label}</label>
      {control}
      {help && <small id={"setup-" + key + "-help"}>{help}</small>}
      {errorFor(key) && <small className={styles.error} id={"setup-" + key + "-error"}>{errorFor(key)}</small>}
    </div>;
  }
  function input(key: string, label: string, attrs: React.InputHTMLAttributes<HTMLInputElement> = {}, help?: ReactNode) {
    return wrap(key, label, <input {...attrs} {...bind(key, help)} />, help);
  }
  function select(key: string, label: string, options: [string, string][], help?: ReactNode) {
    return wrap(key, label, <select {...bind(key, help)}>
      {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
    </select>, help);
  }
  function rule(key: string, label: string, description: string, planned = false) {
    const id = "setup-" + key;
    return <div className={styles.rule} key={key}>
      <div>
        <label htmlFor={id}>{label}</label>
        <small id={id + "-help"}>{description}</small>
        {errorFor(key) && <small className={styles.error}>{errorFor(key)}</small>}
      </div>
      <div className={styles.ruleControls}>
        <label className={styles.switch}>
          <input id={id} type="checkbox" role="switch" aria-label={label} aria-describedby={id + "-help"}
            disabled={isLocked(key)} checked={enabled(values[key])}
            onChange={(e) => { const checked = e.currentTarget.checked; setValues((before) => ({ ...before, [key]: checked ? "yes" : "no" })); }} />
          <span aria-hidden="true" />
        </label>
        <small>{planned && values[key] === "" ? "Sin definir" : onOff(values[key])}</small>
        {planned && values[key] !== "" && !isLocked(key) &&
          <button type="button" className={styles.textButton} onClick={() => setValues((before) => ({ ...before, [key]: "" }))}>Dejar sin definir</button>}
      </div>
    </div>;
  }

  const summary: [string, [string, ReactNode][]][] = [
    [eventSetupSteps[0], [
      ["Nombre", clean.name || "Sin nombre"], ["Descripción", clean.description || "Sin descripción"],
      ["Inicio", dateLabel(values.starts_at)], ["Final previsto", dateLabel(values.ends_at)],
      ["Visibilidad", publicLabel], ["Tipo", typeLabel], ["Inscripciones", values.registration_status === "open" ? "Abiertas" : "Cerradas"],
      ["Plazo de revisión", values.review_hours + " h"],
    ]],
    [eventSetupSteps[1], [
      ["Cupo máximo", values.capacity], ["Participantes previstos", projection.participants],
      ["Aprobados actualmente", approved ?? "Todavía no hay inscripciones"],
    ]],
    [eventSetupSteps[2], [
      ["Titulares", values.starters], ["Suplentes", values.substitutes], ["Mínimo para iniciar", values.min_start], ["Máximo inscrito", values.roster_max],
    ]],
    [eventSetupSteps[3], [
      ["Duración", values.duration + " min"], ["Misericordia", enabled(values.mercy) ? "Diferencia de " + values.mercy_margin + " goles" : "Desactivada"],
      ["Prórroga", onOff(values.extra_time)], ["Gol de oro", onOff(values.golden_goal)],
      ...matchOptions.map(({ label, key }): [string, string] => [label, values[key] === "" ? "Sin definir" : onOff(values[key]) + (key === "last_chance" ? "" : " · propuesta")]),
    ]],
    [eventSetupSteps[4], [
      ["Formato", format.label], ["Primera ronda", values.format === "repechage" ? "Repesca · 8 cruces" : format.label],
      ["Clasificados previstos", projection.qualified], ["Eliminados previstos", projection.eliminated ?? "Cupo insuficiente"],
      ["Permite eliminar en liguilla", yesNo(values.eliminate_after_league)], ["Partidos del cuadro", projection.knockoutMatches],
    ]],
    [eventSetupSteps[5], [
      ["Modalidad", values.league_mode === "round_robin" ? "Todos contra todos" : "Liguilla reducida"],
      ["Jornadas previstas", projection.rounds ?? "Sin cálculo"], ["Partidos por jornada", projection.perRound ?? "Sin cálculo"],
      ["Partidos por equipo", projection.rounds ?? "Sin cálculo"], ["Partidos de liguilla", projection.matches ?? "Sin cálculo"],
      ["Primer partido de referencia", dateLabel(values.first_match_at)], ["Intervalo de referencia", values.interval_minutes + " min"],
      ["Salas", values.rooms], ["Partidos simultáneos", values.parallel_matches], ["Preparación", values.setup_minutes + " min"],
      ["Zona horaria", "Costa Rica · UTC−6"],
    ]],
  ];

  return <form action={action} className={styles.wizard} noValidate onReset={(e) => e.preventDefault()}
    onSubmit={(e) => {
      if (step < 6 || terminal || blocking.length) {
        e.preventDefault();
        if (step < 6 && !terminal) advance();
        else if (blocking[0]) report(blocking[0]);
      }
    }}>
    <input type="hidden" name="id" value={event?.id ?? ""} />
    <input type="hidden" name="updated_at" value={event?.updated_at ?? ""} />
    {setupFields.flat().map((key) => <input key={key} type="hidden" name={key} value={values[key]} />)}
    <div className={styles.layout}>
      <nav className={styles.progress} aria-label="Pasos de configuración">
        <span>{terminal ? "Consulta de edición" : "Configuración del torneo"}</span>
        <progress value={step + 1} max={7} aria-label="Progreso del asistente" />
        <ol>
          {eventSetupSteps.map((label, index) => <li key={label}>
            <button type="button" disabled={pending || (!terminal && index > furthest)}
              aria-current={step === index ? "step" : undefined}
              onClick={() => jump(index)}>
              <i aria-hidden="true">{index < step ? <Check size={16} /> : index + 1}</i>
              <span className={styles.stepName}>{label}</span>
            </button>
          </li>)}
        </ol>
      </nav>
      <section className={styles.step} aria-labelledby="wizard-heading">
        <header>
          <p>Paso {step + 1} de 7</p>
          <h2 id="wizard-heading" ref={heading} tabIndex={-1}>{eventSetupSteps[step]}</h2>
          <p>{sectionHelp[step]}</p>
        </header>
        {(terminal || competitionLocked) && <p className={styles.notice}>
          {terminal ? "Esta edición está cerrada. Puedes consultar su configuración." : "La competición ya comenzó. Las reglas deportivas y el formato están fijados. Los horarios de referencia siguen editables."}
        </p>}
        {step === 0 && <>
          {input("name", "Nombre del evento", { maxLength: 100, autoComplete: "off" })}
          {wrap("description", "Descripción", <textarea rows={3} maxLength={5000} {...bind("description")} />)}
          <div className={styles.pair}>
            {input("starts_at", "Inicio · Costa Rica", { type: "datetime-local" })}
            {input("ends_at", "Fin previsto · Costa Rica", { type: "datetime-local" }, "Opcional")}
          </div>
          <div className={styles.pair}>
            {terminal ? <p>Visibilidad: {publicLabel}</p> : select("status", "Visibilidad", [["draft", "Borrador privado"], ["published", "Publicado"]])}
            {event ? <p className={styles.field}>Tipo de evento <strong>{typeLabel}</strong></p> :
              select("is_test", "Tipo de evento", [["no", "Oficial"], ["yes", "Ensayo privado"]], "El tipo queda fijo al crear el evento.")}
          </div>
          <div className={styles.pair}>
            {event && !competitionLocked && (registrationAllowed || event.registration_status === "open") ?
              select("registration_status", "Inscripciones", [["closed", "Cerradas"], ["open", "Abiertas"]], "Cerrar impide nuevos envíos y promociones.") :
              <p className={styles.field}>Inscripciones <strong>Cerradas</strong><small>{event ? "La apertura requiere publicación, permiso de privacidad y una competición sin iniciar." : "Podrás revisarlas después de crear el evento."}</small></p>}
            {input("review_hours", "Plazo de revisión (horas)", { type: "number", min: 1, max: 720 },
              "Solo afecta nuevas reservas. Las solicitudes actuales conservan su vencimiento.")}
          </div>
        </>}
        {step === 1 && <>
          {input("capacity", "Cupo máximo de equipos", { type: "number", min: 8, max: Math.max(eventCapacityLimit, event?.capacity ?? 0), step: 2 },
            "Usa una cantidad par. Hay 48 escudos exclusivos por evento.")}
          <Projection entries={[
            ["Cupo previsto", projection.participants || "—"], ["Aprobados reales", approved ?? "Sin inscripciones"],
            ["Plazas de clasificación", projection.qualified], ["Eliminados previstos", projection.eliminated ?? "Cupo insuficiente"],
          ]} />
          <p className={styles.notice}>El cuadro se prepara con los equipos realmente aprobados y elegibles. El cupo es una proyección.</p>
        </>}
        {step === 2 && <>
          <div className={styles.pair}>
            {input("starters", "Titulares", { type: "number", min: 1 })}
            {input("substitutes", "Suplentes permitidos", { type: "number", min: 0 })}
            {input("min_start", "Mínimo para iniciar", { type: "number", min: 1 })}
            {input("roster_max", "Máximo de inscritos", { type: "number", min: 1 })}
          </div>
          <p className={styles.notice}>La inscripción se adapta a esta plantilla. Hasta 50 integrantes registrados. Comprueba por separado cuántos jugadores admite la sala de Roblox.</p>
        </>}
        {step === 3 && <>
          {input("duration", "Duración (minutos)", { type: "number", min: 1 }, "Se usa para el cronómetro reglamentario y al programar los partidos.")}
          {rule("mercy", "Misericordia", "Termina al alcanzar la ventaja indicada. Se cuentan goles de diferencia.")}
          {enabled(values.mercy) && input("mercy_margin", "Diferencia de goles", { type: "number", min: 1 })}
          {rule("extra_time", "Prórroga", "Continúa cuando termina el tiempo reglamentario y hay empate.")}
          {rule("golden_goal", "Gol de oro", "El siguiente gol decide el partido. Es el criterio disponible para resolver empates.")}
          {rule("last_chance", "Última oportunidad", "Con un gol de diferencia, permite continuar al agotarse el tiempo. Con dos o más, cierra automáticamente.", true)}
          <h3 className={styles.subheading}>Ajustes de sala · propuesta</h3>
          <p className={styles.notice}>Quedan guardados en borrador. La sala y el registro oficial siguen las reglas vigentes.</p>
          {matchOptions.filter(({ key }) => key !== "last_chance").map(({ key, label, help }) => rule(key, label, help, true))}
        </>}
        {step === 4 && <>
          <fieldset className={styles.formats} id="setup-format" tabIndex={-1}>
            <legend>Primera fase eliminatoria</legend>
            {Object.entries(eventFormats).map(([key, entry]) => <label key={key} className={styles.formatCard}>
              <input type="radio" name="format-option" value={key} checked={values.format === key} disabled={isLocked("format")}
                onChange={() => setValues((before) => ({ ...before, format: key }))} />
              <strong>{entry.label}</strong>
              <small>{entry.qualified} clasificados · {key === "repechage" ? "8 directos y 16 a repesca" : (entry.qualified - 1) + " partidos en el cuadro"}</small>
            </label>)}
            {errorFor("format") && <p className={styles.error}>{errorFor("format")}</p>}
          </fieldset>
          {select("eliminate_after_league", "Al terminar la liguilla", [["yes", "Pueden quedar equipos eliminados"], ["no", "Continúan todos los equipos"]])}
          <Projection entries={[["Clasificados", projection.qualified], ["Eliminados previstos", projection.eliminated ?? "Cupo insuficiente"], ["Partidos del cuadro", projection.knockoutMatches]]} />
        </>}
        {step === 5 && <>
          <div className={styles.pair}>
            {select("league_mode", "Tipo de liguilla", [["reduced", "Liguilla reducida"], ["round_robin", "Todos contra todos"]])}
            {values.league_mode === "reduced" && input("rivals", "Rivales por equipo", { type: "number", min: 1, placeholder: String(format.opponents) },
              "Vacío utiliza " + format.opponents + " rivales del formato.")}
            {input("first_match_at", "Primer partido · Costa Rica", { type: "datetime-local" }, "Referencia opcional para preparar la primera jornada.")}
            {input("interval_minutes", "Intervalo entre inicios (min)", { type: "number", min: 1, max: 180 }, "Mínimo entre horas de inicio distintas.")}
            {input("rooms", "Salas disponibles", { type: "number", min: 1, max: 24 })}
            {input("parallel_matches", "Partidos simultáneos", { type: "number", min: 1, max: 24 })}
            {input("setup_minutes", "Preparación entre partidos (min)", { type: "number", min: 0, max: 180 }, "Se suma a los minutos reglamentarios al reservar una sala.")}
          </div>
          <Projection entries={[["Partidos por equipo", projection.rounds ?? "—"], ["Jornadas previstas", projection.rounds ?? "—"],
            ["Partidos por jornada", projection.perRound ?? "—"], ["Total de liguilla", projection.matches ?? "—"]]} />
          {actual && actual.participants > 0 && <p className={styles.notice}>
            Con {actual.participants} aprobados {actual.rounds === null || actual.short ? "todavía falta una combinación compatible para sortear." : `se obtendrían ${actual.rounds} jornadas y ${actual.matches} partidos.`}
          </p>}
        </>}
        {step === 6 && <>
          {blocking.length > 0 ? <div className={styles.warning} role="alert">
            <strong>Corrige estos datos antes de guardar</strong>
            <ul>{blocking.map((issue) => <li key={issue.field + issue.message}>
              <button type="button" className={styles.textButton} onClick={() => report(issue)}>{eventSetupSteps[issue.step]}</button>{". " + issue.message}
            </li>)}</ul>
          </div> : !terminal && <p className={styles.notice}><strong>Configuración válida.</strong> Los datos vuelven a comprobarse al guardar.</p>}
          {values.status === "draft" && advanced.length > 0 && <div className={styles.warning}>
            <strong>Pendiente para publicar</strong>
            <ul>{advanced.map((issue) => <li key={issue.field}>{issue.message}</li>)}</ul>
          </div>}
          {values.registration_status === "closed" && !terminal && <p className={styles.notice}>Las inscripciones quedan cerradas. Para abrirlas se comprueba la política de privacidad vigente.</p>}
          {event && !terminal && competitionLocked && <p>El calendario confirmado y los resultados deportivos se conservan al guardar preferencias administrativas.</p>}
          {event && !terminal && !competitionLocked && <p>Si el formato, los equipos o la cantidad de jornadas cambian, puede ser necesario regenerar el calendario en revisión.</p>}
          <div className={styles.review}>
            {summary.map(([title, lines], index) => <section key={title}>
              <header><h3>{title}</h3><button type="button" className={styles.textButton} onClick={() => jump(index)}>{terminal ? "Ver" : "Editar"}<span className="sr-only"> {title}</span></button></header>
              <dl>{lines.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
            </section>)}
          </div>
        </>}
        {state.message && <div className={styles.warning} role="alert">
          <p>{state.message}</p>
          {state.issues?.map((issue) => <button key={issue.field} type="button" className={styles.textButton} onClick={() => report(issue)}>{issue.message}</button>)}
        </div>}
        <footer className={styles.actions}>
          {step > 0 && <Button type="button" variant="outline" disabled={pending} onClick={() => jump(step - 1)}><ArrowLeft size={18} aria-hidden="true" />Anterior</Button>}
          {step < 6 ? <Button key="next" type="button" onClick={(e) => { e.preventDefault(); advance(); }} disabled={pending}>Siguiente<ArrowRight size={18} aria-hidden="true" /></Button> :
            !terminal && <Button key="save" type="submit" disabled={pending || blocking.length > 0}>
              {pending ? "Guardando…" : event ? "Guardar cambios" : values.status === "draft" ? "Crear borrador" : "Crear y publicar"}
            </Button>}
        </footer>
      </section>
    </div>
  </form>;
}

function Projection({ entries }: { entries: [string, ReactNode][] }) {
  return <dl className={styles.projection} aria-live="polite">
    {entries.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
  </dl>;
}
