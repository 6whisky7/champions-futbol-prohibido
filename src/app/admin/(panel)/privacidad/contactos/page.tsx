import Link from "next/link";
import { readAdminWorkspace, selectWorkspaceEvent } from "@/lib/admin-workspace";
import { SelectAdminEvent } from "@/components/select-admin-event";
import { changeTeamContact } from "./actions";
import { ContactLinks } from "./contact-links";

type Person = {
  slot: number; name: string; handle: string; captain: boolean; authorization: string | null;
  on: string | null; reference: string | null; guardian: string | null; withdrawn: boolean; invited: boolean; review: boolean;
};
type Team = {
  application: string; team: string; captainConfirmed: boolean; captainHandle: string | null;
  captainInvitation: boolean; people: Person[];
  declaration: { at: string; current: boolean; members: number; origin: "registration" | "captain";
    version: string; privacyVersion: string; statement: string } | null;
};
const referencePattern = String.raw`[A-Za-z0-9][A-Za-z0-9._\/\-]{7,99}`;
const date = new Intl.DateTimeFormat("es-CR", {timeZone: "America/Costa_Rica", dateStyle: "medium", timeStyle: "short" });

export default async function AdminTeamContacts({ searchParams }: {
  searchParams: Promise<{ evento?: string; estado?: string; contacto?: string }>;
}) {
  const { client, events } = await readAdminWorkspace();
  const { evento, estado, contacto } = await searchParams;
  const event = selectWorkspaceEvent(events, "/admin/privacidad/contactos", { evento });
  if (!event) return <SelectAdminEvent invalid={Boolean(evento)} />;
  const { data, error } = await client.rpc("cfp_admin_contact_overview", { e: event.id });
  if (error) throw new Error("No se pudieron consultar los contactos.");
  const teams = (data ?? []) as Team[];
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Costa_Rica", dateStyle: "short" }).format(new Date());

  return <div className="admin-stack">
    <p><Link href="/admin/privacidad">← Privacidad</Link></p>
    <section className="admin-card admin-stack">
      <h2>Contactos públicos de Equipos</h2>
      <p>{event.name} · {teams.length} {teams.length === 1 ? "equipo aprobado" : "equipos aprobados"}</p>
      <p>Gestiona la declaración por equipo. Cada titular adulto puede confirmar su enlace sin cuenta ni ficha administrativa.</p>
      <Link href="/privacidad#contacto-equipos">Consultar el aviso de contacto</Link>
      {estado === "activo" && <p role="status">Autorización con representante legal registrada.</p>}
      {estado === "retirado" && <p role="status">Enlace retirado. El estado del equipo sigue igual.</p>}
      {estado === "desbloqueado" && <p role="status">Ya puedes preparar un enlace personal. El contacto sigue privado hasta que lo confirme.</p>}
      {estado === "error" && <p role="alert">No se guardó el cambio. Revisa la declaración vigente y el respaldo privado.</p>}
      {!teams.length && <p>Todavía no hay equipos aprobados en esta edición.</p>}
    </section>
    {teams.map(team => {
      const visible = team.people.filter(person => person.authorization).length;
      const withdrawn = team.people.filter(person => person.withdrawn).length;
      const review = team.people.filter(person => person.review && !person.authorization && !person.withdrawn).length;
      const eligible = team.people.filter(person => !person.authorization && !person.withdrawn && !person.review);
      const declared = team.declaration?.current === true;
      const hasAction = team.captainConfirmed && team.captainHandle && (!declared || eligible.length > 0);
      return <section className="admin-card admin-stack team-contacts" key={team.application} aria-labelledby={"team-contacts-" + team.application}>
        <h3 id={"team-contacts-" + team.application}>{team.team}</h3>
        <p><strong>{visible} {visible === 1 ? "publicado" : "publicados"}</strong> · {team.people.length - visible} privados · {withdrawn} retirados</p>
        {review > 0 && <p>{review} {review === 1 ? "perfil requiere revisión privada" : "perfiles requieren revisión privada"}.</p>}
        <p>{declared ? "Declaración vigente" : team.declaration ? "La plantilla cambió · Falta renovar la declaración"
          : team.captainInvitation ? "Enlace del capitán pendiente" : "Sin declaración del equipo"}</p>
        {team.declaration && <details>
          <summary>Registro privado de la declaración</summary>
          <p>{date.format(new Date(team.declaration.at))} · {team.declaration.origin === "captain" ? "Capitán verificado" : "Inscripción"} · {team.declaration.members} integrantes</p>
          <p>Aviso de contacto {team.declaration.version} · Aviso general {team.declaration.privacyVersion}</p>
          <p>{team.declaration.statement}</p>
        </details>}
        {(!team.captainConfirmed || !team.captainHandle) && <p>Verifica al capitán desde Solicitudes antes de preparar un enlace.</p>}
        {hasAction && <details>
          <summary>{declared ? "Invitar a titulares adultos" : "Solicitar la declaración al capitán"}</summary>
          <ContactLinks event={event.id} team={team.application} captainHandle={team.captainHandle}
            exceptions={eligible.map(({ slot, name }) => ({ slot, name }))} purpose={declared ? "adult" : "captain"} />
        </details>}
        {team.people.map(person => <details key={person.slot} id={"contact-" + team.application + "-" + person.slot}
          open={contacto === team.application + "-" + person.slot || undefined}>
          <summary>
            <strong translate="no">{person.name}</strong>
            <span>{person.captain ? "Capitán" : "Titular"} · {person.authorization ? "Publicado" : person.withdrawn ? "Retirado" : person.review ? "Requiere revisión" : person.invited ? "Invitación pendiente" : "Privado"}</span>
          </summary>
          <p>Cuenta registrada <strong translate="no">@{person.handle}</strong></p>
          {person.withdrawn && <p>La retirada se conserva en el historial privado.</p>}
          {person.review && !person.authorization && !person.withdrawn && <form className="admin-stack" action={changeTeamContact}>
            <input type="hidden" name="evento" value={event.id} />
            <input type="hidden" name="equipo" value={team.application} />
            <input type="hidden" name="slot" value={person.slot} />
            <input type="hidden" name="confirmedAccount" value={person.handle} />
            <label className="admin-check"><input type="checkbox" name="adultVerified" value="yes" required /> Confirmé la cuenta y que su titular es mayor de edad.</label>
            <button className="trophy-button" name="operation" value="clear-hold">Permitir invitación personal</button>
          </form>}
          {!person.authorization && !person.withdrawn && !declared && <p>Hace falta la declaración vigente del equipo.</p>}
          {(person.authorization || (!person.withdrawn && declared)) && <form className="admin-stack" action={changeTeamContact}>
            <input type="hidden" name="evento" value={event.id} />
            <input type="hidden" name="equipo" value={team.application} />
            <input type="hidden" name="slot" value={person.slot} />
            <input type="hidden" name="name" value={person.name} />
            {person.authorization ? <>
              <input type="hidden" name="authorization" value={person.authorization} />
              <p>Confirmado el <time dateTime={person.on ?? undefined}>{person.on}</time> · Registro privado {person.reference}
                {person.guardian && " · Respaldo del representante " + person.guardian}.</p>
              <button className="trophy-button" name="operation" value="withdraw">Retirar enlace público</button>
            </> : <details>
              <summary>Revisar autorización con representante legal</summary>
              <p>Registra esta excepción solo cuando puedas comprobar la cuenta, la representación y la autorización expresa. Usa referencias privadas.</p>
              <label>Usuario TikTok verificado <input name="confirmedAccount" required maxLength={25} autoComplete="off" /></label>
              <label>Fecha de confirmación <input type="date" max={today} name="day" required /></label>
              <label>Referencia privada de la cuenta <input name="reference" required pattern={referencePattern} minLength={8} maxLength={100} autoComplete="off" /></label>
              <label>Referencia privada del representante <input name="guardian" required pattern={referencePattern} minLength={8} maxLength={100} autoComplete="off" /></label>
              <label className="admin-check"><input type="checkbox" name="verified" value="yes" required /> Verifiqué ambas referencias y la autorización específica para esta edición.</label>
              <button className="action-link" name="operation" value="authorize">Registrar autorización</button>
            </details>}
          </form>}
        </details>)}
      </section>;
    })}
  </div>;
}
