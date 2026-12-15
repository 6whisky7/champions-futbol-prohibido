import {accountsEnabled} from "@/lib/astra";
import Link from "next/link";
export function RosterLineup({
  members,
  compact = false,eventId,club,
}: {
  compact?: boolean;eventId?:string;club?:string|null;
  members: {
    roblox: string;
    role: string;
    captain: boolean;
    tiktok?: string;
    number?: string;
  }[];
}) {
  const card = (m: (typeof members)[number], i: number) => (
    <li key={i}>
      <span className="roster-initial" aria-hidden="true">
        {m.roblox.slice(0, 1).toUpperCase()}
      </span>
      <strong>{accountsEnabled&&eventId&&club?<Link prefetch={false} href={"/jugadores?evento="+eventId+"&club="+encodeURIComponent(club)+"&nombre="+encodeURIComponent(m.roblox)}>{m.roblox}</Link>:m.roblox}{m.number && <span className="roster-number">Nº {m.number}</span>}</strong>
      {(!compact || m.captain) && <span>
        {!compact && m.role}
        {m.captain && <span className="captain-mark">C · Capitán</span>}
      </span>}
      {m.tiktok && <small>TikTok: {m.tiktok}</small>}
    </li>
  );
  return (
    <div className={"roster-lineup" + (compact ? " roster-lineup-compact" : "")}>
      <div className="roster-starters" role="group" aria-label="Titulares">
        <p className="roster-role">{compact ? "Titulares" : members.filter((m) => m.role !== "Suplente").length + " titulares · sin posiciones asignadas"}</p>
        <ul>{members.filter((m) => m.role !== "Suplente").map(card)}</ul>
      </div>
      <div className="roster-substitute" role="group" aria-label="Suplentes">
        <p className="roster-role">Suplentes</p>
        {members.some((m) => m.role === "Suplente") ? (
          <ul>{members.filter((m) => m.role === "Suplente").map(card)}</ul>
        ) : (
          <p className="admin-note">Sin suplente inscrito.</p>
        )}
      </div>
    </div>
  );
}
