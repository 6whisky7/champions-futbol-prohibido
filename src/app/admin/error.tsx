"use client";
import Link from "next/link";
export default function AdminError({ retry }: { retry: () => void }) {
  return <main className="admin-error page-width"><section>
    <h1>No pudimos cargar el panel</h1>
    <p>Comprueba tu conexión y vuelve a intentarlo.</p>
    <div className="admin-action-row">
      <button className="action-link" type="button" onClick={retry}>Volver a intentar</button>
      <Link className="plain-link" href="/admin/acceso">Ir al acceso</Link>
    </div>
  </section></main>;
}
