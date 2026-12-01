import Link from "next/link";
import { PublicMatchClock } from "@/components/public-match-clock";
import type { MatchDetailFeed } from "@/lib/match-lineups";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { publicCompetition } from "@/lib/public-competition";
import { unresolved } from "@/lib/public-matches";
import { VisitorTime } from "@/components/visitor-time";
import { NextMatch } from "@/components/next-match";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { createClient } from "@/lib/supabase/server";
type Props = { params: Promise<{ id: string; match: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, match: idMatch } = await params,
    d = await publicCompetition(id),
    m = d?.matches.find((x) => x.id === idMatch);
  if (!d || !m) return { title: "Partido no disponible" };
  const title = `${m.homeName} contra ${m.awayName} · ${d.event.name}`;
  const finished = !unresolved(m.kind);
  return {
    title,
    description: m.phase,
    openGraph: {
      title,
      description: m.phase,
      images: finished
        ? [
            {
              url: `/eventos/${id}/partidos/${m.id}/imagen`,
              width: 1200,
              height: 630,
              alt: title,
            },
          ]
        : [],
    },
    twitter: {
      card: "summary_large_image",
      title,
      images: finished ? [`/eventos/${id}/partidos/${m.id}/imagen`] : [],
    },
  };
}
export default async function MatchPage({ params }: Props) {
  const { id, match: matchId } = await params,
    d = await publicCompetition(id),
    m = d?.matches.find((x) => x.id === matchId);
  if (!d || !m) notFound();
  const client = await createClient();
  const [evidenceResult, feed] = await Promise.all([
    client.rpc("cfp_public_evidence", { e: id }),
    client.rpc("cfp_match_detail", { e: id, mid: matchId, admin: false }),
  ]);
  const { data: evidence, error: evidenceError } = evidenceResult;
  const initial = (feed.data as MatchDetailFeed | null) ?? { now: new Date().toISOString(), live: null };
  const clip = !evidenceError
    ? (evidence as { match_id: string; url: string }[] | null)?.find(
        (x) => x.match_id === m.id,
      )
    : null;
  return (
    <>
      <SiteHeader />
      <main className="management-page page-width">
        <Link href={`/eventos/${id}/calendario`}>Volver al calendario</Link>
        <p className="eyebrow">
          {d.event.name} · {m.phase}
        </p>
        <h1>Detalle del partido</h1>
        <PublicMatchClock eventId={id} initial={initial} matchId={m.id} homeId={m.home} awayId={m.away}
          pendingTools={unresolved(m.kind) ? <NextMatch eventId={id} match={m} onMatchPage /> : undefined}
          fallback={{ home_name: m.homeName, away_name: m.awayName, home_crest: m.homeCrest ?? null,
            away_crest: m.awayCrest ?? null, kind: m.kind, hg: m.hg, ag: m.ag }} />
        {m.reprogrammed && <p>Partido reprogramado.</p>}
        {m.room && <p>Sala {m.room}</p>}
        {!unresolved(m.kind) && m.scheduled_at && <p><VisitorTime date={m.scheduled_at} /></p>}
        {clip && (
          <p>
            <a href={clip.url} target="_blank" rel="noopener noreferrer">
              Ver clip de evidencia publicado por el organizador
            </a>
          </p>
        )}
        {!unresolved(m.kind) && (
          <section className="admin-surface">
            <h2>Comparte el resultado</h2>
            <p>
              La tarjeta incluye únicamente los datos públicos de este partido.
              Comparte el enlace de esta página para consultar siempre la
              resolución vigente.
            </p>
            <a
              className="action-link"
              href={`/eventos/${id}/partidos/${m.id}/imagen?vertical=1`}
              download
            >
              Descargar tarjeta vertical (PNG)
            </a>
            <p className="admin-note">
              Formato 1080 × 1920 para stories y TikTok. Si se corrige un
              resultado, vuelve a descargar la tarjeta.
            </p>
          </section>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
