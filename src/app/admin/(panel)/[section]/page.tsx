import { SelectAdminEvent } from "@/components/select-admin-event";
import { KnockoutView } from "@/components/knockout-view";
import type { Knockout } from "@/lib/knockout";
import Link from "next/link";
import { OwnerCompetitionRefresh } from "@/components/competition-live";
import { ProjectedBracket } from "@/components/projected-bracket";
import { notFound } from "next/navigation";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import { LeagueView } from "@/components/league-view";
import { LeagueEligibility } from "@/components/league-eligibility";
import { knockoutMatchChoices } from "@/lib/admin-match-choices";
import type { LiveDocument } from "@/lib/live";
import type { League } from "@/lib/league/types";
import { UnifiedCalendar } from "@/components/unified-calendar";
import { scheduleSettings } from "@/lib/round-planning";
export default async function Competition({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ evento?: string; partido?: string; fase?: string; ronda?: string; vista?: string; dia?: string; jornada?: string }>;
}) {
  const { client, events } = await readAdminWorkspace();
  const { section } = await params;
  if (
    !["calendario", "resultados", "clasificacion", "eliminatorias"].includes(
      section,
    )
  )
    notFound();
  const query = await searchParams;
  const { evento, partido } = query;
  const event = selectWorkspaceEvent(events, "/admin/" + section, query);
  if (!event) return <div><SelectAdminEvent invalid={Boolean(evento)} /></div>;
  const { data, error: err } = await client.rpc("cfp_league_read", { e: event.id, admin: true });
  let league = data as League | null;
  if (section === "eliminatorias") {
    if (err) throw new Error("No se pudo cargar la competición");
    if (league?.state !== "closed") return (
      <div className="admin-empty">
        <OwnerCompetitionRefresh active={Boolean(league && league.state !== "preview")} />
        {league && <ProjectedBracket league={league} />}
        <h2>Cierra primero la liguilla</h2>
        <p>Necesitas fijar la clasificación antes de preparar el cuadro.</p>
        {league?.eligibility && league.eligibility.missing > 0 && <LeagueEligibility data={league} eventId={event.id} />}
        <Link className="action-link" href={"/admin/clasificacion?evento=" + event.id}>Ver clasificación</Link>
      </div>
    );
    const { data: ko, error } = await client.rpc("cfp_knockout_read", { e: event.id, admin: true });
    if (error) throw new Error("No se pudo cargar el cuadro");
    const knockout = ko as Knockout | null;
    const selected = knockout?.matches.find((match) => match.id === partido)?.id;
    return (
      <div>
        {!knockout && (league.eligibility?.missing ?? 0) > 0 ? <LeagueEligibility data={league} eventId={event.id} /> : <KnockoutView key={event.id + ":" + (selected ?? "")} eventId={event.id} data={knockout} format={event.format} initialMatch={selected} schedule={scheduleSettings(league)} admin />}
      </div>
    );
  }
  if (err) throw new Error("No se pudo cargar la competición");
  const hasPicker = section === "calendario" && (league?.state === "active" || league?.state === "closed");
  const [pickerBracket, live] = await Promise.all([
    hasPicker && league?.state === "closed" ? client.rpc("cfp_knockout_read", { e: event.id, admin: true }) : null,
    hasPicker ? client.rpc("cfp_live_read", { e: event.id }) : null,
  ]);
  if (pickerBracket?.error) throw new Error("No se pudieron cargar los partidos de eliminatorias");
  const liveDocument = (live?.data as LiveDocument | null)?.matches ?? [];
  const controls = new Map(liveDocument.map((match) => [match.id, match.control]));
  const bracket = (pickerBracket?.data as Knockout | null) ?? null;
  if (league && controls.size) {
    league = { ...league, matches: league.matches.map((match) => ({ ...match, control: controls.get(match.id) })) };
  }
  const knockout = bracket && controls.size
    ? { ...bracket, matches: bracket.matches.map((match) => ({ ...match, control: controls.get(match.id) })) }
    : bracket;
  const liveMatches = liveDocument
    .filter(({ active, working }) => active && working?.called_at && !working.needs_reset &&
      ((working.hg ?? 0) > 0 || (working.ag ?? 0) > 0))
    .map(({ id }) => id);
  const leagueView = <LeagueView
        key={event.id + ":" + section}
        eventId={event.id}
        data={league}
        bracketChoices={knockoutMatchChoices(knockout)}
        liveMatches={liveMatches}
        admin
        tab={
          section === "clasificacion"
            ? "standings"
            : section === "resultados"
              ? "results"
              : "calendar"
        }
      />;
  return (
    <div>
      <OwnerCompetitionRefresh active={section === "clasificacion" && league?.state === "active"} />
      {section === "calendario" ? <UnifiedCalendar eventId={event.id} league={league}
        knockout={knockout} admin controlAvailable={event.status === "published" && !event.is_test &&
          event.public_visibility !== "private" && event.management_bucket !== "trash"}>{leagueView}</UnifiedCalendar> : leagueView}
      {section === "resultados" && league?.state === "closed" && (
        <Link href={"/admin/eliminatorias?evento=" + event.id}>Ver resultados de eliminatorias</Link>
      )}
    </div>
  );
}
