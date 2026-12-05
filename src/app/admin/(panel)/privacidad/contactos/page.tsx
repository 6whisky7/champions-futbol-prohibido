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

export default async function AdminTeamContacts({ searchParams }: {
  searchParams: Promise<{ evento?: string; estado?: string; contacto?: string }>;
}) {
  const { client, events } = await readAdminWorkspace();
  const { evento, estado, contacto } = await searchParams;
  const event = selectWorkspaceEvent(events, "/admin/privacidad/contactos", { evento });
  if (!event) return <SelectAdminEvent invalid={Boolean(evento)} />;
  const { data, error } = await client.rpc("cfp_admin_team_contacts", { e: event.id });
  if (error) throw new Error("No se pudieron consultar las autorizaciones.");
  const candidates = (data ?? []) as Candidate[];
  const authorized = candidates.filter(person => person.authorization).length;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Costa_Rica", dateStyle: "short" }).format(new Date());

  return <div className="admin-stack">
    <p><Link href="/admin/privacidad">← Privacidad</Link></p>
    <section className="admin-card admin-stack" aria-labelledby="contacts-heading">
      <h2 id="contacts-heading">Contactos públicos de Equipos</h2>
      <p>{event.name} · {authorized} con autorización vigente · {candidates.length - authorized} sin autorización.</p>
      <p>Pide confirmación individual desde la cuenta TikTok registrada. Para menores verifica también la autorización de su responsable. Guarda en privado el respaldo y registra aquí solo una referencia que puedas localizar.</p>
      <Link href="/privacidad#contacto-equipos" target="_blank" rel="noopener noreferrer">Ver cómo autorizar o retirar un perfil (nueva pestaña)</Link>
      {estado === "activo" && <p role="status">Autorización registrada.</p>}
      {estado === "retirado" && <p role="status">Autorización retirada.</p>}
      {estado === "error" && <p role="alert">No se guardó el cambio. Comprueba la fecha, las referencias y que la cuenta confirmada coincida con la registrada.</p>}
      {!candidates.length && <p>Todavía no hay titulares aprobados con un perfil apto para contacto.</p>}
    </section>
    {candidates.map(person => <details className="admin-card" key={person.application + "-" + person.member} id={"contact-" + person.application + "-" + person.member} open={contacto === person.application + "-" + person.member || undefined}>
      <summary>{person.team} · {person.name} · {person.captain ? "Capitán" : "Titular"} · {person.authorization ? "Autorizado" : "Sin autorización"}</summary>
      <form className="admin-stack" action={changeTeamContact}>
        <input type="hidden" name="evento" value={event.id} />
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
  </div>;
}
