import { RosterLineup } from "./roster-lineup";
import type { MatchLineups } from "@/lib/match-lineups";

export function MatchLineupCards({ lineups, home, away,eventId }: {eventId?:string; lineups?: MatchLineups | null; home: string | null; away: string | null }) {
  return <section className="match-lineups" aria-labelledby="match-lineups-title">
    <div>
      <h3 id="match-lineups-title">{lineups?.j00||lineups?.starters?"Plantillas inscritas":"Alineaciones"}</h3>
      {lineups?.historic && <p className="admin-note">
        {lineups.recorded ? "Plantilla guardada. Figurar en ella no acredita participación." : "Consulta histórica con la plantilla disponible."}
      </p>}
    </div>
    <div className="match-lineup-columns">
      {(["home", "away"] as const).map((side) => {
        const members = lineups?.[side] ?? [];
        const starters = members.filter((m) => lineups?.starters?.[side]?.includes(m.roblox));
        return <div className="match-lineup-team" key={side}>
          <h4>{side === "home" ? "Local" : "Visitante"} · {side === "home" ? home ?? "Por definir" : away ?? "Por definir"}</h4>
          {starters.length > 0 && <p className="admin-note" style={{ overflowWrap: "anywhere" }}><strong>Iniciaron</strong> · <span translate="no">{starters.map((p) => p.roblox).join(", ")}</span></p>}
          {members.length > 0 ? <RosterLineup eventId={eventId} club={side==="home"?home:away} compact members={members.map((m) => ({...m, captain: m.captain === true}))} />
            : <p className="admin-note">Alineación no disponible.</p>}
        </div>;
      })}
    </div>
  </section>;
}
