import Link from "next/link";
import { PublicMatchClock } from "@/components/public-match-clock";
import { cache } from "react";
import { readMatchPanel } from "@/lib/read-match-panel";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { publicEvent } from "@/lib/public-competition";
import { unresolved } from "@/lib/public-matches";
import { VisitorTime } from "@/components/visitor-time";
import { NextMatch } from "@/components/next-match";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { createClient } from "@/lib/supabase/server";
import { matchReturn, type MatchNavigation } from "@/lib/match-navigation";
import { MatchPrediction } from "@/components/match-prediction";
type Props = { params: Promise<{ id: string; match: string }>; searchParams: Promise<MatchNavigation> };
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const publicMatchPanel = cache(async (id: string, match: string) => {
  if (!uuid.test(id) || !uuid.test(match)) return null;
  const client = await createClient();
  const [event, matchPanel] = await Promise.all([publicEvent(id), readMatchPanel(client, id, match)]);
  if (matchPanel.error) throw new Error("No se pudo consultar el partido.");
  return event && matchPanel.data && matchPanel.match ? { event, initial: matchPanel.data, match: matchPanel.match } : null;
});
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id, match } = await params;
  const d = await publicMatchPanel(id, match);
  if (!d) return { title: "Partido no disponible" };
  const m = d.match;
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
export default async function MatchPage({ params, searchParams }: Props) {
  const { id, match: matchId } = await params;
  const d = await publicMatchPanel(id, matchId);
  if (!d) notFound();
  const { initial, match: m } = d;
  const back = matchReturn(id, await searchParams, m.order >= 1000000, m.phase.match(/jornada (\d+)/)?.[1]);
  const client = await createClient();
  const { data: evidence, error: evidenceError } = await client.rpc("cfp_public_evidence", { e: id });
  const clip = !evidenceError
    ? (evidence as { match_id: string; url: string }[] | null)?.find(
        (x) => x.match_id === m.id,
      )
    : null;
  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className="management-page page-width">
        <Link prefetch={false} href={back.href}>{back.label}</Link>
        <p className="eyebrow">
          {d.event.name} · {m.phase}
        </p>
        <h1>Detalle del partido</h1>
        <PublicMatchClock key={id + "/" + m.id} eventId={id} initial={initial} matchId={m.id} finished={d.event.status === "finished"} homeId={m.home} awayId={m.away}
          pendingTools={unresolved(m.kind) ? <NextMatch eventId={id} match={m} onMatchPage /> : undefined}
          fallback={{ home_name: m.homeName, away_name: m.awayName, home_crest: m.homeCrest ?? null,
            away_crest: m.awayCrest ?? null, kind: m.kind, hg: m.hg, ag: m.ag }} />
        {m.reprogrammed && <p>Partido reprogramado.</p>}
        {m.room && <p>Sala {m.room}</p>}
        {m.home && m.away && <MatchPrediction key={m.id} event={id} match={m.id} homeName={m.homeName} awayName={m.awayName} />}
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
