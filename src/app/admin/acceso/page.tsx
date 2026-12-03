import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { signOut } from "@/app/admin/actions";
import { Brand } from "@/components/brand";
export const dynamic = "force-dynamic";
export default async function Access({ searchParams }: { searchParams: Promise<{ estado?: string }> }) {
  const { estado } = await searchParams;
  return <main className="admin-access page-width">
    <div>
      <Brand trophy />
      <h1>Acceso del propietario</h1>
      <p>Recibe por correo tu enlace para administrar el torneo.</p>
      {estado && <p role="alert">{estado === "sin-permiso" ? "Esta cuenta no tiene permisos administrativos." : "El enlace no es válido o ha vencido. Solicita uno nuevo."}</p>}
      <LoginForm />
      <div className="admin-action-row">
        <Link className="plain-link" href="/">Volver al inicio</Link>
        <form action={signOut}><button className="trophy-button" type="submit">Cerrar sesión</button></form>
      </div>
    </div>
  </main>;
}
