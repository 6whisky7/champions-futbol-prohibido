import type { League } from "@/lib/league/types";
import { projectBracket, projectedTeam } from "@/lib/league/project-bracket";
import { TeamIdentity } from "./team-identity";
import { MatchState } from "./match-control-panel";

export function ProjectedBracket({ league }: { league: League }) {
  const rounds = projectBracket(league.format);
  return <section className="competition-projection" aria-labelledby="projection-heading">
    <header>
      <h2 id="projection-heading">Proyección de eliminatorias</h2>
      {Boolean(league.live_count) && <MatchState state="En vivo" />}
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
              const team = seat.seed ? projectedTeam(league, seat.seed) : undefined;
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
