"use client";

import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export default function PublicDataError({ retry }: { retry: () => void }) {
  return <>
    <SiteHeader />
    <main id="contenido" tabIndex={-1} className="page-width management-page">
      <section className="public-event-empty">
        <h1>No pudimos cargar la competición</h1>
        <p role="status">Puedes volver a intentarlo o regresar a la lista de eventos.</p>
        <div className="hero-actions">
          <button className="action-link" type="button" onClick={retry}>Reintentar</button>
          <Link href="/eventos" className="plain-link">Ver eventos</Link>
        </div>
      </section>
    </main>
    <SiteFooter />
  </>;
}
