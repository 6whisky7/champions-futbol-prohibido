import Link from "next/link";
import { ContactConfirmation } from "./confirmation";

export const metadata = {
  title: "Confirmación de contacto | Champions Fútbol Prohibido",
  robots: { index: false, follow: false },
};

export default function ConfirmContact() {
  return <main id="contenido" className="management-page page-width">
    <h1>Confirmación de contacto</h1>
    <ContactConfirmation />
    <p><Link href="/privacidad#contacto-equipos">Aviso de privacidad y solicitudes de retirada</Link></p>
  </main>;
}
