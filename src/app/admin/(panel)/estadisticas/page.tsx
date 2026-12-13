import styles from "@/components/individual.module.css";
import Link from "next/link";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { IndividualBoard } from "@/components/individual-board";
import { idPattern } from "@/lib/whisky-community";
import type { Individuals } from "@/lib/individual";
async function open(form: FormData) {
  "use server";
  const c = await requireOwner();
  const e = String(form.get("evento")),
    r = Number(form.get("jornada"));
  if (!idPattern.test(e) || !Number.isSafeInteger(r))
    redirect("/admin/estadisticas");
  const { error } = await c.rpc("cfp_open_day", {
    e,
    r,
    expected: Number(form.get("version")),
    reason: String(form.get("reason") ?? ""),
  });
  redirect(
    "/admin/estadisticas?evento=" +
      e +
      "&jornada=" +
      r +
      (error ? "&error=1" : "&ok=1"),
  );
}
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    evento?: string;
    jornada?: string;
    error?: string;
    ok?: string;
  }>;
}) {
  const c = await requireOwner();
  const { evento: e, jornada, error, ok } = await searchParams;
  if (!e || !idPattern.test(e))
    return <p>Selecciona un evento para revisar la jornada.</p>;
  const r = Number(jornada ?? 1);
  const res = await c.rpc("cfp_period", { e, period: "j" + r, admin: true });
  const data = res.data as Individuals | null;
  const d = data?.poll;
  if (!data || !d)
    return (
      <section className="admin-surface">
        <h2>Sin jornada disponible</h2>
        <p>
          {res.error
            ? "Vuelve a consultar la jornada."
            : "Comprueba la activación del piloto y el calendario de esta edición."}
        </p>
      </section>
    );
  const ready =
    d.closed && !d.pending && !d.missing && data.players.some((p) => p.m);
  return (
    <div className="admin-editor">
      {error && (
        <p role="alert">
          No se pudo abrir. Revisa la versión y el estado del evento.
        </p>
      )}
      {ok && d.phase === "open" && <p role="status">Apertura registrada.</p>}
      <IndividualBoard data={data} e={e} owner />
      <section className="admin-surface">
        <h2>Versión {d.version || "pendiente"}</h2>
        {["pending", "review"].includes(d.phase) &&
          (ready ? (
            <form action={open} className={styles.opening}>
              <input type="hidden" name="evento" value={e} />
              <input type="hidden" name="jornada" value={r} />
              <input type="hidden" name="version" value={d.version} />
              {d.version > 0 && (
                <label>
                  Motivo de reapertura
                  <input
                    placeholder="¿Qué cambió en la jornada?"
                    name="reason"
                    required
                    minLength={3}
                    maxLength={300}
                  />
                </label>
              )}
              <p>
                Se inicia una ventana nueva de 24 horas sin votos anteriores. El
                empate reparte el premio y cero votos deja la jornada sin
                ganador.
              </p>
              <button className="trophy-button" type="submit">
                Abrir votación por 24 horas
              </button>
            </form>
          ) : (
            <p>
              Para abrir, cierra la jornada y confirma los MVP de todos los
              partidos deportivos. Debe haber al menos una candidatura.
            </p>
          ))}
        <Link href={"/admin/eventos/" + e + "/jornadas?jornada=" + r}>
          Revisar cierre de jornada
        </Link>
      </section>
    </div>
  );
}
