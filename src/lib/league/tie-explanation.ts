import type { League, LeagueRow, LeagueTeam, TieMember } from "@/lib/league/types";
import { unresolved } from "@/lib/public-matches";

const formatPercent = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 1, style: "percent" });
const decimal = new Intl.NumberFormat("es-CR", { maximumFractionDigits: 2 });
export function percent(value: number | null) { return value === null ? "—" : formatPercent.format(value); }
export function winRate(row: LeagueRow) { return row.sport_played ? (row.sport_wins ?? 0) / row.sport_played : null; }
export function goalBalance(row: LeagueRow) {
  const gf = row.sport_gf ?? 0, gc = row.sport_gc ?? 0;
  return gf + gc > 0 ? gf / (gf + gc) : null;
}

export function tieExplanation(row: LeagueRow, teams: LeagueTeam[]) {
  const name = (id: string) => teams.find((team) => team.id === id)?.name ?? "equipo de la clasificación";
  if (row.dq) return "Excluido · −12 puntos fijos y +100 GC administrativos";
  if (row.tie_pending) return "Desempate pendiente · zona por resolver";
  if (row.tie_reason === "Enfrentamiento directo" && row.tie_opponent) return "Desempate por duelo directo frente a " + name(row.tie_opponent);
  if (row.tie_reason === "Minitabla de victorias" && row.tie_mini_teams && typeof row.tie_mini_wins === "number")
    return "Minitabla entre " + row.tie_mini_teams.map(name).join(", ") + ". " + row.tie_mini_wins + " victorias de este equipo.";
  if (row.tie_reason === "Sorteo registrado") return "Desempate por sorteo guardado";
  return row.tie_reason ?? "Puntos";
}

function criterionValue(reason: string, row: TieMember) {
  if (reason === "Diferencia de goles") return (row.dg > 0 ? "+" : "") + row.dg;
  if (reason === "Victorias deportivas") return percent(row.played ? row.victories / row.played : null);
  if (reason === "Balance de goles") return percent(row.gf + row.gc > 0 ? row.gf / (row.gf + row.gc) : null);
  return row.played ? decimal.format(row.gc / row.played) : "—";
}

export function rankingExplanation(row: LeagueRow, data: League) {
  const reason = row.tie_reason ?? "";
  const current = data.table.findIndex((item) => item.id === row.id);
  const adjacent = data.table[current > 0 ? current - 1 : current + 1];
  const rank = row.tie_group?.find((team) => team.id === row.id);
  const opponent = row.tie_group?.find((team) => team.id === adjacent?.id)
    ?? row.tie_group?.find((team) => team.id !== row.id);
  const mini = row.tie_mini_group ?? [];
  const match = data.matches.find((game) => game.id === row.tie_match || (
    reason === "Enfrentamiento directo" && Boolean(row.tie_opponent) && !unresolved(game.kind) && game.kind !== "null" &&
    [game.home, game.away].includes(row.id) && [game.home, game.away].includes(row.tie_opponent!)
  ));
  if (row.dq) return { text: tieExplanation(row, data.teams), mini, match };
  if (row.tie_pending) return {
    text: row.name + " comparte el puesto " + row.position + ". " +
      (data.matches.some((game) => unresolved(game.kind)) ? "El empate sigue abierto mientras quedan encuentros pendientes." : "La posición se resolverá con un sorteo registrado."),
    mini, match,
  };
  if (match) {
    const otherId = match.home === row.id ? match.away : match.home;
    const rival = data.teams.find((team) => team.id === otherId)?.name ?? "su rival";
    const goals = match.home === row.id ? [match.hg, match.ag] : [match.ag, match.hg];
    return { text: row.name + " y " + rival + " tienen " + row.points + " puntos. En el duelo directo, " + row.name +
      (goals[0] > goals[1] ? " ganó " : " perdió ") + goals.join("–") + (match.kind === "sport" ? "." : " por resolución administrativa."), mini, match };
  }
  if (rank && opponent && ["Diferencia de goles", "Victorias deportivas", "Balance de goles", "Goles recibidos por partido"].includes(reason)) {
    const own = criterionValue(reason, rank), rival = criterionValue(reason, opponent);
    const tied = "Tienen " + row.points + " puntos" + (reason !== "Diferencia de goles" ? " y DG " + (row.dg > 0 ? "+" : "") + row.dg : "");
    const direct = data.matches.find((game) => [game.home, game.away].includes(row.id) && [game.home, game.away].includes(opponent.id));
    const context = reason === "Balance de goles" ? " y " + percent(winRate(row)) + " de victorias deportivas" : "";
    const why = direct && unresolved(direct.kind) ? "Su duelo directo está pendiente." :
      direct?.kind === "null" ? "Su duelo directo fue nulo." : "El orden de este grupo no se resolvió por enfrentamiento directo.";
    return { text: row.name + " y " + opponent.name + " están en el mismo grupo. " + tied + context + ". " + why +
      " Decide " + reason.toLowerCase() + ". " + row.name + " · " + own + ". " + opponent.name + " · " + rival + ".", mini, match };
  }
  if (reason === "DG y GF generales" && adjacent?.points === row.points) return {
    text: "Ambos tienen " + row.points + " puntos. " + (adjacent.dg === row.dg
      ? "Con DG igual, se comparan los goles a favor. " + row.name + " · " + row.gf + ". " + adjacent.name + " · " + adjacent.gf + "."
      : "Se comparan las diferencias de goles. " + row.name + " · " + row.dg + ". " + adjacent.name + " · " + adjacent.dg + "."), mini, match,
  };
  if (reason) return { text: tieExplanation(row, data.teams), mini, match };
  return { text: adjacent && adjacent.points !== row.points ? row.name + " tiene " + row.points + " puntos. " + adjacent.name + " tiene " + adjacent.points + "."
    : row.name + " tiene " + row.points + " puntos.", mini, match };
}
