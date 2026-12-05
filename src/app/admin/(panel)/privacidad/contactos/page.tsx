import Link from "next/link";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import { SelectAdminEvent } from "@/components/select-admin-event";
import { changeTeamContact } from "./actions";

type Candidate = {
  application: string; team: string; member: number; name: string; handle: string;
  captain: boolean; authorization: string | null; confirmedOn: string | null;
  reference: string | null; guardianReference: string | null;
};
const referencePattern = String.raw`[A-Za-z0-9][A-Za-z0-9._\/\-]{7,99}`;
const filters = [["todos", "Todos"], ["pendientes", "Por verificar"], ["autorizados", "Autorizados"]] as const;

export default async function AdminTeamContacts({ searchParams }: {
  searchParams: Promise<{ evento?: string; estado?: string; contacto?: string; vista?: string }>;
}) {
  const { client, events } = await readAdminWorkspace();
  const { evento, estado, contacto, vista } = await searchParams;
  const filter = filters.find(([id]) => id === vista)?.[0] ?? "todos";
  const event = selectWorkspaceEvent(events, "/admin/privacidad/contactos", { evento, vista: filter });
  if (!event) return <SelectAdminEvent invalid={Boolean(evento)} />;
  const { data, error } = await client.rpc("cfp_admin_team_contacts", { e: event.id });
  if (error) throw new Error("No se pudieron consultar las autorizaciones.");
  const candidates = (data ?? []) as Candidate[];
  const authorized = candidates.filter(person => person.authorization).length;
  const visible = candidates.filter(person => filter === "todos" || Boolean(person.authorization) === (filter === "autorizados"));
  const teams = new Map<string, Candidate[]>();
  for (const person of visible) {
    const team = teams.get(person.application);
    if (team) team.push(person);
    else teams.set(person.application, [person]);
  }
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Costa_Rica", dateStyle: "short" }).format(new Date());

  return <div className="admin-stack">
    <p><Link href="/admin/privacidad">← Privacidad</Link></p>
    <section className="admin-card admin-stack" aria-labelledby="contacts-heading">
      <h2 id="contacts-heading">Contactos públicos de Equipos</h2>
      <p>{event.name} · {authorized} con autorización vigente · {candidates.length - authorized} sin autorización.</p>
      <details className="team-contact-instructions">
        <summary>Qué comprobar antes de publicar</summary>
        <p>Pide confirmación individual desde la cuenta TikTok registrada. Para menores verifica también la autorización de su responsable. Guarda el respaldo en privado y usa aquí solo una referencia que puedas localizar.</p>
        <Link href="/privacidad#contacto-equipos" target="_blank" rel="noopener noreferrer">Consultar el aviso público (nueva pestaña)</Link>
      </details>
      <nav className="analytics-periods" aria-label="Filtrar autorizaciones">
        {filters.map(([id, label]) => <Link key={id} prefetch={false}
          href={`/admin/privacidad/contactos?evento=${event.id}&vista=${id}`} aria-current={id === filter ? "page" : undefined}>
          {label} · {id === "todos" ? candidates.length : id === "autorizados" ? authorized : candidates.length - authorized}
        </Link>)}
      </nav>
      {estado === "activo" && <p role="status">Autorización registrada.</p>}
      {estado === "retirado" && <p role="status">Autorización retirada.</p>}
      {estado === "error" && <p role="alert">No se guardó el cambio. Comprueba la fecha, las referencias y que la cuenta confirmada coincida con la registrada.</p>}
      {!candidates.length && <p>Todavía no hay titulares aprobados con un perfil apto para contacto.</p>}
      {candidates.length > 0 && !visible.length && <p>No hay integrantes en esta vista.</p>}
    </section>
    {[...teams].map(([team, roster]) => <section className="admin-card team-contacts" key={team} aria-labelledby={"team-contacts-" + team}>
      <h3 id={"team-contacts-" + team}>{roster[0].team}</h3>
      {roster.map(person => <details key={person.member} id={"contact-" + person.application + "-" + person.member} open={contacto === person.application + "-" + person.member || undefined}>
      <summary>
        <strong translate="no">{person.name}</strong>
        <span>{person.captain ? "Capitán" : "Titular"} · {person.authorization ? "Autorizado" : "Sin autorización"}</span>
      </summary>
      <form className="admin-stack" action={changeTeamContact}>
        <input type="hidden" name="evento" value={event.id} />
        <input type="hidden" name="vista" value={filter} />
        <input type="hidden" name="equipo" value={person.application} />
        <input type="hidden" name="slot" value={person.member} />
        <input type="hidden" name="name" value={person.name} />
        <p>Cuenta registrada <strong translate="no">@{person.handle}</strong></p>
        {person.authorization ? <>
          <input type="hidden" name="authorization" value={person.authorization} />
          <p>Confirmada el <time dateTime={person.confirmedOn ?? undefined}>{person.confirmedOn}</time>.</p>
          <p>Referencia privada {person.reference}{person.guardianReference && " · responsable " + person.guardianReference}</p>
          <button className="trophy-button" name="operation" value="withdraw">Retirar enlace público</button>
        </> : <>
          <label>Usuario de la cuenta que confirmó <input name="confirmedAccount" required maxLength={25} autoComplete="off" /></label>
          <label>Fecha de confirmación <input type="date" max={today} name="day" required /></label>
          <label>Referencia privada de la confirmación <input name="reference" required pattern={referencePattern} minLength={8} maxLength={100} autoComplete="off" /></label>
          <label>Quién confirmó <select name="representation" required defaultValue="">
            <option value="">Elige una opción</option>
            <option value="adult">Titular adulto confirmado</option>
            <option value="guardian">Titular y responsable legal verificados</option>
          </select></label>
          <label>Referencia del responsable legal (obligatoria para menores)
            <input name="guardian" pattern={referencePattern} minLength={8} maxLength={100} autoComplete="off" />
          </label>
          <label className="admin-check"><input type="checkbox" name="verified" value="yes" required /> Verifiqué la cuenta, la autorización específica para publicar este enlace en esta edición y el respaldo indicado.</label>
          <button className="action-link" name="operation" value="authorize">Registrar autorización</button>
        </>}
      </form>
    </details>)}
    </section>)}
  </div>;
}
