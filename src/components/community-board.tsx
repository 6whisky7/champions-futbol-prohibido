"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { Badge } from "./ui/badge";
import { useCommunityCommand } from "./use-community-command";
import { ideasCategories, ideaSorts, ideaStates, reportReasons, type CommunityList, type Idea } from "@/lib/whisky-community";

function SuggestIdea() {
  const { busy, send } = useCommunityCommand();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const fields = new FormData(form);
    const result = await send<{ held: boolean }>("suggest", {
      title: String(fields.get("title")), body: String(fields.get("body")), category: String(fields.get("category")),
    });
    if (!result) return;
    if (!result.ok) {
      setNotice({ text: result.message, error: true });
      return;
    }
    form.reset();
    setNotice({ text: result.value.held ? "Recibimos tu propuesta. Se publicará si supera la revisión."
      : "Propuesta publicada. Ya está en votación. El listado puede tardar unos segundos en actualizarse." });
  }
  return <section className="community-card">
    <h2>Propón una idea</h2>
    <p>Escribe una propuesta sin enlaces ni datos personales. Las ideas se retiran después de 90 días.</p>
    <form className="event-form" onSubmit={(e) => void submit(e)}>
      <label>Categoría <select name="category" required defaultValue="">
        <option value="" disabled>Elige una categoría</option>
        {Object.entries(ideasCategories).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
      </select></label>
      <label>Título <input name="title" required minLength={5} maxLength={80} /></label>
      <label>Propuesta <textarea name="body" required minLength={15} maxLength={500} rows={4} /></label>
      <Link href="/privacidad#comunidad-privacidad" prefetch={false}>Privacidad de Comunidad</Link>
      <button className="action-link" disabled={busy} type="submit">{busy ? "Enviando…" : "Publicar idea"}</button>
      {notice && <p className="save-status" role={notice.error ? "alert" : "status"}>{notice.text}</p>}
    </form>
  </section>;
}

function IdeaCard({ idea, voting }: { idea: Idea; voting: boolean }) {
  const { busy, send } = useCommunityCommand();
  const [receipt, setReceipt] = useState<{ positive: number; negative: number }>();
  const [choice, setChoice] = useState<number>();
  const [message, setMessage] = useState<{ text: string; error?: boolean }>();
  const [reported, setReported] = useState(false);
  const counts = receipt ?? idea;
  const total = counts.positive + counts.negative;
  async function vote(direction: 1 | -1) {
    const result = await send<{ positive: number; negative: number }>("vote", { id: idea.id, direction });
    if (!result) return;
    if (result.ok) {
      setChoice(direction);
      setReceipt(result.value);
    }
    setMessage({ text: result.ok ? "Voto registrado." : result.message, error: !result.ok });
  }
  async function report(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const result = await send("report", { id: idea.id, reason: String(fields.get("reason")) });
    if (!result) return;
    setReported(result.ok);
    setMessage({ text: result.ok ? "Reporte recibido." : result.message, error: !result.ok });
  }
  return <article className="community-card community-idea">
    <div className="community-meta"><span>{ideasCategories[idea.category]}</span>
      <Badge variant="outline" data-tone={idea.state === "done" ? "positive" : "neutral"}>{ideaStates[idea.state]}</Badge></div>
    <h3>{idea.title}</h3>
    <p className="idea-body">{idea.body}</p>
    <p className="community-meta">{total} {total === 1 ? "voto emitido" : "votos emitidos"}
      {total > 0 && <span> · {Math.round(100 * counts.positive / total)} % de apoyo</span>}</p>
    {voting && idea.state === "voting" ? <div className="guided-actions" role="group" aria-label={"Votar en " + idea.title}>
      <button className="trophy-button" type="button" disabled={busy} aria-pressed={choice === 1}
        onClick={() => void vote(1)}>A favor · {counts.positive}</button>
      <button className="trophy-button" type="button" disabled={busy} aria-pressed={choice === -1}
        onClick={() => void vote(-1)}>En contra · {counts.negative}</button>
    </div> : <p>{counts.positive} a favor · {counts.negative} en contra</p>}
    {!reported && <details className="community-report">
      <summary>Reportar</summary>
      <form className="event-form" onSubmit={(e) => void report(e)}>
        <label>Motivo del reporte <select name="reason" required defaultValue="">
          <option value="" disabled>Selecciona un motivo</option>
          {Object.entries(reportReasons).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <button className="trophy-button" type="submit" disabled={busy}>Enviar reporte</button>
      </form>
    </details>}
    {message && <p className="save-status" role={message.error ? "alert" : "status"}>{message.text}</p>}
  </article>;
}

export function CommunityBoard() {
  const [filters, setFilters] = useState({ sort: "recent", page: 0 });
  const [data, setData] = useState<CommunityList>();
  const [problem, setProblem] = useState("");
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const request = new AbortController();
    fetch("/api/comunidad?" + new URLSearchParams({ orden: filters.sort, pagina: String(filters.page) }), { signal: request.signal })
      .then(async (response) => {
        if (!response.ok) throw Error("unavailable");
        const payload = await response.json() as CommunityList;
        if (!request.signal.aborted) { setData(payload); setProblem(""); }
      })
      .catch(() => { if (!request.signal.aborted) setProblem("No se pudieron consultar las propuestas."); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [filters, retry]);
  function move(sort: string, page: number) {
    setLoading(true);
    setFilters({ sort, page });
  }
  return <div className="community-columns">
    <div>{data?.suggestions ? <SuggestIdea /> : data && <section className="community-card">
      <h2>Propuestas de la comunidad</h2><p>El envío de nuevas ideas está pausado.</p>
    </section>}</div>
    <section className="community-feed" aria-busy={loading} aria-labelledby="community-feed-heading">
      <div className="community-feed-heading">
        <h2 id="community-feed-heading">Ideas</h2>
        <label>Ordenar <select value={filters.sort} onChange={(e) => move(e.target.value, 0)}>
          {Object.entries(ideaSorts).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
      </div>
      {data?.votes && <p className="admin-note">Puedes cambiar de opinión durante 24 h. Después puedes volver a votar, hasta cinco veces por idea.</p>}
      {loading ? <p role="status">Consultando propuestas…</p> : problem ? <div role="alert">
        <p>{problem}</p><button className="trophy-button" type="button" onClick={() => { setLoading(true); setRetry(retry + 1); }}>Reintentar</button>
      </div> : data && <>
        {data.ideas.length ? data.ideas.map((idea) => <IdeaCard key={idea.id} idea={idea} voting={data.votes} />)
          : <p className="community-card">{filters.sort === "done" ? "Todavía no hay ideas realizadas." : "Todavía no hay propuestas en esta vista."}</p>}
        {(filters.page > 0 || data.more) && <nav className="guided-actions" aria-label="Páginas de ideas">
          <button className="trophy-button" type="button" disabled={filters.page === 0} onClick={() => move(filters.sort, filters.page - 1)}>Anterior</button>
          <span>Página {filters.page + 1}</span>
          <button className="trophy-button" type="button" disabled={!data.more || filters.page >= 49} onClick={() => move(filters.sort, filters.page + 1)}>Siguiente</button>
        </nav>}
      </>}
    </section>
  </div>;
}
