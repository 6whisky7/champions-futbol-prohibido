import type { League } from "@/lib/league/types";
import { projectBracket, projectedTeam } from "@/lib/league/project-bracket";
import { TeamIdentity } from "./team-identity";


export function ProjectedBracket({ league, scenario = false }: { league: League; scenario?: boolean }) {
  const confirmed = !scenario && league.confirmed_table ? { ...league, table: league.confirmed_table } : league;
  const rounds = projectBracket(league.format);
  return <section className="competition-projection" aria-labelledby="projection-heading">
    <header>
      <h2 id="projection-heading">{scenario ? "Cruces simulados" : league.state === "closed" ? "Clasificación cerrada · cuadro por confirmar" : "Proyección de eliminatorias"}</h2>
      {!scenario && Boolean(league.live_count) && <p>Proyección basada en la tabla confirmada.</p>}
      <p>{league.state === "closed"
        ? "Posiciones fijadas. El cuadro oficial aparecerá cuando el organizador lo confirme."
        : "Cruces según las posiciones actuales. Los puestos sin resolver quedan por definir hasta que haya datos suficientes."}</p>
    </header>
    <div className="projection-grid">
      {rounds.map((round) => <section key={round.label} className="projection-round" aria-label={round.label}>
        <h3>{round.label}</h3>
        <ol>
          {round.matches.map((match) => <li key={match.id}>
            <p className="projection-match">Partido {match.id}</p>
            {match.seats.map((seat, index) => {
              const team = seat.seed ? projectedTeam(confirmed, seat.seed) : undefined;
              return <div key={index} className="projection-seat">
                <span className="projection-seed">{seat.seed ? seat.seed + ".º" : "P" + seat.source}</span>
                {team ? <TeamIdentity name={team.name} crest={team.crest} /> : <span>{seat.seed ? "Por definir" : "Ganador del partido " + seat.source}</span>}
              </div>;
            })}
          </li>)}
        </ol>
      </section>)}
    </div>
  </section>;
}
