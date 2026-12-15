"use client";
import { localPilot } from "@/lib/astra";
import { useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { matchHref } from "@/lib/match-navigation";
import s from "@/components/astra.module.css";
const cols = {
  pj: "PJ",
  g: "Goles",
  a: "Asistencias",
  s: "Paradas",
  m: "MVP oficial",
  c: "MVP comunidad",
};
type Metric = keyof typeof cols;
export type Fact = {
  baseAssist?: number;
  version?: number;
  group?: string;
  event?: string;
  game: string;
  context: string;
  key?: string;
  edition: string;
  source: string;
  alias: string;
  team: string;
  crest: string;
  partial: string;
} & Record<Metric, number | null>;
function total(rows: Fact[], k: Metric) {
  const values = rows.flatMap((r) => (r[k] == null ? [] : [r[k]]));
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}
export function Career({
  rows,
  selected,
  profile,
  game,
  score,
  event,
  award,
  fallback,
}: {
  rows: Fact[];
  selected?: string;
  game?: string;
  score?: { name: string; goals: number }[];
  profile?: { display: string; handle: string; photo?: string };
  event?: string;
  award?: number | null;
  fallback?: { name: string; team: string; crest: string };
}) {
  const detail = !!selected || !!event;
  const [filter, set] = useState(detail ? "" : "Primera edición"),
    [q, search] = useState(""),
    [failed, fail] = useState(false);
  const options = [...new Set(rows.map((r) => r.edition))].sort().reverse();
  const subset = rows.filter(
    (r) =>
      game ||
      !filter ||
      r.edition === filter ||
      (filter === "Demo · carrera" && r.source === "demo"),
  );
  const item = subset.find((r) => r.context === selected) ?? subset[0];
  const byPlayer = new Map<string, Fact[]>();
  for (const f of subset) {
    const id = filter === "Demo · carrera" ? (f.group ?? f.context) : f.context;
    const list = byPlayer.get(id) ?? [];
    list.push(f);
    byPlayer.set(id, list);
  }
  const sorted = [...byPlayer.values()].sort(
    (a, b) =>
      (total(b, "g") ?? 0) - (total(a, "g") ?? 0) ||
      (filter === "Primera edición" ? 0 : a.length - b.length),
  );
  const g = total(subset, "g"),
    pj = total(subset, "pj");
  const crest = item?.crest ?? fallback?.crest;
  const pic =
    detail &&
    crest &&
    (profile?.photo && !failed
      ? "/api/foto?id=" + profile.photo
      : "/avatares/v1/" + crest + "-0-128.webp");
  const incomplete = subset.some(
    (x) => x.partial || x.c == null || x.s == null || x.m == null,
  );
  return (
    <main className={s.page} id="contenido">
      <div className={s.hero}>
        {pic && (
          <Image
            width={110}
            height={110}
            unoptimized
            src={pic}
            alt=""
            className={s.avatar}
            onError={() => fail(true)}
          />
        )}
        <div>
          <small>
            CFP /{" "}
            {game
              ? "ACTA DEPORTIVA"
              : event
                ? "EDICIÓN"
                : detail
                  ? "FICHA DEPORTIVA"
                  : "HISTORIAL"}
          </small>
          <h1>
            {game ??
              (detail
                ? (profile?.display ?? item?.alias ?? fallback?.name)
                : "Goleadores")}
          </h1>
          {score?.length === 2 && (
            <p>{score[0].name} {score[0].goals} – {score[1].goals} {score[1].name}</p>
          )}
          {detail && (
            <p>
              {profile && "@" + profile.handle + " · "}
              {item?.team ?? fallback?.team}
            </p>
          )}
        </div>
        {detail || game ? (
          <Link href="/jugadores">Ver historial →</Link>
        ) : (
          <Link href="/mi-cuenta">Mi cuenta →</Link>
        )}
      </div>
      <section className={s.box}>
        <div className={s.row}>
          {!game && (
            <label>
              Edición
              <select value={filter} onChange={(e) => set(e.target.value)}>
                {detail && <option value="">Carrera vinculada</option>}
                {localPilot && !detail && <option>Demo · carrera</option>}
                {options.map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </select>
            </label>
          )}
          {!detail && (
            <label>
              Buscar jugador o equipo
              <input
                value={q}
                onChange={(e) => search(e.target.value)}
                type="search"
              />
            </label>
          )}
          {selected && (
            <Link
              href={
                "/mi-cuenta?ficha=" +
                selected +
                (event ? "&event=" + event + "&key=" + item?.key : "") +
                "#vinculo"
              }
            >
              Solicitar vínculo privado
            </Link>
          )}
        </div>
        {item?.source === "demo" && (
          <p className={s.badge}>
            Demostración ficticia · fuera del archivo histórico
          </p>
        )}
        {!subset.length ? (
          <p>Sin participación acreditada en esta edición.</p>
        ) : detail ? (
          <>
            <div className={s.stats}>
              {(Object.keys(cols) as Metric[]).map((k) => (
                <div key={k}>
                  <small>{cols[k]}</small>
                  <b>
                    {(event && k === "c" ? award : total(subset, k)) ?? "—"}
                    {subset.some(
                      (v) => v.partial?.includes(k) || v[k] == null,
                    ) &&
                    !(k === "c" && event) &&
                    total(subset, k) != null
                      ? "*"
                      : ""}
                  </b>
                </div>
              ))}
              <div>
                <small>G/PJ</small>
                <b>
                  {pj && g != null
                    ? (g / pj).toLocaleString("es-CR", {
                        maximumFractionDigits: 2,
                      })
                    : "—"}
                </b>
              </div>
            </div>
            {incomplete && (
              <p>
                * Cobertura parcial. La raya indica que no hay dato acreditado.
              </p>
            )}
            <h2>Partidos</h2>
            {subset.map((v) => (
              <div className={s.row} key={v.context + v.game}>
                <div className={s.actions}>
                  <Image
                    unoptimized
                    src={"/escudos-mini/" + v.crest + ".png"}
                    width={46}
                    height={46}
                    alt=""
                  />
                  <div>
                    <b>
                      {v.alias} · {v.team}
                    </b>
                    <p>
                      {v.edition} · {v.g ?? "—"} G · {v.a ?? "—"} A ·{" "}
                      {v.s ?? "—"} paradas
                    </p>
                  </div>
                </div>
                <Link
                  prefetch={false}
                  href={
                    event || v.event
                      ? matchHref(event ?? v.event!, v.game, "resultados")
                      : "/jugadores?partido=" + encodeURIComponent(v.game)
                  }
                >
                  {event || v.event ? "Ver partido" : v.game + " →"}
                </Link>
              </div>
            ))}
          </>
        ) : (
          <>
            {filter === "Primera edición" && !game && (
              <p>
                {total(subset, "g")} de 95 goles con autor. Los empates con
                cobertura parcial son provisionales.
              </p>
            )}
            <h2>{game ? "Participantes" : "Goles acreditados"}</h2>
            {sorted.map((list) => {
              const v = list.at(-1)!;
              if (
                !list.some((x) =>
                  (x.alias + " " + x.team)
                    .toLowerCase()
                    .includes(q.toLowerCase()),
                )
              )
                return null;
              return (
                <div className={s.row} key={v.context}>
                  <div className={s.actions}>
                    <Image
                      unoptimized
                      width={44}
                      height={44}
                      alt=""
                      src={"/escudos-mini/" + v.crest + ".png"}
                    />
                    <div>
                      <Link
                        prefetch={false}
                        href={"/jugadores?id=" + v.context}
                      >
                        {v.alias}
                      </Link>
                      <p>
                        {v.team} · {list.length} PJ
                      </p>
                    </div>
                  </div>
                  <b className={s.rank}>{total(list, "g") ?? "—"} G</b>
                </div>
              );
            })}
          </>
        )}
      </section>
    </main>
  );
}
