import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { PublicEventNavigation } from "@/components/public-event-navigation";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { IndividualBoard } from "@/components/individual-board";
import { idPattern } from "@/lib/whisky-community";
export const dynamic = "force-dynamic";
export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ jornada?: string; fase?: string }>;
}) {
  const { id: e } = await params;
  const { jornada, fase } = await searchParams;
  if (
    !idPattern.test(e) ||
    (jornada !== undefined && !/^[1-9]\d{0,4}$/.test(jornada))
  )
    notFound();
  const client = await createClient();
  const { data, error } = await client.rpc("cfp_period", {
    e,
    period: jornada ? "j" + jornada : (fase ?? "total"),
    admin: false,
  });
  if (error) throw Error("Estadísticas no disponibles");
  if (data?.pilot)
    for (const player of data.players) player.c = data.awards[player.key] ?? 0;
  return (
    <>
      <SiteHeader />
      <main
        id="contenido"
        tabIndex={-1}
        className="management-page page-width public-event-detail public-competition"
      >
        <PublicEventNavigation
          eventId={e}
          current="estadisticas"
          eventName={data?.name ?? "Estadísticas"}
        />
        {data ? (
          <IndividualBoard data={data} e={e} />
        ) : (
          <p>Todavía no hay estadísticas individuales confirmadas</p>
        )}
      </main>
      <SiteFooter />
    </>
  );
}
