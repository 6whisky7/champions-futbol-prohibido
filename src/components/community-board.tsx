"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus, ThumbsDown, ThumbsUp } from "lucide-react";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import { useCommunityCommand } from "./use-community-command";
import { ideasCategories, ideaSorts, ideaStates, reportReasons, type CommunityList, type Idea } from "@/lib/whisky-community";

const emptyIdea = { title: "", body: "", category: "" };

function SuggestIdea({ onPublished }: { onPublished: (held: boolean) => void }) {
  const { busy, send } = useCommunityCommand();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(emptyIdea);
  const [error, setError] = useState("");
  const category = useRef<HTMLSelectElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const result = await send<{ held: boolean }>("suggest", draft);
    if (!result) return;
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setDraft(emptyIdea);
    setOpen(false);
    onPublished(result.value.held);
  }
  return <Dialog open={open} onOpenChange={value => { if (!busy) { setError(""); setOpen(value); } }}>
    <DialogTrigger render={<Button ref={trigger} className="action-link" type="button" />}>
      <Plus data-icon="inline-start" aria-hidden="true" /> ¿Tienes una idea? Propónla
    </DialogTrigger>
    <DialogContent className="community-suggestion-dialog" showCloseButton={false} initialFocus={category} finalFocus={trigger}>
      <DialogHeader>
        <DialogTitle>Propón una idea</DialogTitle>
        <DialogDescription>Escribe sin enlaces ni datos personales. Las ideas se retiran después de 90 días.</DialogDescription>
      </DialogHeader>
      <form className="event-form" onSubmit={(e) => void submit(e)}>
        <label>Categoría <select ref={category} name="category" required value={draft.category} onChange={e => setDraft({ ...draft, category: e.target.value })}>
          <option value="" disabled>Elige una categoría</option>
          {Object.entries(ideasCategories).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Título <input name="title" required minLength={5} maxLength={80} value={draft.title} onChange={e => setDraft({ ...draft, title: e.target.value })} /></label>
        <div className="community-proposal-field">
          <label htmlFor="community-idea-body">Propuesta</label>
          <textarea id="community-idea-body" name="body" required minLength={15} maxLength={500} rows={4} value={draft.body} onChange={e => setDraft({ ...draft, body: e.target.value })} />
        </div>
        <Link href="/privacidad#comunidad-privacidad" prefetch={false}>Privacidad de Comunidad</Link>
        {error && <p className="save-status" role="alert">{error}</p>}
        <div className="community-dialog-actions">
          <DialogClose render={<Button variant="outline" type="button" disabled={busy} />}>Cancelar</DialogClose>
          <Button className="action-link" disabled={busy} type="submit">{busy ? "Enviando…" : "Publicar idea"}</Button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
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
    <div className="community-idea-result">
      <p>{total ? Math.round(100 * counts.positive / total) + " % de apoyo" : "Sin votos todavía"}</p>
      {voting && idea.state === "voting" ? <div className="guided-actions" role="group" aria-label={"Votar en " + idea.title}>
        <button className="community-vote" type="button" disabled={busy} aria-pressed={choice === 1}
          onClick={() => void vote(1)}><ThumbsUp size={17} aria-hidden="true" /> A favor · {counts.positive}</button>
        <button className="community-vote" type="button" disabled={busy} aria-pressed={choice === -1}
          onClick={() => void vote(-1)}><ThumbsDown size={17} aria-hidden="true" /> En contra · {counts.negative}</button>
      </div> : <p>{counts.positive} a favor · {counts.negative} en contra</p>}
    </div>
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
  const [submission, setSubmission] = useState("");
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
  return <section className="community-feed" aria-labelledby="community-feed-heading">
      <div className="community-feed-heading">
        <div><h2 id="community-feed-heading">Ideas de la comunidad</h2>
        {data && !loading && !problem && <p>{data.ideas.length} {data.ideas.length === 1 ? "propuesta" : "propuestas"} en esta página</p>}</div>
        <div className="community-feed-controls"><label>Ordenar <select value={filters.sort} onChange={(e) => move(e.target.value, 0)}>
          {Object.entries(ideaSorts).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        {data?.suggestions && <SuggestIdea onPublished={held => {
          setSubmission(held ? "Recibimos tu propuesta. Se publicará si supera la revisión."
            : "Propuesta publicada. El listado puede tardar unos segundos en actualizarse.");
          if (!held) move("recent", 0);
        }} />}</div>
      </div>
      {data && !data.suggestions && <p>El envío de nuevas ideas está pausado.</p>}
      {submission && <p className="save-status" role="status">{submission}</p>}
      {data?.votes && <p className="admin-note">Puedes cambiar de opinión durante 24 h. Después puedes volver a votar, hasta cinco veces por idea.</p>}
      <div className="community-feed-results" aria-busy={loading}>
      {loading ? <p role="status">Consultando propuestas…</p> : problem ? <div role="alert">
        <p>{problem}</p><button className="trophy-button" type="button" onClick={() => { setLoading(true); setRetry(retry + 1); }}>Reintentar</button>
      </div> : data && <>
        {data.ideas.length ? <div className="community-idea-grid">{data.ideas.map((idea) => <IdeaCard key={idea.id} idea={idea} voting={data.votes} />)}</div>
          : <p className="community-card">{filters.sort === "done" ? "Todavía no hay ideas realizadas." : "Todavía no hay propuestas en esta vista."}</p>}
        {(filters.page > 0 || data.more) && <nav className="guided-actions" aria-label="Páginas de ideas">
          <button className="trophy-button" type="button" disabled={filters.page === 0} onClick={() => move(filters.sort, filters.page - 1)}>Anterior</button>
          <span>Página {filters.page + 1}</span>
          <button className="trophy-button" type="button" disabled={!data.more || filters.page >= 49} onClick={() => move(filters.sort, filters.page + 1)}>Siguiente</button>
        </nav>}
      </>}
      </div>
    </section>;
}
