import { CompetitionLive } from "@/components/competition-live";
import type { CompetitionFeed } from "@/lib/live";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { publicEvent } from "@/lib/public-competition";
import { PublicEventNavigation } from "@/components/public-event-navigation";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const dynamic = "force-dynamic";

export default async function PublicCompetition({ params, searchParams }: {
  params: Promise<{ id: string; section: string }>;
  searchParams: Promise<{ fase?: string }>;
}) {
  const [{ id, section }, query] = await Promise.all([params, searchParams]);
  const knockoutResults = section === "resultados" && query.fase === "eliminatoria";
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
      !["calendario", "resultados", "clasificacion", "eliminatorias"].includes(section)) notFound();
  const event = await publicEvent(id);
  if (!event) notFound();
  const client = await createClient();

  const classification = section === "clasificacion";
  const competition = classification
    ? await client.rpc("cfp_standings_poll", { e: id, seen: null })
    : await client.rpc("cfp_match_feed", { e: id, scope: section === "calendario" || section === "eliminatorias" || knockoutResults ? "bracket" : "competition" });
  const initial = (classification ? competition.data?.feed : competition.data) as CompetitionFeed | null;
  if (competition.error || !initial) throw new Error("No se pudo consultar la competición.");

  return (
    <>
      <SiteHeader />
      <main id="contenido" tabIndex={-1} className="management-page page-width public-event-detail public-competition">
        <PublicEventNavigation eventId={id} current={section} eventName={event.name} />
        <h1 className="sr-only">{event.name} · {section === "clasificacion" ? "Clasificación" : section.charAt(0).toUpperCase() + section.slice(1)}</h1>
        {(section === "clasificacion" || section === "eliminatorias") && <nav aria-label="Fases del evento" className="event-phase-navigation">
          <Link prefetch={false} href={"/eventos/" + id + "/clasificacion"} aria-current={section === "clasificacion" ? "page" : undefined}>Fase de liga</Link>
          <Link prefetch={false} href={"/eventos/" + id + "/eliminatorias"} aria-current={section === "eliminatorias" ? "page" : undefined}>Fase eliminatoria</Link>
        </nav>}
        {section === "resultados" && <nav aria-label="Fase de resultados" className="event-results-phase">
          <Link prefetch={false} href={"/eventos/" + id + "/resultados"} aria-current={!knockoutResults ? "page" : undefined}>Resultados de liguilla</Link>
          <Link prefetch={false} href={"/eventos/" + id + "/resultados?fase=eliminatoria"} aria-current={knockoutResults ? "page" : undefined}>Resultados de eliminatorias</Link>
        </nav>}
        <CompetitionLive eventId={id} section={section} initial={initial} knockoutResults={knockoutResults} finished={event.status === "finished"} />
        {(initial.league?.state || initial.knockout) && (
          <details className="public-event-tools">
            <summary>Más del torneo</summary>
            <Link prefetch={false} href={"/eventos/" + id + "/exportar"}>Exportar tabla y resultados</Link>
            <Link prefetch={false} href={"/eventos/" + id + "/revelacion"}>Ver sorteo del calendario</Link>
          </details>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
