import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { Crown, Shirt, List, ArrowUpRight, Shield, Goal } from "lucide-react";
import {
  categories,
  podium,
  rate,
  type Category,
  type Individuals,
  type PlayerLine,
  type Club,
} from "@/lib/individual";
import { ClubName, Comparison } from "./comparison";
import s from "./sports.module.css";
type Props = { data: Individuals; period: string };
const codes = ["s", "m", "g", "a"] as const;
const titles = ["Paradas destacadas", "MVP oficial", "Goles", "Asistencias"];
function leaders(mask: number) {
  return titles.filter((_, i) => mask & (1 << i)).join(" · ");
}
function TeamLeaders({ teams, attack }: { teams: Club[]; attack: boolean }) {
  const key = attack ? "gf" : "gc";
  const sorted = teams
    .filter((t) => t.pj > 0)
    .sort(
      (a, b) =>
        (Number(a[key]) * b.pj - Number(b[key]) * a.pj) * (attack ? -1 : 1),
    );
  return (
    <section className={s.sheet}>
      <h3>
        {attack ? <Goal /> : <Shield />}
        {attack ? "Mejor ataque" : "Mejor defensa"}
      </h3>
      {sorted
        .filter(
          (t) =>
            Number(t[key]) * sorted[0].pj === Number(sorted[0][key]) * t.pj,
        )
        .map((t) => (
          <div className={s.row} key={t.crest}>
            <ClubName club={t} />
            <span>
              <strong>{rate(Number(t[key]), t.pj)}</strong>
              <small>
                {t[key]} {attack ? "GF" : "GC"} · {t.pj} PJ
                {t.pj === 1 ? " · Muestra pequeña" : ""}
              </small>
            </span>
          </div>
        ))}
      <p>{attack ? "Goles a favor" : "Goles recibidos"} por partido</p>
    </section>
  );
}
export function Overview({
  data,
  e,
  period,
  ranking,
}: {
  data: Individuals;
  e: string;
  period: string;
  ranking: (k: Category) => string;
}) {
  const teams = data.teams ?? [];
  const archived = data.archiveRevision !== undefined;
  const [pair, pick] = useState([0, 1]);
  const club = (id: string) => teams.find((t) => t.crest === id);
  const select = (side: number) => (
    <label>
      {side === 0 ? "Equipo A" : "Equipo B"}
      <select
        value={pair[side]}
        onChange={(ev) =>
          pick(pair.map((v, i) => (i === side ? Number(ev.target.value) : v)))
        }
      >
        {teams.map((t, i) => (
          <option key={t.crest} value={i} disabled={pair[1 - side] === i}>
            {t.name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <div className={s.scoreboard}>
        <div>
          <small>{period}</small>
          <h2>
            {data.sports ? "El torneo en cifras" : "Sin partidos disputados"}
          </h2>
        </div>
        {[
          [data.sports, archived ? "Resultados oficiales" : "Partidos"],
          [data.goals, archived ? "Goles en marcadores" : "Goles"],
          [rate(data.goals ?? 0, data.sports), archived ? "Goles por resultado" : "Goles por partido"],
        ].map(([x, k]) => (
          <div key={k}>
            <b>{x}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>
      <p className={s.cover}>
        {archived
          ? `${data.games} de ${data.sports} resultados con registros recuperados · ${data.credited} de ${data.goals} goles con autor acreditado en el archivo.`
          : `${data.games} de ${data.sports} actas conciliadas · ${data.credited} de ${data.goals} goles con autor confirmado.`}
        {data.sports > 0 && data.sports < 3 ? " Muestra pequeña." : ""}
      </p>
      {data.sports > 0 && (
        <div className={s.halves}>
          <TeamLeaders teams={teams} attack />
          <TeamLeaders teams={teams} attack={false} />
          <section className={s.sheet}>
            <h3>Partidos con más goles</h3>
            {data.best?.map((m) => {
              const home = club(m.h),
                away = club(m.a);
              return home && away ? (
                <Link
                  prefetch={false}
                  className={s.duel}
                  key={m.match}
                  href={archived ? "/jugadores?partido=" + m.match : "/eventos/" + e + "/partidos/" + m.match}
                >
                  <ClubName club={home} />
                  <b>
                    {m.hg}–{m.ag}
                  </b>
                  <ClubName club={away} />
                </Link>
              ) : null;
            })}
          </section>
          <section className={s.sheet}>
            <h3>Récords individuales</h3>
            {(Object.keys(categories) as Category[])
              .filter((k) => k !== "c" || (!archived && !data.period?.startsWith("k")))
              .map((k) => {
                const first = podium(
                  data.players,
                  k,
                  true,
                  data.games < data.sports,
                ).lines.filter((l) => l.rank === 1);
                return (
                  <Link
                    prefetch={false}
                    key={k}
                    href={ranking(k)}
                    className={s.row}
                  >
                    <div>
                      <small>{categories[k]}</small>
                      {first.length
                        ? first.map((l) => l.p.name).join(" · ")
                        : "Sin registro positivo"}
                      {((k !== "c" &&
                        (data.games < data.sports ||
                          data.players.some((p) => p.partial.includes(k)))) ||
                        first.some(
                          (l) => l.provisional || l.p.partial.includes(k),
                        )) && <small>Provisional</small>}
                    </div>
                    <b>
                      {first[0]?.p[k] ?? "—"} <ArrowUpRight size={16} />
                    </b>
                  </Link>
                );
              })}
          </section>
        </div>
      )}
      {teams.length > 1 && (
        <section className={s.sheet}>
          <h3>Comparar equipos</h3>
          <div className={s.pair}>
            {select(0)}
            {select(1)}
          </div>
          <Comparison a={teams[pair[0]]} b={teams[pair[1]]} />
        </section>
      )}
    </>
  );
}
function Portrait({ p }: { p: PlayerLine }) {
  const [bad, fail] = useState(false);
  return (
    <span className={s.face}>
      {bad ? (
        p.name.slice(0, 2)
      ) : (
        <Image
          unoptimized
          width={96}
          height={96}
          alt=""
          onError={() => fail(true)}
          src={
            "/avatares/v1/" +
            p.crest +
            "-" +
            (parseInt(p.key.slice(0, 4), 16) % 3) +
            "-128.webp"
          }
        />
      )}
      <Image
        unoptimized
        className={s.badge}
        width={32}
        height={32}
        alt={p.team}
        src={"/escudos-mini/" + p.crest + ".png"}
      />
    </span>
  );
}
function facts(p: PlayerLine) {
  return codes.map((k, i) => (
    <span key={k}>
      {["PAR", "MVP", "G", "AS"][i]}{" "}
      <b>
        {p[k] === null || (!p[k] && p.partial.includes(k))
          ? "—"
          : String(p[k]) + (p.partial.includes(k) ? "*" : "")}
      </b>
    </span>
  ));
}
export function Ideal({ data, period }: Props) {
  const [list, show] = useState(false);
  const ideal = data.ideal;
  if (!ideal)
    return (
      <section className={s.sheet}>
        <h3>
          <Shirt />
          {period}
        </h3>
        <p>
          {data.period?.startsWith("k")
            ? "La selección se publica por jornada, liguilla y torneo."
            : data.review
              ? "En revisión. Volvé a confirmar el cierre de este período."
              : "El equipo ideal se genera al cerrar el período."}
        </p>
      </section>
    );
  const chosen = data.players
    .filter((p) => ideal.picks.includes(p.key))
    .sort(
      (a, b) =>
        (ideal.leaders[b.key] ?? 0) - (ideal.leaders[a.key] ?? 0) ||
        a.key.localeCompare(b.key, "en"),
    );
  const omitted = data.players.filter(
    (p) => ideal.leaders[p.key] && !ideal.picks.includes(p.key),
  );
  const detail = (p: PlayerLine) => (
    <article className={s.detail} key={p.key}>
      <Portrait p={p} />
      <div>
        <strong>{p.name}</strong>
        <small>
          {p.team} · {p.pj} PJ
        </small>
        <p>{leaders(ideal.leaders[p.key]) || "Puntuación conjunta"}</p>
        <div className={s.facts}>{facts(p)}</div>
      </div>
    </article>
  );
  const layout =
    [
      [1],
      [2],
      [1, 2],
      [2, 2],
      [2, 3],
      [3, 3],
      [2, 3, 2],
      [3, 2, 3],
      [3, 3, 3],
      [3, 4, 3],
    ][chosen.length - 1] ?? [];
  return (
    <>
      <div className={s.pitchTitle}>
        <div>
          <small>
            {period} · Versión {data.rev}
          </small>
          <h2>Equipo ideal</h2>
        </div>
        <button aria-pressed={list} onClick={() => show(!list)}>
          {list ? <Shirt size={19} /> : <List size={19} />}
          {list ? "Ver cancha" : "Ver lista"}
        </button>
      </div>
      <p className={s.cover}>
        {data.review ? "Recalculado · En revisión · " : ""}
        {ideal.pending
          ? "Provisional · Datos pendientes"
          : data.review
            ? "Actas completas"
            : "Datos confirmados"}{" "}
        · {chosen.length} de {data.slots} plazas
        {chosen.length !== data.slots ? " · Selección incompleta" : ""} ·{" "}
        {data.games}/{data.sports} actas
      </p>
      <div className={list ? s.list : s.split}>
        {!list && (
          <section
            aria-label="Cancha ilustrativa sin posiciones asignadas"
            className={s.pitch}
          >
            <div className={s.field} aria-hidden="true">
              <i />
              <i />
            </div>
            {layout.map((n, i) => {
              const at = layout.slice(0, i).reduce((a, b) => a + b, 0);
              return (
                <div className={s.band} key={i}>
                  {chosen.slice(at, at + n).map((p) => (
                    <div className={s.tile} key={p.key}>
                      <Portrait p={p} />
                      <strong>{p.name}</strong>
                    </div>
                  ))}
                </div>
              );
            })}
            {!chosen.length && (
              <strong>Sin logros positivos confirmados</strong>
            )}
          </section>
        )}
        <section className={s.sheet}>
          <h3>
            <Crown size={22} />
            Méritos deportivos
          </h3>
          {chosen.map(detail)}
          <p>
            PAR paradas · MVP oficial · G goles · AS asistencias. Un guion
            indica un dato pendiente y * un dato parcial.
          </p>
        </section>
      </div>
      {omitted.length > 0 && (
        <details className={s.sheet}>
          <summary>Líderes fuera por cupo ({omitted.length})</summary>
          {omitted.map(detail)}
        </details>
      )}
      <details className={s.sheet}>
        <summary>Cómo se elige el equipo</summary>
        <p>
          Se cubren tantos liderazgos como sea posible, con prioridad para
          paradas positivas y MVP oficial. Una persona puede representar varios
          logros. La cancha no indica posiciones.
        </p>
        <p>
          Cada cifra se compara con el máximo del período. El piloto asigna 35 %
          MVP oficial, 25 % goles, 20 % asistencias y 20 % paradas. Después
          cuentan los MVP oficiales y, si persiste el empate, el sorteo
          reproducible. El voto de la afición se mantiene separado.
        </p>
        <small>
          {ideal.policy} · Semilla {ideal.seed}
        </small>
      </details>
    </>
  );
}
