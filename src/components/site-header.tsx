"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { chapizzaUrl } from "@/lib/community";
import { KickNotice } from "./kick-notice";
import { Brand } from "./brand";
import { Button } from "./ui/button";
import { cn } from "@/lib/utils";

export function SiteHeader({ publicTheme = true }: { publicTheme?: boolean }) {
  const pathname = usePathname();
  const [eventPath, setEventPath] = useState<string>();
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!publicTheme && !pathname.startsWith("/eventos")) return;
    const controller = new AbortController();
    void fetch("/evento-actual?consulta=1", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const { id } = await response.json() as { id: string | null };
        setEventPath(id ? "/eventos/" + id : undefined);
      })
      .catch(() => { /* The server redirect remains available. */ });
    return () => controller.abort();
  }, [pathname, publicTheme]);

  const isUnder = (href: string) => pathname === href || pathname.startsWith(href + "/");
  const existingEvent = Boolean(eventPath && isUnder(eventPath));
  const links = [
    { href: "/", label: "Inicio", current: pathname === "/" },
    { href: "/eventos", label: "Eventos", current: !existingEvent && isUnder("/eventos") },
    { href: eventPath ?? "/evento-actual", label: "Evento actual", current: existingEvent },
    { href: "/escudos", label: "Escudos", current: isUnder("/escudos") },
    { href: "/como-se-juega", label: "Reglas", current: isUnder("/como-se-juega") },
    { href: "/campeones", label: "Campeones", current: isUnder("/campeones") },
    ...(!publicTheme ? [{ href: "/#comunidad", label: "Comunidad", current: false }] : []),
  ];
  return (
    <>
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <header className="site-header" data-public-theme={publicTheme || undefined}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            trigger.current?.focus();
          }
        }}>
        <div className="page-width header-inner">
          <Brand trophy={publicTheme} />
          <Button ref={trigger} className="menu-trigger" variant="ghost" aria-expanded={open}
            aria-controls="main-navigation" onClick={() => setOpen(!open)}>
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
            <span>{open ? "Cerrar" : "Menú"}</span>
          </Button>
          <nav id="main-navigation" aria-label="Navegación principal" className={cn("main-nav", open && "is-open")}>
            {links.map(({ href, label, current }) => <a key={label} href={href}
              aria-current={current ? "page" : undefined} onClick={() => setOpen(false)}>{label}</a>)}
          </nav>
          {publicTheme && <a className="chapizza-link" href={chapizzaUrl} target="_blank" rel="noopener noreferrer">
            La Chapizza <ArrowUpRight aria-hidden="true" /><span className="sr-only"> (abre otra pestaña)</span>
          </a>}
        </div>
      </header>
      {publicTheme && <>
        <div className="public-brand-field" inert aria-hidden="true">
          {(["kick", "tiktok", "kick", "tiktok", "kick"] as const).map((platform, index) => (
            <span className="public-brand-stamp" data-platform={platform} key={index} />
          ))}
        </div>
        <KickNotice />
      </>}
    </>
  );
}
