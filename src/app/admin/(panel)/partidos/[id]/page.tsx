import { notFound } from "next/navigation";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import { readMatchPanel } from "@/lib/read-match-panel";
import { rosterSettings } from "@/lib/applications";
import { MatchControlPanel } from "@/components/match-control-panel";

export default async function AdminMatch({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ evento?: string }>;
}) {
  const [{ client, events }, { id }, query] = await Promise.all([readAdminWorkspace(), params, searchParams]);
  const eventId = selectWorkspaceEvent(events, "/admin/partidos/" + encodeURIComponent(id), query)?.id;
  if (!eventId || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(eventId)) notFound();
  const [live, event] = await Promise.all([
    readMatchPanel(client, eventId, id, true),
    client.from("cfp_events").select("competition_setup").eq("id", eventId).eq("status", "published").maybeSingle(),
  ]);
  const initial = live.data;
  if (!initial || !event.data || !initial.live?.matches.some((match) => match.id === id)) notFound();
  const duration = Number(event.data.competition_setup?.duration ?? 5);
  return <MatchControlPanel key={eventId + "/" + id} initial={initial} eventId={eventId} matchId={id} duration={duration} roster={rosterSettings(event.data.competition_setup)} />;
}
