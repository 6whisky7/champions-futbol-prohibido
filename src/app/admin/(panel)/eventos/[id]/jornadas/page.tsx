import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { eventDate } from "@/lib/events";
import { unresolved } from "@/lib/public-matches";
import { matchLabels, type League } from "@/lib/league/types";
import type { RoundReview } from "@/lib/event-management";
import { confirmRound } from "@/app/admin/management-actions";
import { ManagementConfirm } from "@/components/management-confirm";
import { TeamIdentity } from "@/components/team-identity";

export default async function ReviewRound({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ jornada?: string }>;
}) {
  const c = await requireOwner();
  const [{ id }, query] = await Promise.all([params,searchParams]);
  if (!/^[a-f0-9-]{36}$/i.test(id)) notFound();
  const [rounds, leagueResult] = await Promise.all([
    c.rpc("cfp_round_reviews",{e:id}),c.rpc("cfp_league_read",{e:id,admin:true}),
  ]);
  if (rounds.error || leagueResult.error) throw new Error("No se pudo revisar la jornada.");
  const league = leagueResult.data as League | null;
  const reviews = (rounds.data ?? []) as RoundReview[];
  const round = Number(query.jornada ?? reviews[0]?.round);
  const review = reviews.find((r) => r.round === round);
  if (!league || !review) notFound();
  const teams = new Map(league.teams.map((team) => [team.id,team]));
  const back = "/admin/calendario?evento=" + id + "&jornada=" + round;
  return <div className="admin-editor">
    <Link href={back}>← Calendario de la jornada</Link>
    <section className="admin-surface">
      <h2>Finalizar jornada {round}</h2>
      <Link prefetch={false} href={"/admin/estadisticas?evento="+id+"&jornada="+round}>Revisar candidatos y votación</Link>
      <p>{review.matches.length - review.pending} de {review.matches.length} encuentros resueltos.</p>
      {review.closed_at && <p role="status">Cierre registrado el {eventDate(review.closed_at)}.</p>}
      {!review.closed_at && review.history_count > 0 && <p role="status">Hubo cambios después del cierre anterior. Revisa esta versión de los resultados.</p>}
      {review.historical && !review.pending && <p>Jornada histórica completa. El cierre manual es opcional y no afecta la clasificación.</p>}
      {review.pending > 0 && <p>Revisa los encuentros pendientes o reprogramados antes de confirmar.</p>}
      <ol className="round-review-results">
        {review.matches.map((match) => <li key={match.id}>
          <TeamIdentity name={teams.get(match.home)?.name ?? "Local"} crest={teams.get(match.home)?.crest} />
          <span><strong>{unresolved(match.kind) || match.kind === "null" ? "—" : match.hg + " – " + match.ag}</strong>
            <small>{match.reprogrammed && "Reprogramado · "}{matchLabels[match.kind]}</small>
            {unresolved(match.kind) && <Link href={back + "&partido=" + match.id}>Revisar partido</Link>}</span>
          <TeamIdentity name={teams.get(match.away)?.name ?? "Visitante"} crest={teams.get(match.away)?.crest} />
        </li>)}
      </ol>
      {!!review.history.length && <details className="management-option">
        <summary>Historial de cierres</summary>
        <ul>{review.history.map((entry) => <li key={entry.at}>{eventDate(entry.at)} · {entry.reason}</li>)}</ul>
      </details>}
      {!review.pending && !review.closed_at && <ManagementConfirm submit={confirmRound} label="Confirmar cierre" optionalReason>
        <input type="hidden" name="event" value={id} />
        <input type="hidden" name="round" value={round} />
        <input type="hidden" name="signature" value={review.signature} />
      </ManagementConfirm>}
    </section>
  </div>;
}
