"use client";

import { useRef, useState, type FormEvent } from "react";
import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { TeamIdentity } from "./team-identity";
import { LeagueRankingGrid } from "./league-table";
import { ProjectedBracket } from "./projected-bracket";
import { unresolved } from "@/lib/public-matches";
import type { League, LeagueRow } from "@/lib/league/types";

type Scenario = { id: string; hg: number; ag: number };
type Saved = { revision: number; table: LeagueRow[]; scenarios: Scenario[] };

export function LeagueSimulator({ data, eventId }: { data: League; eventId: string }) {
  const [selected, setSelected] = useState("");
  const [home, setHome] = useState("");
  const [away, setAway] = useState("");
  const [saved, setSaved] = useState<Saved>();
  const [compare, setCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const requestPending = useRef(false);
  const teams = new Map(data.teams.map((team) => [team.id, team]));
  const games = new Map(data.matches.map((match) => [match.id, match]));
  const pending = data.matches.filter((match) => unresolved(match.kind));
  const options = new Map(pending.map((match) => [match.id, match]));
  const base = data.confirmed_table ?? data.table;
  const stale = Boolean(saved && saved.revision !== data.revision);
  const usable = saved && !stale ? saved : undefined;
  const eventLabel = (id: string) => {
    const match = games.get(id);
    return match ? (teams.get(match.home)?.name ?? "Por definir") + " vs. " +
      (teams.get(match.away)?.name ?? "Por definir") : "Partido pendiente";
  };
  function matchTeams(match: League["matches"][number], middle: React.ReactNode) {
    const local = teams.get(match.home), visitor = teams.get(match.away);
    return <span className="scenario-matchup">
      <TeamIdentity name={local?.name ?? "Por definir"} crest={local?.crest} />
      {middle}
      <TeamIdentity name={visitor?.name ?? "Por definir"} crest={visitor?.crest} />
    </span>;
  }
  function pick(value: string | null) {
    const id = value ?? "", score = scores.get(id);
    setSelected(id);
    setHome(score ? String(score.hg) : "");
    setAway(score ? String(score.ag) : "");
  }
  async function apply(scenarios: Scenario[]) {
    if (requestPending.current) return;
    requestPending.current = true;
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/competicion/" + eventId + "/simular", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revision: data.revision, scenarios }),
      });
      const result = await response.json() as { table?: LeagueRow[]; revision?: number; error?: string };
      if (!response.ok || !result.table || result.revision !== data.revision) {
        setMessage(result.error ?? "La simulación no pudo calcularse. Revisa el escenario y vuelve a intentarlo.");
        return;
      }
      setSaved({ revision: data.revision, table: result.table, scenarios });
      setCompare(false);
      setMessage(scenarios.length === 1 ? "1 partido simulado." : scenarios.length + " partidos simulados.");
    } catch {
      setMessage("Sin conexión. Se conserva el último escenario válido.");
    } finally {
      requestPending.current = false;
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!options.has(selected) || home === "" || away === "") return;
    const hg = Number(home), ag = Number(away);
    if (hg === ag) {
      setMessage("Un empate al terminar el tiempo exige gol de oro. Indica el resultado después del gol decisivo.");
      return;
    }
    if (data.margin !== null && Math.abs(hg - ag) > (data.margin ?? 4)) {
      setMessage("La diferencia máxima de esta edición es de " + (data.margin ?? 4) + " goles.");
      return;
    }
    void apply([...(usable?.scenarios ?? []).filter((game) => game.id !== selected), { id: selected, hg, ag }]);
  }
  const simulated = !compare && usable?.scenarios.length ? usable : undefined;
  const scores = new Map(usable?.scenarios.map((game) => [game.id, game]));
  const chosen = options.get(selected);
  const versus = <span className="scenario-vs">VS</span>;
  const scenarioLeague = { ...data, live_count: 0, table: simulated?.table ?? base,
    matches: data.matches.map((match) => {
      const score = simulated && scores.get(match.id);
      return score ? { ...match, kind: "sport", hg: score.hg, ag: score.ag } : match;
    }) };
  return <section className="event-simulation" aria-label="Simular resultados">
    <h3>Simulación · no oficial</h3>
    <p>Parte de los resultados confirmados. Tus marcadores duran mientras esta vista está abierta.</p>
    {stale && <div role="status">
      <p>Cambió la competición. Actualiza la base para conservar solo los partidos que siguen pendientes.</p>
      <Button type="button" disabled={busy} onClick={() => void apply(saved?.scenarios.filter((game) => options.has(game.id)) ?? [])}>Actualizar la base</Button>
    </div>}
    <form className="event-simulation-form" onSubmit={submit}>
      <div>
        <label id="scenario-match-label" htmlFor="scenario-match">Partido pendiente</label>
        <Select.Root value={chosen?.id ?? null} onValueChange={pick} required modal={false}>
          <Select.Trigger id="scenario-match" aria-labelledby="scenario-match-label" className="scenario-picker">
            <Select.Value placeholder="Elige un partido">
              {chosen ? <><span className="scenario-round">J{chosen.round}</span>{matchTeams(chosen, versus)}</> : "Elige un partido"}
            </Select.Value>
            <Select.Icon><ChevronDown size={18} aria-hidden="true" /></Select.Icon>
          </Select.Trigger>
          <Select.Positioner className="scenario-picker-positioner" sideOffset={7} align="start" alignItemWithTrigger={false}>
            <Select.Popup className="scenario-picker-popup">
              <Select.List>
                <Select.Group>
                  {pending.map((match) => <Select.Item key={match.id} value={match.id} className="scenario-picker-item"
                    label={"Jornada " + match.round + " · " + eventLabel(match.id)}>
                    <Select.ItemText className="scenario-picker-text">
                      <span className="scenario-round">J{match.round}</span>{matchTeams(match, versus)}
                    </Select.ItemText>
                    <Select.ItemIndicator className="scenario-picker-check"><Check size={16} aria-hidden="true" /></Select.ItemIndicator>
                  </Select.Item>)}
                </Select.Group>
              </Select.List>
            </Select.Popup>
          </Select.Positioner>
        </Select.Root>
      </div>
      <div><label htmlFor="scenario-home">Goles local</label><Input id="scenario-home" type="number" inputMode="numeric" min={0} max={2147483647} step={1} value={home} onChange={(event) => setHome(event.target.value)} required /></div>
      <div><label htmlFor="scenario-away">Goles visitante</label><Input id="scenario-away" type="number" inputMode="numeric" min={0} max={2147483647} step={1} value={away} onChange={(event) => setAway(event.target.value)} required /></div>
      <Button type="submit" disabled={!chosen || busy || stale}>{busy ? "Calculando…" : "Añadir al escenario"}</Button>
    </form>
    <p aria-live="polite">{message}</p>
    {usable?.scenarios.length ? <>
      <h4>Partidos del escenario</h4>
      <ul className="event-scenario-scores" aria-label="Marcadores hipotéticos">{usable.scenarios.map((game) => {
        const match = games.get(game.id);
        if (!match) return null;
        return <li key={game.id}>
          <div className="scenario-card-heading">
            <span className="scenario-round">J{match.round}</span>
            <span className="scenario-flag">Simulado</span>
            <Button variant="outline" type="button" disabled={busy} aria-label={"Quitar " + eventLabel(game.id)}
              onClick={() => void apply(usable.scenarios.filter((item) => item.id !== game.id))}>Quitar</Button>
          </div>
          {matchTeams(match, <strong className="scenario-score">{game.hg}<span aria-hidden="true">–</span><span className="sr-only"> a </span>{game.ag}</strong>)}
        </li>;
      })}</ul>
      <div className="event-ranking-controls" role="group" aria-label="Comparar tablas">
        <Button variant={!compare ? "secondary" : "outline"} aria-pressed={!compare} onClick={() => setCompare(false)}>Tabla simulada</Button>
        <Button variant={compare ? "secondary" : "outline"} aria-pressed={compare} onClick={() => setCompare(true)}>Tabla confirmada</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => { setSaved(undefined); pick(null); setMessage("Escenario restablecido."); }}>Restablecer</Button>
      </div>
    </> : null}
    <LeagueRankingGrid data={scenarioLeague} baseline={simulated ? base : undefined} />
    {simulated && <details className="event-scenario-bracket"><summary>Ver cruces simulados</summary><ProjectedBracket league={scenarioLeague} scenario /></details>}
  </section>;
}
