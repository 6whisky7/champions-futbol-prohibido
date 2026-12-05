const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
type Destination = "calendario" | "resultados" | "clasificacion" | "eliminatorias" | "equipo";
export type MatchNavigation = { desde?: string; jornada?: string; equipo?: string; ronda?: string; fase?: string; vista?: string; dia?: string };

export function adminMatchControlHref(event: string, match: string) {
  return "/admin/partidos/" + match + "?" + new URLSearchParams({ evento: event });
}

export function adminKnockoutCalendarHref(event: string, round: number, match?: string) {
  const query = new URLSearchParams({ evento: event, fase: "eliminatoria", ronda: String(round) });
  if (match) query.set("partido", match);
  return "/admin/calendario?" + query + (match ? "#partido-" + match : "");
}

export function matchHref(event: string, match: string, from: Destination, context: Omit<MatchNavigation, "desde"> = {}) {
  const params = new URLSearchParams({ desde: from });
  for (const [key, value] of Object.entries(context)) if (value) params.set(key, value);
  return "/eventos/" + event + "/partidos/" + match + "?" + params.toString();
}

export function matchReturn(event: string, context: MatchNavigation, knockout: boolean, leagueRound?: string) {
  const base = "/eventos/" + event;
  const query = new URLSearchParams();
  const team = context.equipo && uuid.test(context.equipo) ? context.equipo : null;
  if (context.desde === "equipo" && team) return { href: base + "/equipos/" + team, label: "Volver al equipo" };
  const destination = context.desde === "resultados" ? "resultados" : context.desde === "clasificacion" ? "clasificacion"
    : context.desde === "calendario" ? "calendario" : knockout || context.desde === "eliminatorias" ? "eliminatorias" : "calendario";
  const fromLeague = destination === "calendario" || (destination === "resultados" && !knockout);
  const round = context.jornada && /^[1-8]$/.test(context.jornada) ? context.jornada : leagueRound;
  if (fromLeague && round) query.set("jornada", round);
  if (fromLeague && team) query.set("equipo", team);
  if (knockout && destination === "resultados") query.set("fase", "eliminatoria");
  if (knockout && destination === "calendario") query.set("fase", "eliminatoria");
  if (destination === "calendario" && context.vista && ["fecha", "proximos", "finalizados"].includes(context.vista)) {
    query.set("vista", context.vista);
    if (context.vista === "fecha" && context.dia && /^\d{4}-\d{2}-\d{2}$/.test(context.dia)) query.set("dia", context.dia);
  }
  if (knockout && context.ronda && /^[0-6]$/.test(context.ronda)) query.set("ronda", context.ronda);
  return {
    href: base + "/" + destination + (query.size ? "?" + query.toString() : ""),
    label: { calendario: round ? "Volver a la jornada " + round : "Volver al calendario", resultados: "Volver a resultados",
      clasificacion: "Volver a la clasificación", eliminatorias: "Volver al cuadro" }[destination],
  };
}
