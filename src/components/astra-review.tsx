import { resolveClaim } from "@/app/mi-cuenta/actions";

import Link from "next/link";
import s from "./astra.module.css";
type Request = { team: string; id: string; accepted: number; count: number };
type Claim = {
  id: string;
  alias: string;
  edition: string;
  context: string;
  stage: string;
  proof: string;
};
export function AstraReview({
  event,
  data,
}: {
  event: string;
  data?: { requests?: Request[]; claims?: Claim[] };
}) {
  if (!data) return <p>Actualiza la sesión para consultar invitaciones.</p>;
  return (
    <section className={s.box} style={{ color: "#0d2646" }}>
      <h2>Invitaciones y vínculos</h2>
      {(data.requests ?? []).map((v: Request) => (
        <Link
          key={v.id}
          href={"/admin/solicitudes?evento=" + event + "&solicitud=" + v.id}
        >
          {v.team} · {v.accepted} de {v.count} aceptadas
        </Link>
      ))}
      {!data.requests?.length && <p>Sin solicitudes mixtas.</p>}
      {(data.claims ?? []).map((v: Claim) => (
        <details key={v.id}>
          <summary>
            @{v.alias} · {v.edition} ·{" "}
            {v.stage === "linked" ? "Vinculado" : "Pendiente"}
          </summary>
          <Link href={"/jugadores?id=" + v.context}>Consultar ficha</Link>
          <p>{v.proof}</p>
          <form className={s.stack} action={resolveClaim}>
            <input name="id" type="hidden" value={v.id} />
            <label>
              Motivo de la resolución
              <input required name="reason" minLength={10} maxLength={500} />
            </label>
            {v.stage === "linked" ? (
              <button name="decision" value="revoked">
                Rectificar vínculo
              </button>
            ) : (
              <>
                <label>
                  <input name="checked" type="checkbox" required />
                  Contrasté las pruebas de identidad. Un alias no basta.
                </label>
                <button name="decision" value="linked">
                  Vincular
                </button>
                <button name="decision" value="denied">
                  Denegar
                </button>
              </>
            )}
          </form>
        </details>
      ))}
    </section>
  );
}
