"use client";

import Link from "next/link";
import { usePathname, useSearchParams, useRouter } from "next/navigation";
import { useState, useRef, useEffect } from "react";
import {
  LayoutDashboard, CalendarDays, Inbox, FolderOpen, Goal, ListOrdered, GitFork,
  Bell, ExternalLink, LogOut, Menu, X, Plus, Radio, ShieldCheck, MessagesSquare, ChartNoAxesCombined,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Brand } from "./brand";
import { Badge } from "./ui/badge";
import { signOut } from "@/app/admin/actions";
import type { TournamentEvent } from "@/lib/events";

const groups = [
  { label: "General", sections: [
    { label: "Torneo", path: "/admin", icon: LayoutDashboard },
    { label: "Eventos", path: "/admin/eventos", icon: FolderOpen },
  ] },
  { label: "Equipos", sections: [
    { label: "Inscripciones y equipos", path: "/admin/solicitudes", icon: Inbox },
  ] },
  { label: "Competición", sections: [
    { label: "Calendario", path: "/admin/calendario", icon: CalendarDays },
    { label: "Resultados", path: "/admin/resultados", icon: Goal },
    { label: "MVP de jornada", path: "/admin/estadisticas", icon: ChartNoAxesCombined },
    { label: "Clasificación", path: "/admin/clasificacion", icon: ListOrdered },
    { label: "Eliminatorias", path: "/admin/eliminatorias", icon: GitFork },
  ] },
  { label: "Herramientas", sections: [
    { label: "LIVE", path: "/admin/live", icon: Radio },
    { label: "Aviso de Kick", path: "/admin/kick", icon: Bell },
    { label: "Comunidad", path: "/admin/comunidad", icon: MessagesSquare },
    { label: "Analítica", path: "/admin/analitica", icon: ChartNoAxesCombined },
    { label: "Privacidad", path: "/admin/privacidad", icon: ShieldCheck },
  ] },
];
const links = groups.flatMap((group) => group.sections);
type MenuEvent = Pick<TournamentEvent, "id" | "name" | "status" | "registration_status" |
  "is_test" | "management_bucket" | "public_visibility">;
const states = { draft: "Borrador", published: "Publicado", finished: "Finalizado", cancelled: "Cancelado" };

export function AdminShell({ events, isolatedTest, children }: {
  events: MenuEvent[];
  isolatedTest: boolean;
  children: React.ReactNode;
}) {
  const path = usePathname(), params = useSearchParams(), router = useRouter();
  const [menu, setMenu] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const requested = params.getAll("evento");
  const routeEvent = path.startsWith("/admin/eventos/") ? path.split("/")[3] : undefined;
  const id = routeEvent === "nuevo" ? undefined : routeEvent ?? (requested.length === 1 ? requested[0] : undefined);
  const event = events.find((item) => item.id === id);
  const selectedId = event?.id;
  const selectable = events.filter((item) => item.id === selectedId || (
    (item.management_bucket ?? "current") === "current" && (item.public_visibility ?? "listed") === "listed"
  ));
  const [counts, setCounts] = useState<{ evento: string; pending: number } | null>(null);
  useEffect(() => {
    if (!selectedId) return;
    let controller: AbortController;
    const load = () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const query = new URLSearchParams({ evento: selectedId, vista: "menu" });
      void fetch("/api/admin/contadores?" + query, { signal: request.signal, cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) return;
          const value = await response.json() as { evento: string; pending: number };
          if (!request.signal.aborted) setCounts(value);
        })
        .catch(() => { /* Missing counts do not prevent access to the queue. */ });
    };
    load();
    window.addEventListener("cfp-admin-refresh", load);
    return () => {
      controller?.abort();
      window.removeEventListener("cfp-admin-refresh", load);
    };
  }, [selectedId]);

  const inMatch = path.startsWith("/admin/partidos/");
  const inRounds = path.endsWith("/jornadas");
  const inContacts = path === "/admin/privacidad/contactos";
  const currentPath = inMatch || inRounds ? "/admin/calendario" : routeEvent ? "/admin/eventos" : inContacts ? "/admin/privacidad" : path;
  const section = links.find((link) => link.path === currentPath);
  const title = path.endsWith("/nuevo") ? "Crear evento"
    : inMatch ? "Control del partido"
    : inRounds ? "Revisión de jornada"
    : inContacts ? "Contactos de Equipos"
    : path.endsWith("/gestion") ? "Gestión del evento"
    : path.endsWith("/exportar") ? "Exportar ensayo"
    : routeEvent ? "Configuración del evento" : section?.label ?? "Administración";
  const href = (pathname: string) => pathname + (selectedId ? "?evento=" + selectedId : "");

  function switchEvent(newId: string) {
    if (!newId) return;
    if (routeEvent || path === "/admin/eventos") {
      router.push("/admin/eventos/" + newId);
      return;
    }
    const query = new URLSearchParams(params);
    query.set("evento", newId);
    for (const key of ["partido", "jornada", "solicitud"]) query.delete(key);
    router.push((inMatch ? "/admin/calendario" : path) + "?" + query);
  }

  return <div className="admin-workspace" data-ui="admin">
    <a className="admin-skip" href="#admin-content">Saltar al contenido</a>
    <aside className="admin-sidebar" onKeyDown={(e) => {
      if (e.key === "Escape" && menu) {
        setMenu(false);
        trigger.current?.focus();
      }
    }}>
      <div className="admin-brand"><Brand href={href("/admin")} trophy /></div>
      <Button ref={trigger} variant="outline" className="admin-menu-toggle" type="button"
        onClick={() => setMenu(!menu)} aria-expanded={menu} aria-controls="admin-navigation">
        {menu ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        {menu ? "Cerrar menú" : "Menú"}
      </Button>
      <div id="admin-navigation" className={menu ? "admin-navigation is-open" : "admin-navigation"}>
        <nav aria-label="Administración">
          {groups.map(({ label, sections }) => <div className="admin-nav-group" role="group" aria-label={label} key={label}>
            <p aria-hidden="true">{label}</p>
            {sections.map(({ path: destination, label, icon: Icon }) => <Link key={destination} href={href(destination)} prefetch={false}
              aria-current={currentPath === destination ? "page" : undefined}
              onClick={() => setMenu(false)}>
              <Icon size={19} aria-hidden="true" /><span>{label}</span>
              {destination === "/admin/solicitudes" && counts && counts.evento === selectedId && <span className="admin-nav-count">
                <span className="sr-only">Pendientes </span>{counts.pending}
              </span>}
            </Link>)}
          </div>)}
        </nav>
        <div className="admin-sidebar-bottom">
          <Link href="/" target="_blank" rel="noopener noreferrer">
            <ExternalLink size={18} aria-hidden="true" /> Ver web pública
          </Link>
          <form action={signOut}>
            <Button variant="ghost" type="submit"><LogOut size={18} aria-hidden="true" /> Cerrar sesión</Button>
          </form>
        </div>
      </div>
    </aside>
    <main className="admin-body" data-operational={path === "/admin/live" || undefined}>
      <section className="admin-context" aria-label="Contexto del evento seleccionado">
        <div className="admin-context-picker">
          <label htmlFor="workspace-event">Evento activo</label>
          <select id="workspace-event" value={selectedId ?? ""} disabled={!selectable.length}
            onChange={(e) => switchEvent(e.target.value)}>
            <option value="" disabled>{selectable.length ? "Selecciona un evento" : "Sin eventos todavía"}</option>
            {selectable.map((item) => <option key={item.id} value={item.id}>
              {item.is_test == null ? "Anterior · " : item.is_test ? "Prueba · " : ""}{item.name}
            </option>)}
          </select>
        </div>
        {event && <div className="event-status-chips">
          <Badge variant="outline" data-tone={event.status === "published" ? "positive" : "neutral"}>{states[event.status]}</Badge>
          <Badge variant="outline" data-tone={event.registration_status === "open" ? "positive" : "neutral"}>
            Inscripciones {event.registration_status === "open" ? "abiertas" : "cerradas"}
          </Badge>
        </div>}
      </section>
      <header className="admin-page-heading">
        <div>
          <h1>{title}</h1>
          {event && path !== "/admin" && path !== "/admin/eventos" && <p className="guided-event-name">{event.name}</p>}
        </div>
        {path === "/admin/eventos" && <Link className="action-link" href="/admin/eventos/nuevo">
          <Plus size={20} aria-hidden="true" /> Crear evento
        </Link>}
      </header>
      <div id="admin-content" tabIndex={-1}>
        {(isolatedTest || event?.is_test === true) && <p className="test-environment">{isolatedTest ? "ENTORNO DE PRUEBA" : "DATOS DE PRUEBA"}</p>}
        {children}
      </div>
    </main>
  </div>;
}
