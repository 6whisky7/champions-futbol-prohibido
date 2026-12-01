import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import type { MatchDetailFeed } from "@/lib/match-lineups";
import { rosterSettings } from "@/lib/applications";
import { MatchControlPanel } from "@/components/match-control-panel";

export default async function AdminMatch({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ evento?: string }>;
}) {
  const client = await requireOwner();
  const [{ id }, { evento: eventId }] = await Promise.all([params, searchParams]);
  if (!eventId || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(eventId)) notFound();
  const [live, event] = await Promise.all([
    client.rpc("cfp_match_detail", { e: eventId, mid: id, admin: true }),
    client.from("cfp_events").select("competition_setup").eq("id", eventId).eq("status", "published").maybeSingle(),
  ]);
  const initial = live.data as MatchDetailFeed | null;
  if (!initial || !event.data || !initial.live?.matches.some((match) => match.id === id)) notFound();
  const duration = Number(event.data.competition_setup?.duration ?? 5);
  return <MatchControlPanel initial={initial} eventId={eventId} matchId={id} duration={duration} roster={rosterSettings(event.data.competition_setup)} />;
}
