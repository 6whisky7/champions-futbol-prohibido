import { CompetitionLive } from "@/components/competition-live";
import type { CompetitionFeed } from "@/lib/live";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { publicEventFilter } from "@/lib/events";
import { PublicEventNavigation } from "@/components/public-event-navigation";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const dynamic = "force-dynamic";

export default async function PublicCompetition({ params }: {
  params: Promise<{ id: string; section: string }>;
}) {
  const { id, section } = await params;
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
      !["calendario", "resultados", "clasificacion", "eliminatorias"].includes(section)) notFound();
  const client = await createClient();
  const { data: event, error } = await client.from("cfp_events").select("id,name").or(publicEventFilter)
    .eq("id", id).in("status", ["published", "finished"]).maybeSingle();
  if (error) throw new Error("No se pudo consultar el evento.");
  if (!event) notFound();

  const competition = await client.rpc("cfp_match_feed", { e: id, scope: section === "eliminatorias" ? "bracket" : "competition" });
  if (competition.error || !competition.data) throw new Error("No se pudo consultar la competición.");
  const initial = competition.data as CompetitionFeed;

  return (
    <>
      <SiteHeader />
      <main className="management-page page-width public-event-detail public-competition">
        <h1>{event.name}</h1>
        <PublicEventNavigation eventId={id} current={section} />
        <CompetitionLive eventId={id} section={section} initial={initial} />
        {(initial.league?.state || initial.knockout) && (
          <details className="public-event-tools">
            <summary>Más del torneo</summary>
            <Link href={"/eventos/" + id + "/exportar"}>Exportar tabla y resultados</Link>
            <Link href={"/eventos/" + id + "/revelacion"}>Ver sorteo del calendario</Link>
          </details>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
