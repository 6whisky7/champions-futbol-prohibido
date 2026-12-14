import {accountsEnabled} from "@/lib/astra";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { PublicEventNavigation } from "@/components/public-event-navigation";
import { getCrest } from "@/lib/crests";
import { publicEvent, type PublicTeam } from "@/lib/public-competition";
import { createClient } from "@/lib/supabase/server";

type RosterTeam = Omit<PublicTeam, "members"> & {
  members: (PublicTeam["members"][number] & { contact?: string })[];
};

// Contact withdrawals must be reflected on the next server request.
export const dynamic = "force-dynamic";

export default async function EventTeams({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const event = await publicEvent(id);
  if (!event) notFound();
  const client = await createClient();
  const { data, error } = await client.rpc("cfp_public_event_rosters", { e: id });
  if (error) throw new Error("No se pudieron consultar los equipos.");
  const teams = (data ?? []) as RosterTeam[];

  return <><SiteHeader /><main id="contenido" tabIndex={-1} className="management-page page-width public-event-detail">
    <PublicEventNavigation eventId={id} current="equipos" eventName={event.name} />
    <div className="event-roster-heading">
      <h1>Equipos</h1>
      <p>{teams.length ? teams.length + (teams.length === 1 ? " equipo inscrito" : " equipos inscritos") : "Todavía no hay equipos para mostrar."}</p>
    </div>
    <div className="event-roster-grid">
      {teams.map((team) => {
        const members = (team.members ?? []).map((member, i) => ({ ...member, captain: String(i) === String(team.captain) }));
        const ordered = [...members.filter(m => m.captain), ...members.filter(m => !m.captain && m.role !== "Suplente"), ...members.filter(m => !m.captain && m.role === "Suplente")];
        return <article className="event-roster-card" key={team.id} aria-labelledby={"roster-" + team.id}>
          <header>
            <Image src={"/escudos-mini/" + getCrest(team.crest).id + ".png"} alt="" width={72} height={72} unoptimized />
            <div>
              <h2 id={"roster-" + team.id}>{team.name}</h2>
              <span className="event-roster-state" data-approved={team.state === "approved"}>{team.state === "approved" ? "Aprobado" : "Pendiente de revisión"}</span>
            </div>
          </header>
          <ul>
            {ordered.map((member) => <li key={member.roblox}>
              <div><span>{member.captain ? "Capitán · " + (member.role ?? "Titular") : member.role ?? "Titular"}</span>
              <strong translate="no">{accountsEnabled?<Link prefetch={false} href={"/jugadores?evento="+id+"&equipo="+team.id+"&nombre="+encodeURIComponent(member.roblox)}>@{member.roblox.replace(/^@/, "")}</Link>:<>@{member.roblox.replace(/^@/, "")}</>}</strong></div>
              {member.role !== "Suplente" && member.contact && <a
                href={"https://www.tiktok.com/@" + encodeURIComponent(member.contact)} target="_blank" rel="noopener noreferrer"
                aria-label={"Contactar con " + member.roblox + " en TikTok (nueva pestaña)"}
              >Contactar <ExternalLink size={16} aria-hidden="true" /></a>}
            </li>)}
          </ul>
          <Link href={`/eventos/${id}/equipos/${team.id}`} prefetch={false}>Ver ficha<span className="sr-only"> de {team.name}</span> →</Link>
        </article>;
      })}
    </div>
  </main><SiteFooter /></>;
}
