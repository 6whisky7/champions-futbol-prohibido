import Link from "next/link";
import type { League } from "@/lib/league/types";

export function LeagueEligibility({ data, eventId }: { data: League; eventId: string }) {
  const count = data.eligibility;
  if (!count) return null;
  return <aside className="admin-surface closure-review">
    <h2>{count.missing ? "Faltan equipos para las eliminatorias" : "Equipos de la liguilla"}</h2>
    <p>
      Al iniciar: {count.admitted} · Aprobados ahora: {count.approved} · Activos: {count.active} ·
      Descalificados: {count.disqualified} · Elegibles: {count.eligible} para {count.required} plazas
    </p>
    {count.missing > 0 && <>
      <p role="status">
        Faltan {count.missing} {count.missing === 1 ? "equipo elegible" : "equipos elegibles"}.
        El formato exige el cuadro completo. El calendario y las sanciones se conservan.
      </p>
      <p>Si hay un error de registro, revisa el historial y la evidencia antes de decidir. El reglamento actual no prevé sustitutos ni pases libres en este punto. Puedes dejar la edición en revisión o tramitar su cancelación con confirmación y motivo.</p>
      <Link href={"/admin/eventos/" + eventId + "?opciones=1#event-maintenance-controls"}>Revisar las opciones del evento</Link>
    </>}
  </aside>;
}
