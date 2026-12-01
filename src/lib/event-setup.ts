import { eventFormats, localDate, type EventFormat, type TournamentEvent } from "./events";

export const eventCapacityLimit = 48;
export const defaultScheduleGap = 15;
export const eventSetupSteps = [
  "Información general", "Equipos y cupo", "Plantillas", "Reglas de partido",
  "Formato", "Liguilla y horarios", "Revisión final",
] as const;

export const matchOptions = [
  { key: "last_chance", label: "Última oportunidad", help: "Permite continuar si al terminar el tiempo un equipo pierde por un gol." },
  { key: "friendly_fire", label: "Fuego amigo", help: "Ajuste de la sala para las interacciones con compañeros." },
  { key: "own_goals", label: "Goles propios", help: "Ajuste de la sala para los goles en propia puerta." },
  { key: "goalkeeper_damage", label: "Daño al portero", help: "Ajuste de la sala para el daño al portero." },
  { key: "items", label: "Objetos", help: "Disponibilidad de objetos en la sala." },
] as const;

export type MatchOption = typeof matchOptions[number]["key"];
type PlannedRules = Record<MatchOption, boolean | null>;
export type EventSetup = {
  version: 1;
  starters: number;
  substitutes: number;
  min_start: number;
  roster_max: number;
  duration: number;
  mercy: boolean;
  mercy_margin: number | null;
  extra_time: boolean;
  golden_goal: boolean;
  planned: PlannedRules;
  league_mode: "reduced" | "round_robin";
  rivals: number | null;
  first_match_at: string | null;
  interval_minutes: number;
  rooms?: number;
  parallel_matches?: number;
  setup_minutes?: number;
  timezone: "America/Costa_Rica";
};

export const legacySetup: EventSetup = {
  version: 1,
  starters: 3, substitutes: 1, min_start: 2, roster_max: 4,
  duration: 5, mercy: true, mercy_margin: 4, extra_time: true, golden_goal: true,
  planned: { last_chance: null, friendly_fire: null, own_goals: null, goalkeeper_damage: null, items: null },
  league_mode: "reduced", rivals: null, first_match_at: null,
  interval_minutes: defaultScheduleGap, timezone: "America/Costa_Rica",
};

export const setupFields = [
  ["name", "description", "starts_at", "ends_at", "status", "is_test", "registration_status", "review_hours"],
  ["capacity"],
  ["starters", "substitutes", "min_start", "roster_max"],
  ["duration", "mercy", "mercy_margin", "extra_time", "golden_goal", ...matchOptions.map(({ key }) => key)],
  ["format", "eliminate_after_league"],
  ["league_mode", "rivals", "first_match_at", "interval_minutes", "rooms", "parallel_matches", "setup_minutes"],
] as const;

export type SetupValues = Record<string, string>;
export type SetupIssue = { step: number; field: string; message: string };
export const enabled = (value: string) => value === "yes";
const flag = (value: boolean) => value ? "yes" : "no";
const integer = (text: string, min: number, max = 2147483647) =>
  /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;

export function eventSetupValues(event?: TournamentEvent, config = legacySetup): SetupValues {
  return {
    name: event?.name ?? "", description: event?.description ?? "",
    starts_at: localDate(event?.starts_at), ends_at: localDate(event?.ends_at),
    status: event?.status ?? "draft", is_test: flag(event?.is_test === true),
    registration_status: event?.registration_status ?? "closed", review_hours: String(event?.review_hours ?? 48),
    capacity: String(event?.capacity ?? 8), format: event?.format ?? "quarters",
    eliminate_after_league: flag(event?.eliminate_after_league !== false),
    starters: String(config.starters), substitutes: String(config.substitutes),
    min_start: String(config.min_start), roster_max: String(config.roster_max),
    duration: String(config.duration), mercy: flag(config.mercy),
    mercy_margin: String(config.mercy_margin ?? ""), extra_time: flag(config.extra_time), golden_goal: flag(config.golden_goal),
    ...Object.fromEntries(matchOptions.map(({ key }) => [key, config.planned[key] === null ? "" : flag(config.planned[key])])),
    league_mode: config.league_mode, rivals: String(config.rivals ?? ""),
    first_match_at: localDate(config.first_match_at), interval_minutes: String(config.interval_minutes),
    rooms: String(config.rooms ?? 1), parallel_matches: String(config.parallel_matches ?? 1), setup_minutes: String(config.setup_minutes ?? 0),
  };
}

export function costaRicaInstant(raw: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw) || raw.startsWith("0000")) return null;
  const value = new Date(raw + ":00-06:00");
  if (!Number.isFinite(value.getTime())) return null;
  const iso = value.toISOString();
  return localDate(iso) === raw ? iso : null;
}

export function tournamentProjection(values: SetupValues, participants = Number(values.capacity)) {
  const format = eventFormats[values.format as EventFormat] ?? eventFormats.quarters;
  const qualified = format.qualified;
  const rounds = values.league_mode === "round_robin" ? participants - 1 : Number(values.rivals || format.opponents);
  const valid = Number.isInteger(participants) && participants >= 2 && participants % 2 === 0
    && Number.isInteger(rounds) && rounds >= 1 && rounds < participants;
  return {
    participants, qualified, eliminated: participants >= qualified ? participants - qualified : null,
    short: Math.max(qualified - participants, 0), rounds: valid ? rounds : null,
    perRound: valid ? participants / 2 : null, matches: valid ? participants * rounds / 2 : null,
    knockoutMatches: qualified - 1,
  };
}

export function validateEventSetup(values: SetupValues, previousCapacity?: number): SetupIssue[] {
  const issues: SetupIssue[] = [];
  const add = (step: number, field: string, message: string) => issues.push({ step, field, message });
  const format = Object.hasOwn(eventFormats, values.format) ? eventFormats[values.format as EventFormat] : undefined;
  const cap = Number(values.capacity);
  const limit = Math.max(eventCapacityLimit, previousCapacity ?? 0);
  const start = costaRicaInstant(values.starts_at);
  const end = costaRicaInstant(values.ends_at);
  if (values.name.length < 3 || values.name.length > 100) add(0, "name", "Escribe un nombre de 3 a 100 caracteres.");
  if (values.description.length > 5000) add(0, "description", "Usa hasta 5000 caracteres.");
  if (!start) add(0, "starts_at", "Indica una fecha y hora válidas en Costa Rica.");
  if (values.ends_at && (!end || (start && end < start))) add(0, "ends_at", "El final debe ser igual o posterior al inicio.");
  if (!["draft", "published"].includes(values.status)) add(0, "status", "Elige borrador o publicado.");
  if (!["yes", "no"].includes(values.is_test)) add(0, "is_test", "Elige un evento oficial o de prueba.");
  if (!["closed", "open"].includes(values.registration_status) || (values.registration_status === "open" && values.status !== "published")) add(0, "registration_status", "Para abrir las inscripciones, primero publica el evento.");
  if (!integer(values.review_hours, 1, 720)) add(0, "review_hours", "Indica de 1 a 720 horas.");
  if (!Number.isSafeInteger(cap) || !integer(values.capacity, 8, limit) || (cap > eventCapacityLimit && cap !== previousCapacity)) {
    add(1, "capacity", `Indica un cupo entre 8 y ${eventCapacityLimit}. Cada equipo necesita un escudo exclusivo.`);
  } else if (cap % 2) {
    const options = [cap - 1, cap + 1].filter((n) => n >= (format?.minimum ?? 8) && n <= eventCapacityLimit);
    add(1, "capacity", `Este torneo requiere una cantidad par de equipos para jugar sin descansos. ${options.length ? "Puedes usar " + options.join(" o ") + "." : "El formato elegido necesita al menos " + (format?.minimum ?? 8) + " equipos."}`);
  }

  const countFields = [["starters", 1], ["substitutes", 0], ["min_start", 1], ["roster_max", 1]] as const;
  for (const [field, minimum] of countFields) {
    if (!integer(values[field], minimum)) add(2, field, minimum ? "Indica un número entero positivo." : "Indica cero o un número entero positivo.");
  }
  if (Number(values.roster_max) > 50) add(2, "roster_max", "El registro admite hasta 50 integrantes.");
  if (Number(values.min_start) > Number(values.starters)) add(2, "min_start", "El mínimo para iniciar no puede superar a los titulares.");
  if (Number(values.starters) + Number(values.substitutes) > Number(values.roster_max)) add(2, "roster_max", "El máximo debe cubrir a titulares y suplentes.");
  if (!integer(values.duration, 1)) add(3, "duration", "Indica minutos enteros mayores que cero.");
  for (const field of ["mercy", "extra_time", "golden_goal"]) {
    if (!["yes", "no"].includes(values[field])) add(3, field, "Elige si quieres activar esta regla.");
  }
  for (const { key } of matchOptions) {
    if (!["", "yes", "no"].includes(values[key])) add(3, key, "Elige un estado válido.");
  }
  if (enabled(values.mercy) && !integer(values.mercy_margin, 1)) add(3, "mercy_margin", "Indica una diferencia de goles entera y positiva.");
  if (!enabled(values.extra_time) || !enabled(values.golden_goal)) add(3, "golden_goal", "El formato requiere prórroga con gol de oro para resolver el empate. Elige ambas opciones.");
  if (!format) add(4, "format", "Elige un formato válido.");
  else if (cap < format.minimum) add(4, "format", `Faltan ${format.minimum - cap} plazas. Amplía el cupo a ${format.minimum} o elige un formato con menos clasificados.`);
  if (!["yes", "no"].includes(values.eliminate_after_league)) add(4, "eliminate_after_league", "Elige cómo continúa la competición.");
  else if (format && !enabled(values.eliminate_after_league) && cap !== format.qualified) add(4, "eliminate_after_league", `Para que todos avancen, fija el cupo en ${format.qualified}. Si el cupo es mayor, permite eliminar equipos en liguilla.`);

  if (!["round_robin", "reduced"].includes(values.league_mode)) add(5, "league_mode", "Elige un tipo de liguilla.");
  if (values.league_mode === "reduced" && values.rivals && !integer(values.rivals, 1, cap - 1)) add(5, "rivals", "Cada equipo debe tener entre 1 rival y el cupo menos 1.");
  if (!integer(values.interval_minutes, 1, 180)) add(5, "interval_minutes", "Indica de 1 a 180 minutos entre inicios.");
  if (!integer(values.rooms, 1, 24)) add(5, "rooms", "Indica de 1 a 24 salas.");
  if (!integer(values.parallel_matches, 1, Number(values.rooms))) add(5, "parallel_matches", "Los partidos simultáneos deben estar entre 1 y el número de salas.");
  if (!integer(values.setup_minutes, 0, 180)) add(5, "setup_minutes", "Indica de 0 a 180 minutos de preparación.");
  const firstMatch = costaRicaInstant(values.first_match_at);
  if (values.first_match_at && (!firstMatch || (start && firstMatch < start) || (end && firstMatch > end))) add(5, "first_match_at", "La primera jornada debe estar dentro de las fechas del evento.");

  return issues;
}

export function plannedSetupIssues(values: SetupValues): SetupIssue[] {
  const issues: SetupIssue[] = [];
  if (!enabled(values.mercy) || Number(values.mercy_margin) !== 4) {
    issues.push({ step: 3, field: "mercy", message: "La competición admite misericordia por diferencia de 4. Otro umbral se guarda como propuesta de borrador." });
  }
  if (matchOptions.some(({ key }) => key !== "last_chance" && values[key] !== "")) {
    issues.push({ step: 3, field: "friendly_fire", message: "Los ajustes adicionales de sala se pueden guardar como propuesta. Déjalos sin definir para publicar con las reglas vigentes." });
  }
  return issues;
}

export function parseEventSetup(values: SetupValues): EventSetup {
  return {
    version: 1,
    starters: Number(values.starters), substitutes: Number(values.substitutes),
    min_start: Number(values.min_start), roster_max: Number(values.roster_max),
    duration: Number(values.duration), mercy: enabled(values.mercy),
    mercy_margin: enabled(values.mercy) ? Number(values.mercy_margin) : null,
    extra_time: enabled(values.extra_time), golden_goal: enabled(values.golden_goal),
    planned: Object.fromEntries(matchOptions.map(({ key }) => [key, values[key] === "" ? null : enabled(values[key])])) as PlannedRules,
    league_mode: values.league_mode as EventSetup["league_mode"],
    rivals: values.league_mode === "reduced" && values.rivals ? Number(values.rivals) : null,
    first_match_at: costaRicaInstant(values.first_match_at),
    interval_minutes: Number(values.interval_minutes), timezone: "America/Costa_Rica",
    ...(values.rooms !== "1" || values.parallel_matches !== "1" || values.setup_minutes !== "0"
      ? { rooms: Number(values.rooms), parallel_matches: Number(values.parallel_matches), setup_minutes: Number(values.setup_minutes) } : {}),
  };
}
