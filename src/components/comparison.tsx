import Image from "next/image";
import { rate, type Club } from "@/lib/individual";
import s from "./sports.module.css";
export function ClubName({ club }: { club: Club }) {
  return (
    <span className={s.club}>
      <Image
        alt=""
        unoptimized
        width={36}
        height={36}
        src={"/escudos-mini/" + club.crest + ".png"}
      />
      {club.name}
    </span>
  );
}
export function Comparison({
  a,
  b,
  preview = false,
}: {
  a: Club;
  b: Club;
  preview?: boolean;
}) {
  function row(
    label: string,
    l: string | number | null,
    r: string | number | null,
    lead = 0,
  ) {
    return (
      <tr key={label}>
        <td data-best={lead > 0}>{l ?? "—"}</td>
        <th scope="row">{label}</th>
        <td data-best={lead < 0}>{r ?? "—"}</td>
      </tr>
    );
  }
  const gf = Number(a.gf) * b.pj - Number(b.gf) * a.pj,
    gc = Number(b.gc) * a.pj - Number(a.gc) * b.pj;
  const winner = (n: number) => (!n ? "Iguales" : n > 0 ? a.name : b.name);
  return (
    <div className={s.compare}>
      <table
        aria-label={preview ? "Antes del partido" : "Comparativa de equipos"}
      >
        <thead>
          <tr>
            <th scope="col">
              <ClubName club={a} />
            </th>
            <th scope="col">{preview ? "Antes del partido" : "Comparativa"}</th>
            <th scope="col">
              <ClubName club={b} />
            </th>
          </tr>
        </thead>
        <tbody>
          {row("PJ", a.pj, b.pj)}
          {row("Goles a favor", a.gf, b.gf)}
          {row("Goles recibidos", a.gc, b.gc)}
          {row(
            "Goles por partido",
            rate(Number(a.gf), a.pj),
            rate(Number(b.gf), b.pj),
            gf,
          )}
          {row(
            "Recibidos por partido",
            rate(Number(a.gc), a.pj),
            rate(Number(b.gc), b.pj),
            gc,
          )}
        </tbody>
      </table>
      {a.pj && b.pj ? (
        <div className={s.verdict}>
          <span>
            Mejor ataque <b>{winner(gf)}</b>
          </span>
          <span>
            Menos recibidos por partido <b>{winner(gc)}</b>
          </span>
        </div>
      ) : (
        <p>
          Sin partidos previos
          {a.pj || b.pj ? " · " + (a.pj ? b.name : a.name) : ""}
        </p>
      )}
    </div>
  );
}
