import Link from "next/link";
import { requireOwner } from "@/lib/owner";
import { eventDate } from "@/lib/events";
import { CommunityModerationForm } from "@/components/community-moderation-form";
import { ideasCategories, ideaStates, reportReasons, type CommunityFlags, type Idea } from "@/lib/whisky-community";

type ModerationIdea = Idea & { reviewed_at: string | null; pending_reports: number; reports: { reason: keyof typeof reportReasons; reviewed: boolean }[] };

export default async function CommunityAdmin({ searchParams }: { searchParams: Promise<{ orden?: string; pagina?: string }> }) {
  const client = await requireOwner();
  const search = await searchParams;
  const sort = search.orden === "reports" || search.orden === "votes" ? search.orden : "recent";
  const page = /^\d{1,2}$/.test(search.pagina ?? "") ? Math.min(Number(search.pagina), 49) : 0;
  const { data, error } = await client.rpc("cfp_community_admin", { order_by: sort, page });
  if (error || !data) return <p role="alert">No se pudo consultar Comunidad. Vuelve a cargar la página.</p>;
  const { flags, ideas } = data as { flags: CommunityFlags; ideas: ModerationIdea[] };
  const choices = [["recent", "Recientes"], ["votes", "Más votos"], ["reports", "Reportes pendientes"]];
  return <div className="community-admin">
    <section className="admin-surface">
      <h2>Disponibilidad pública</h2><p>Activa o pausa cada función sin afectar al torneo.</p>
      <CommunityModerationForm key={JSON.stringify(flags)}>
        <input type="hidden" name="operation" value="flags" />
        <legend className="sr-only">Participación pública</legend>
        <label className="management-ack"><input type="checkbox" name="suggestions" defaultChecked={flags.suggestions} /> Nuevas propuestas</label>
        <label className="management-ack"><input type="checkbox" name="votes" defaultChecked={flags.votes} /> Votos en propuestas</label>
        <label className="management-ack"><input type="checkbox" name="predictions" defaultChecked={flags.predictions} /> Predicciones de partidos</label>
        <button type="submit" className="action-link">Guardar disponibilidad</button>
      </CommunityModerationForm>
    </section>
    <section className="admin-surface" aria-labelledby="moderation-heading">
      <h2 id="moderation-heading">Ideas y reportes</h2>
      <nav className="guided-actions" aria-label="Orden de moderación">
        {choices.map(([id, name]) => <Link key={id} className="trophy-button" aria-current={id === sort ? "page" : undefined}
          href={"/admin/comunidad?orden=" + id}>{name}</Link>)}
      </nav>
      {ideas.length === 0 && <p>Todavía no hay propuestas.</p>}
      <div className="community-admin-ideas">{ideas.slice(0, 12).map((idea) => <article className="community-card" key={idea.id}>
        <p className="community-meta">{ideasCategories[idea.category]} · {ideaStates[idea.state]} · {eventDate(idea.created_at)}</p>
        <h3>{idea.title}</h3><p className="idea-body">{idea.body}</p>
        <p>{idea.positive} a favor · {idea.negative} en contra · {idea.pending_reports} reportes pendientes</p>
        {idea.reviewed_at && <p>Vista el {eventDate(idea.reviewed_at)}</p>}
        {idea.reports.length > 0 && <details><summary>Revisar motivos de los reportes</summary>
          <ul>{idea.reports.map((r, index) => <li key={index}>{reportReasons[r.reason]}{r.reviewed && " · Visto"}</li>)}</ul>
        </details>}
        <CommunityModerationForm>
          <input type="hidden" name="idea" value={idea.id} />
          <div className="guided-actions">
            <button className="trophy-button" type="submit" name="operation" value="review">Marcar como vista y revisar reportes</button>
          </div>
        </CommunityModerationForm>
        <CommunityModerationForm key={idea.state}>
          <input type="hidden" name="idea" value={idea.id} />
          <label>Cambiar estado <select name="operation" defaultValue={idea.state}>
            {Object.entries(ideaStates).map(([state, name]) => <option key={state} value={state}>{name}</option>)}
          </select></label>
          <button type="submit" className="action-link">Guardar estado</button>
        </CommunityModerationForm>
      </article>)}</div>
      <nav className="guided-actions" aria-label="Páginas de moderación">
        {page > 0 && <Link href={"/admin/comunidad?orden=" + sort + "&pagina=" + (page - 1)}>Anterior</Link>}
        {ideas.length > 12 && page < 49 && <Link href={"/admin/comunidad?orden=" + sort + "&pagina=" + (page + 1)}>Siguiente</Link>}
      </nav>
    </section>
  </div>;
}
