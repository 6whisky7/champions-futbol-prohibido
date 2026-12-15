import {accountsEnabled} from "@/lib/astra";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { publicCompetition } from "@/lib/public-competition";
import { unresolved, classificationZone, type PublicMatch } from "@/lib/public-matches";
import { getCrest } from "@/lib/crests";
import { knockoutLabels } from "@/lib/knockout";
import { matchLabels } from "@/lib/league/types";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { TeamIdentity } from "@/components/team-identity";
import { VisitorTime } from "@/components/visitor-time";
import { matchHref } from "@/lib/match-navigation";

function TeamMatches({ items, event, team }: { items: PublicMatch[]; event: string; team: string }) {
  return <ul className="public-match-list team-match-list">{items.map((match) => {
    const local = match.home === team;
    const pending = unresolved(match.kind);
    const score = !pending && match.kind !== "null" && match.hg !== null && match.ag !== null;
    return <li key={match.id}>
      <div>
        <p>{match.phase} · {local ? "Local" : "Visitante"}</p>
        <TeamIdentity name={local ? match.awayName : match.homeName} crest={local ? match.awayCrest : match.homeCrest} />
        <p>{[match.reprogrammed || match.kind === "replay" ? "Reprogramado" : null,
          pending ? matchLabels[match.kind] ?? "Pendiente" : match.kind === "sport" ? "Resultado deportivo" :
            "Resolución administrativa · " + (knockoutLabels[match.kind] ?? matchLabels[match.kind] ?? "Sin marcador")].filter(Boolean).join(" · ")}</p>
        {match.scheduled_at && <VisitorTime date={match.scheduled_at} />}
      </div>
      <div className="team-match-actions">
        {score && <strong><span className="sr-only">Local y visitante </span>{match.hg} – {match.ag}</strong>}
        <Link href={matchHref(event, match.id, "equipo", { equipo: team })}>Ver partido<span className="sr-only"> contra {local ? match.awayName : match.homeName}</span></Link>
      </div>
    </li>;
  })}</ul>;
}

export default async function TeamPage({ params }: { params: Promise<{ id: string; team: string }> }) {
  const { id, team: teamId } = await params;
  const data = await publicCompetition(id);
  if (!data) notFound();
  const snapshot = data.knockout?.teams.find((team) => team.id === teamId);
  const current = data.teams.find((team) => team.id === teamId);
  const team = current ?? snapshot;
  if (!team) notFound();
  const row = data.league?.table.find((team) => team.id === teamId);
  const zone = row && data.league ? classificationZone(row, data.league) : null;
  const matches = data.matches.filter((match) => match.home === teamId || match.away === teamId);
  const next = matches.filter((match) => unresolved(match.kind)).sort((a, b) =>
    (a.scheduled_at ? Date.parse(a.scheduled_at) : Infinity) - (b.scheduled_at ? Date.parse(b.scheduled_at) : Infinity) || a.order - b.order);
  const results = matches.filter((match) => !unresolved(match.kind)).reverse();
  const roster = current
    ? current.members.map((member, i) => ({ ...member, captain: String(i) === current.captain }))
    : snapshot?.members ?? [];
  return <><SiteHeader /><main id="contenido" tabIndex={-1} className="management-page page-width">
    <Link href={"/eventos/" + id + "/equipos"}>← Equipos</Link>
    <div className="team-heading">
      <Image src={getCrest(team.crest).src} alt="" width={144} height={144} />
      <div><h1>{team.name}</h1>
        <p>{snapshot ? "Clasificado de liguilla: " + snapshot.seed + ".º" : current?.state === "approved" ? "Equipo aprobado" : "Solicitud pendiente de revisión"}</p>
        {row && <p>{row.position}.º · {row.points} puntos {zone && <span className={"zone-label zone-" + zone.key}>{zone.label}</span>}</p>}
      </div>
    </div>
    <section className="admin-surface">
      <h2>Plantilla Roblox</h2>
      <ul className="public-roster">{roster.map((member) => <li key={member.roblox}>
        <strong translate="no">{accountsEnabled?<Link prefetch={false} href={"/jugadores?evento="+id+"&equipo="+teamId+"&nombre="+encodeURIComponent(member.roblox)}>{member.roblox}</Link>:<>{member.roblox}</>}</strong><span>{member.role ?? "Titular"}{member.captain ? " · Capitán" : ""}</span>
      </li>)}</ul>
    </section>
    <section aria-labelledby="team-matches">
      <h2 id="team-matches">Partidos del equipo</h2>
      <h3>Próximos</h3>
      {next.length ? <TeamMatches items={next} event={id} team={teamId} /> : <p>No hay partidos pendientes.</p>}
      <h3>Jugados y resueltos</h3>
      {results.length ? <TeamMatches items={results} event={id} team={teamId} /> : <p>Todavía no hay resultados oficiales.</p>}
    </section>
  </main><SiteFooter /></>;
}
