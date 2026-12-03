"use client";

import { useEffect, useId, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowDown, ArrowUp, Info } from "lucide-react";
import { Tooltip } from "@base-ui/react/tooltip";
import type { League, LeagueRow } from "@/lib/league/types";
import { classificationZone, unresolved } from "@/lib/public-matches";
import { teamForm } from "@/lib/team-form";
import { TeamIdentity } from "./team-identity";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { rankingExplanation, goalBalance, winRate, percent } from "@/lib/league/tie-explanation";

const Simulator = dynamic(() => import("./league-simulator").then((module) => module.LeagueSimulator));

const headers = [
  ["Pts", "Puntos"], ["PJ", "Partidos jugados"], ["PG", "Partidos ganados"],
  ["PP", "Partidos perdidos"], ["PN", "Partidos nulos"], ["GF", "Goles a favor"],
  ["GC", "Goles en contra"], ["DG", "Diferencia de goles"],
  ["%V", "Porcentaje de victorias"], ["%BG", "Porcentaje de goles marcados del total"],
  ["Racha", "Últimos resultados"],
] as const;

function ColumnHelp({ short, label }: { short: string; label: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <Tooltip.Root open={open} onOpenChange={setOpen} triggerId={id}>
    <Tooltip.Trigger id={id} aria-label={short + " · " + label} className="ranking-help"
      aria-describedby={open ? id + "-help" : undefined}
      delay={180} closeOnClick={false}
      onPointerUp={(event) => {
        if (event.pointerType === "touch") setOpen((shown) => !shown);
      }}>
      {short}
    </Tooltip.Trigger>
    <Tooltip.Portal>
      <Tooltip.Positioner sideOffset={7} className="ranking-tooltip-positioner">
        <Tooltip.Popup id={id + "-help"} role="tooltip" className="ranking-tooltip">
          {label}
          {short === "%BG" && <small>Goles anotados por el equipo entre todos los que anotó y recibió en partidos deportivos.</small>}
        </Tooltip.Popup>
      </Tooltip.Positioner>
    </Tooltip.Portal>
  </Tooltip.Root>;
}

const rate = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 2 });
const dateLabel = new Intl.DateTimeFormat("es-CR", { dateStyle: "long", timeZone: "UTC" });
export function signed(value: number) { return value > 0 ? "+" + value : String(value); }

function TeamDetails({ row, data, eventId }: { row: LeagueRow; data: League; eventId?: string }) {
  const explanation = rankingExplanation(row, data);
  const played = row.sport_played ?? 0;
  return <Dialog>
    <DialogTrigger render={<Button type="button" size="icon-sm" variant="ghost" aria-label={"Criterio y estadísticas de " + row.name} />}>
      <Info aria-hidden="true" />
    </DialogTrigger>
    <DialogContent>
      <DialogHeader>
        <DialogTitle>{row.name}</DialogTitle>
        <DialogDescription>{explanation.text}</DialogDescription>
      </DialogHeader>
      {explanation.match && eventId && <Link href={"/eventos/" + eventId + "/partidos/" + explanation.match.id + "?desde=clasificacion"}>Ver enfrentamiento directo</Link>}
      {explanation.mini.length > 0 && <ul aria-label="Victorias en la minitabla">
        {explanation.mini.map((member) => <li key={member.id}>{member.name} · {member.mini ?? "—"} victorias en la minitabla</li>)}
      </ul>}
      <dl className="event-team-stats">
        <div><dt>Partidos deportivos</dt><dd>{played}</dd></div>
        <div><dt>Resoluciones administrativas</dt><dd>{(row.administrative_games ?? Math.max(0, row.pj - played - row.pn)) + row.pn} · {row.pn} nulos</dd></div>
        <div><dt>GC por partido deportivo</dt><dd>{played ? rate.format((row.sport_gc ?? 0) / played) : "—"}</dd></div>
        <div><dt>Porterías a cero</dt><dd>{percent(played > 0 ? (row.sport_clean ?? 0) / played : null)}</dd></div>
      </dl>
      {row.administrative_gc > 0 && <p>La sanción aporta {row.administrative_gc} GC a la tabla oficial.</p>}
    </DialogContent>
  </Dialog>;
}

function Rules({ data }: { data: League }) {
  return <section className="event-ranking-rules" aria-label="Criterios de desempate">
    <h3>Criterios de desempate</h3>
    {data.ranking_rule === 2 && data.ranking_effective_on && <p>
      Reglamento EV09 · vigente desde el {dateLabel.format(new Date(data.ranking_effective_on + "T12:00:00Z"))}.
      Se aplica a toda la clasificación de esta edición, desde la primera jornada.
    </p>}
    <ol>
      <li>Puntos oficiales.</li>
      <li>Duelo directo entre dos. Entre tres o más, minitabla de victorias si todos los cruces están resueltos. Los subgrupos se resuelven por separado.</li>
      <li>Diferencia de goles general.</li>
      {data.ranking_rule === 2 ? <>
        <li>Porcentaje de victorias deportivas, con muestra disponible para el grupo.</li>
        <li>Con DG positiva, mayor balance de goles. Con DG cero o negativa, menos GC por partido deportivo cuando todos tienen la misma cantidad de partidos deportivos y al menos uno.</li>
      </> : <li>Goles a favor generales.</li>}
      <li>Sorteo registrado si sigue el empate. Un nulo da cero puntos a ambos.</li>
    </ol>
    <p>PJ muestra los partidos deportivos. PG, PP, GF, GC y DG conservan los cómputos oficiales, incluidas las resoluciones que correspondan; PN identifica los nulos.</p>
    <p>El balance divide los goles anotados por la suma de anotados y recibidos en partidos deportivos. Ambos porcentajes excluyen resoluciones administrativas, sanciones y marcadores provisionales.</p>
  </section>;
}

export function LeagueRankingGrid({ data, eventId, baseline, movements = {} }: {
  data: League; eventId?: string; baseline?: LeagueRow[]; movements?: Record<string, number>;
}) {
  const heading = useId();
  const hasResults = data.matches.some((match) => !unresolved(match.kind)) || Boolean(data.live_count) || data.state === "closed";
  const formByTeam = new Map(data.teams.map((team) => [team.id, teamForm(data.matches, team.id)]));
  const baseByTeam = new Map(baseline?.map((row) => [row.id, row]));
  const fixedZone = data.format !== "repechage" && data.teams.filter((team) => !team.dq).length === data.qualified;
  return <>
    <p className="event-ranking-scroll-note" id={heading}>Desliza la tabla para ver todas las columnas.</p>
    <div className="event-ranking-scroll" role="region" aria-label="Tabla de clasificación" aria-describedby={heading} tabIndex={0}>
      <table className="event-ranking-table">
        <caption className="sr-only">Clasificación de la liguilla con estadísticas y criterios por equipo</caption>
        <thead><tr>
          <th scope="col">Pos.</th><th scope="col">Equipo</th>
          {headers.map(([short, label]) => <th key={short} scope="col"><ColumnHelp short={short} label={label} /></th>)}
        </tr></thead>
        <tbody>{data.table.map((row, index) => {
          const prior = data.table[index - 1]?.position ?? row.position;
          const cut = (prior <= data.qualified && row.position > data.qualified) ||
            (data.format === "repechage" && prior <= 8 && row.position > 8);
          const zone = hasResults ? classificationZone(row, data) : null;
          const podium = hasResults && !baseline && !data.live_count && !row.tie_pending && !row.dq
            && row.position <= 3 ? row.position : undefined;
          const previous = baseByTeam.get(row.id);
          const movement = previous && !row.tie_pending && !previous.tie_pending ? previous.position - row.position : movements[row.id] ?? 0;
          const form = formByTeam.get(row.id) ?? [];
          return <tr key={row.id} data-zone={zone?.key} data-cut={cut || undefined}>
            <td className="event-ranking-position">
              <strong>{hasResults ? (row.tie_pending ? "=" : "") + row.position : "—"}</strong>
              {movement !== 0 && <span className="event-ranking-movement" data-direction={movement > 0 ? "up" : "down"}>
                {movement > 0 ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" />}
                <span aria-hidden="true">{Math.abs(movement)}</span>
                <span className="sr-only">{movement > 0 ? "Subió " : "Bajó "}{Math.abs(movement)} {Math.abs(movement) === 1 ? "puesto" : "puestos"}</span>
              </span>}
            </td>
            <th scope="row">
              <div className="event-ranking-team" data-podium={podium}>
                <TeamIdentity name={row.name} crest={row.crest} href={eventId ? "/eventos/" + eventId + "/equipos/" + row.id : undefined} />
                <TeamDetails row={row} data={data} eventId={eventId} />
              </div>
              {zone && <small className="event-ranking-zone">{zone.key === "pending" && fixedZone ? "Siembra por resolver" : zone.label.replace(" · provisional", "")}</small>}
            </th>
            <td className="event-ranking-points">{row.points}</td>
            <td>{row.sport_played ?? "—"}</td><td>{row.pg}</td><td>{row.pp}</td><td>{row.pn}</td>
            <td>{row.gf}</td><td>{row.gc}</td><td>{signed(row.dg)}</td>
            <td>{percent(winRate(row))}</td><td>{percent(goalBalance(row))}</td>
            <td>{form.length ? <span className="event-ranking-streak" aria-label="Últimos resultados por jornada">
              {form.map((game) => <span key={game.id} data-result={game.letter} title={game.label}>
                <span aria-hidden="true">{game.letter}</span><span className="sr-only">{game.label}</span>
              </span>)}
            </span> : "—"}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </>;
}

export function LeagueTable({ data, eventId }: { data: League; played?: number; eventId?: string }) {
  const [view, setView] = useState<"table" | "rules" | "simulation">("table");
  const [showLive, setShowLive] = useState(false);
  const [movements, setMovements] = useState<Record<string, number>>({});
  const last = useRef<{ key: string; positions: Map<string, number> }>(null);
  const live = Boolean(showLive && data.live_count);
  const confirmed = data.confirmed_table ?? data.table;
  const rows = live ? data.table : confirmed;
  const movedKey = rows.map((row) => row.id + ":" + row.position + ":" + Boolean(row.tie_pending)).join("|");
  const priorId = (live ? "live:" : "confirmed:") + data.seed;
  useEffect(() => {
    const previous = last.current?.key === priorId ? last.current.positions : undefined;
    const positions = new Map(rows.filter((row) => !row.tie_pending && row.pj > 0).map((row) => [row.id, row.position]));
    last.current = { key: priorId, positions };
    const shifts = Object.fromEntries(Array.from(positions).flatMap(([id, position]) => {
      const old = previous?.get(id);
      return old !== undefined && position !== old ? [[id, old - position]] : [];
    }));
    const id = window.setTimeout(() => setMovements(shifts), 0);
    const clear = window.setTimeout(() => setMovements({}), 4200);
    return () => { window.clearTimeout(id); window.clearTimeout(clear); };
    // Match position changes, not complete feed updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movedKey, priorId]);
  const official = data.matches.filter((match) => !unresolved(match.kind));
  const sport = official.filter((match) => match.kind === "sport").length;
  const closed = data.state === "closed";
  const canSimulate = Boolean(eventId && data.ranking_rule && data.state === "active" && official.length < data.matches.length);
  const effectiveView = view === "simulation" && !canSimulate ? "table" : view;
  return <section className="event-ranking" aria-labelledby="league-table">
    <header className="event-ranking-header">
      <div>
        <h2 id="league-table">Clasificación{closed ? " final" : ""}</h2>
        <p>{closed ? "Liguilla cerrada" : data.state === "active" ? "Liguilla en curso" : "A la espera del calendario oficial"}</p>
      </div>
      {data.matches.length > 0 && <div className="event-ranking-progress">
        <p><strong>{official.length} de {data.matches.length} resueltos</strong></p>
        <progress aria-label="Partidos resueltos" value={official.length} max={data.matches.length} />
        <p>{sport} disputados · {official.length - sport} administrativos · {data.matches.length - official.length} pendientes
          {Boolean(data.live_count) && " · " + data.live_count + " en directo"}</p>
      </div>}
    </header>
    {!official.length && !live && !closed && <p className="event-ranking-notice">La clasificación deportiva comienza con el primer resultado confirmado.</p>}
    <div className="event-ranking-controls" role="group" aria-label="Vistas de clasificación">
      <Button type="button" variant={effectiveView === "table" ? "secondary" : "ghost"} aria-pressed={effectiveView === "table"} onClick={() => setView("table")}>Completo</Button>
      <Button type="button" variant={effectiveView === "rules" ? "secondary" : "ghost"} aria-pressed={effectiveView === "rules"} onClick={() => setView("rules")}>Criterios de desempate</Button>
      {canSimulate && <Button type="button" variant={effectiveView === "simulation" ? "secondary" : "outline"} aria-pressed={effectiveView === "simulation"} onClick={() => setView("simulation")}>Simular resultados</Button>}
    </div>
    {effectiveView === "rules" && <Rules data={data} />}
    {effectiveView === "simulation" && eventId && <Simulator key={eventId} data={data} eventId={eventId} />}
    {effectiveView === "table" && <>
      {Boolean(data.live_count) && <div className="event-ranking-live">
        <Button variant={!showLive ? "secondary" : "outline"} aria-pressed={!showLive} onClick={() => setShowLive(false)}>Tabla confirmada</Button>
        <Button variant={showLive ? "secondary" : "outline"} aria-pressed={showLive} onClick={() => setShowLive(true)}>Proyección en directo</Button>
        <p>{live ? <><strong>Clasificación en directo · Provisional</strong><br />Incluye el marcador en juego; los porcentajes y duelos directos usan resultados confirmados.</>
          : "Solo resultados confirmados."}</p>
      </div>}
      <p className="event-ranking-legend">{data.format === "repechage" ? "1–8 directo a octavos · 9–24 repesca · desde 25 fuera"
        : data.teams.filter((team) => !team.dq).length === data.qualified ? data.qualified + " plazas para " + data.qualified + " equipos elegibles · el puesto define el cruce"
        : "Las primeras " + data.qualified + " plazas pasan a eliminatorias"}</p>
      <LeagueRankingGrid data={{ ...data, table: rows, live_count: live ? data.live_count : 0 }} eventId={eventId} movements={movements} />
    </>}
  </section>;
}
