import { notFound } from "next/navigation";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import { readMatchPanel } from "@/lib/read-match-panel";
import { rosterSettings } from "@/lib/applications";
import { MatchControlPanel } from "@/components/match-control-panel";
import Link from "next/link";
import { adminKnockoutCalendarHref } from "@/lib/match-navigation";
import type { Knockout } from "@/lib/knockout";

export default async function AdminMatch({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ evento?: string }>;
}) {
  const [{ client, events }, { id }, query] = await Promise.all([readAdminWorkspace(), params, searchParams]);
  const event = selectWorkspaceEvent(events, "/admin/partidos/" + encodeURIComponent(id), query);
  if (!event || event.status !== "published" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) notFound();
  const eventId = event.id;
  const live = await readMatchPanel(client, eventId, id, true);
  if (live.error) throw new Error("No se pudo consultar el partido.");
  const initial = live.data;
  if (!initial?.live?.matches.some((match) => match.id === id)) {
    const preview = (await client.rpc("cfp_knockout_read", { e: eventId, admin: true })).data as Knockout | null;
    const selected = preview?.state === "preview" ? preview.matches.find((match) => match.id === id) : undefined;
    if (!selected) notFound();
    return <section className="admin-surface">
      <h2>Cuadro en revisión privada</h2>
      <p>Confirma los emparejamientos para habilitar el inicio de los partidos.</p>
      <div className="guided-actions">
        <Link className="action-link" prefetch={false} href={`/admin/eliminatorias?evento=${eventId}&ronda=${selected.round}#ko-confirm`}>Revisar y confirmar cuadro</Link>
        <Link prefetch={false} href={adminKnockoutCalendarHref(eventId, selected.round, id)}>Volver al calendario de eliminatorias</Link>
      </div>
    </section>;
  }
  const duration = Number(event.competition_setup?.duration ?? 5);
  return <MatchControlPanel key={eventId + "/" + id} initial={initial} eventId={eventId} matchId={id} duration={duration} roster={rosterSettings(event.competition_setup)} />;
}
