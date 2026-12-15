"use client";
import {Lamina} from "@/components/lamina";
import {accountsEnabled} from "@/lib/astra";
import { Ideal, Overview } from "./sports-views";
import { knockoutRoundName } from "@/lib/knockout";
import Link from "next/link";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, useEffect, useRef } from "react";
import {
  ArrowRight,
  Check,
  ChartNoAxesColumn,
  Vote,
  RefreshCw,
} from "lucide-react";
import {
  categories,
  labels,
  podium,
  rate,
  type PlayerLine,
  type Counts,
  type Individuals,
  type Day,
  type Category,
} from "@/lib/individual";
import { useCommunityCommand } from "./use-community-command";
import s from "./individual.module.css";

function Identity({ p, e, archived = false }: { e: string; p: PlayerLine; archived?: boolean }) {
  const [fallback, fail] = useState(false);
  const portrait =
    "/avatares/v1/" + p.crest + "-" + (parseInt(p.key.slice(0, 4), 16) % 3);
  return (
    <div className={s.identity}>
      <span className={s.portrait}>
        {fallback ? (
          p.name.slice(0, 2)
        ) : (
          <picture>
            <source
              srcSet={portrait + "-64.webp 1x, " + portrait + "-128.webp 2x"}
            />
            <Image
              unoptimized
              alt=""
              width={48}
              height={48}
              src={portrait + "-64.webp"}
              onError={() => fail(true)}
            />
          </picture>
        )}
      </span>
      <div>
        <strong>
          {accountsEnabled ? (
            <Link
              prefetch={false}
              href={archived ? "/jugadores?id=" + p.key : "/jugadores?evento=" + e + "&key=" + p.key}
            >
              {p.name}
            </Link>
          ) : p.name}
        </strong>
        <small>
          <Image
            unoptimized
            src={"/escudos-mini/" + p.crest + ".png"}
            alt=""
            width={21}
            height={21}
          />
          {p.team}
        </small>
      </div>
    </div>
  );
}
function Deadline({
  closes,
  now,
  reload,
}: {
  closes: string;
  now: string;
  reload?: () => void;
}) {
  const [ms, set] = useState(Date.parse(closes) - Date.parse(now));
  const router = useRouter();
  useEffect(() => {
    const start = performance.now();
    const initial = Date.parse(closes) - Date.parse(now);
    let id: number;
    function tick() {
      const left = initial - (performance.now() - start);
      set(left);
      if (left > 0) id = window.setTimeout(tick, Math.min(left, 30000));
      else if (reload) reload();
      else router.refresh();
    }
    tick();
    return () => clearTimeout(id);
  }, [closes, now, router, reload]);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("es-CR", {
      timeZone: "America/Costa_Rica",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(closes))
      .map(({ type, value }) => [type, value]),
  );
  const mins = Math.max(0, Math.ceil(ms / 60000));
  return (
    <p>
      Quedan {Math.floor(mins / 60)} h {mins % 60} min · Cierra el {parts.day}/
      {parts.month}/{parts.year} · {parts.hour}:{parts.minute} (Costa Rica)
    </p>
  );
}
type Receipt = { selected: string | null; results: Counts | null };
function Ballot({
  e,
  poll: d,
  reload,
  people,
  now,
  owner,
}: {
  e: string;
  poll: Day;
  reload?: () => void;
  people: PlayerLine[];
  now: string;
  owner: boolean;
}) {
  const { busy, send } = useCommunityCommand();
  const [receipt, save] = useState<Receipt>();
  const [error, warn] = useState("");
  const [notice, tell] = useState("");
  const router = useRouter();
  const open = d.phase === "open";
  const topic = ["day", e, d.round, d.version].join("-");
  const sender = useRef<BroadcastChannel | null>(null);
  const action = useRef<(choice?: string) => Promise<void>>(async () => {});
  useEffect(() => {
    action.current = async (choice) => {
      const data = {
        event: e,
        round: String(d.round),
        version: String(d.version),
      };
      const response = await (choice
        ? send<Receipt>("matchday", { ...data, choice })
        : send<Receipt>("ballot", data));
      if (!response) return;
      if (!response.ok) {
        warn(response.message);
        tell("");
        if (response.closed) {
          if (reload) reload();
          else router.refresh();
        }
        return;
      }
      save(response.value);
      warn("");
      tell(choice ? "Voto confirmado" : "");
      if (choice) sender.current?.postMessage("sync");
    };
  });
  useEffect(() => {
    if (!open || owner) return;
    const channel =
      typeof BroadcastChannel === "undefined"
        ? null
        : new BroadcastChannel(topic);
    const sync = () => {
      if (!document.hidden) void action.current();
    };
    sender.current = channel;
    if (channel) channel.onmessage = sync;
    document.addEventListener("visibilitychange", sync);
    sync();
    return () => {
      channel?.close();
      document.removeEventListener("visibilitychange", sync);
    };
  }, [open, owner, topic]);
  const total = d.results ?? receipt?.results;
  const missing = d.pending + d.missing;
  return (
    <section
      id="votacion"
      className={s.box}
      aria-label="Votación de la jornada"
    >
      <header className={s.head}>
        <Vote size={24} />
        <h2>MVP de la jornada {d.round}</h2>
        <span data-open={open}>{labels[d.phase]}</span>
      </header>
      <div className={s.intro}>
        {d.phase === "review" ? (
          <p>
            Las candidaturas cambiaron. La versión anterior está suspendida y
            sus votos no se trasladan.
          </p>
        ) : open && d.closes ? (
          <Deadline reload={reload} closes={d.closes} now={now} />
        ) : d.phase === "empty" ? (
          <p>Sin premio comunitario en esta jornada.</p>
        ) : d.phase === "pending" ? (
          <p>
            {!d.closed
              ? "Falta cerrar la jornada."
              : people.length
                ? "Apertura pendiente del organizador."
                : "Sin candidaturas confirmadas."}
          </p>
        ) : (
          <p>
            {d.phase === "tie" ? "Premio compartido" : "Ganador"} ·{" "}
            {people
              .filter((p) => d.results?.leaders.includes(p.key))
              .map((p) => p.name)
              .join(" y ")}
          </p>
        )}
        {missing > 0 && (
          <p>
            {d.pending} partidos pendientes ({d.delayed} reprogramados) ·{" "}
            {d.missing} MVP por confirmar
          </p>
        )}
        {open && (
          <p>
            Elige entre los MVP de Roblox. Puedes cambiar tu voto hasta el
            cierre.
          </p>
        )}
        {total && (
          <strong>
            {total.total} {total.total === 1 ? "voto" : "votos"} en total
          </strong>
        )}
        <span role="status">{notice}</span>
        {error && (
          <p role="alert">
            {error}{" "}
            <button onClick={() => action.current()}>Consultar mi voto</button>
          </p>
        )}
      </div>
      <div className={s.candidates}>
        {people.map((p) => {
          const selected = receipt?.selected === p.key;
          const share = total?.total
            ? Math.round(((total.counts[p.key] ?? 0) * 100) / total.total)
            : 0;
          return (
            <article
              key={p.key}
              data-chosen={selected || d.results?.leaders.includes(p.key)}
            >
              <Identity e={e} p={p} />
              <dl>
                {(["m", "g", "a", "s"] as const).map((k) => (
                  <div key={k}>
                    <dt>{k === "m" ? "MVP" : categories[k]}</dt>
                    <dd>
                      {p[k] === null || (!p[k] && p.partial.includes(k))
                        ? "—"
                        : String(p[k]) + (p.partial.includes(k) ? "*" : "")}
                    </dd>
                  </div>
                ))}
              </dl>
              {total && (
                <div className={s.share}>
                  <progress
                    aria-label={"Porcentaje de " + p.name}
                    value={share}
                    max="100"
                  />
                  <span>{share}%</span>
                </div>
              )}
              {open && !owner && (
                <button
                  aria-pressed={selected}
                  aria-label={"Votar por " + p.name}
                  disabled={busy || selected}
                  onClick={() => action.current(p.key)}
                >
                  {selected ? (
                    <>
                      <Check size={18} />
                      Tu elección
                    </>
                  ) : receipt?.selected ? (
                    "Cambiar mi voto"
                  ) : (
                    "Votar"
                  )}
                </button>
              )}
            </article>
          );
        })}
      </div>
      {people.length > 0 && (
        <p className={s.note}>
          — Pendiente · * Parcial · El premio comunitario es independiente del
          MVP oficial.
        </p>
      )}
    </section>
  );
}
export function IndividualBoard({
  data,
  e,
  owner = false,
}: {
  data: Individuals;
  e: string;
  owner?: boolean;
}) {
  const query = useSearchParams(),
    router = useRouter();
  const key = query.get("tipo") ?? "g";
  const kind = Object.hasOwn(categories, key) ? (key as Category) : "g";
  const { poll, days, players } = data,
    r = poll?.round;
  const people = poll ? players.filter((p) => p.m) : [];
  const scorer = data.pilot && kind === "g";
  const { limit, lines, invalid } = podium(
    players,
    kind,
    data.pilot,
    data.games < data.sports,
  );
  const all = query.get("empates") === "1";
  const view = query.get("vista");
  const archived = data.archiveRevision !== undefined;
  const panel =
    !owner && data.pilot && (view === "resumen" || (view === "ideal" && !archived))
      ? view
      : "jugadores";
  const scope = data.period ?? (r ? "j" + r : "total");
  const ko = data.ko ?? [];
  const periods = [
    ...(!owner ? [["total", "Toda la edición"]] : []),
    ...(!owner && days.length && data.pilot ? [["liga", "Liguilla"]] : []),
    ...days.map((n) => ["j" + n, "Jornada " + n]),
    ...(!owner
      ? ko.map((n) => ["k" + n, knockoutRoundName(n, Math.max(...ko))])
      : []),
  ];
  const label = periods.find(([v]) => v === scope)?.[1] ?? "Toda la edición";
  const link = (view: string, v = scope, k = kind, show = false) =>
    (owner
      ? "/admin/estadisticas?evento=" + e + "&"
      : "/eventos/" + e + "/estadisticas?") +
    "tipo=" +
    k +
    (v.startsWith("j")
      ? "&jornada=" + v.slice(1)
      : v === "total"
        ? ""
        : "&fase=" + v) +
    (view === "jugadores" ? "" : "&vista=" + view) +
    (show ? "&empates=1" : "");
  const href = (day?: number, k = kind, show = false) =>
    link("jugadores", day ? "j" + day : scope, k, show);
  const vote = poll && (
    <Ballot
      key={[e, r, poll.version, poll.phase].join()}
      e={e}
      poll={poll}
      now={data.now}
      people={people}
      owner={owner}
    />
  );
  return (
    <div className={s.root}>
      {!owner && (!archived || kind !== "c") && (
        <Lamina
          query={new URLSearchParams({
            e,
            periodo: scope,
            metrica: kind,
            ...(archived ? { revision: String(data.archiveRevision) } : {}),
          }).toString()}
          types={archived ? ["estadistica"] : panel === "ideal" ? ["ideal", "estadistica"] : ["estadistica", "comunidad", "ideal"]}
        />
      )}
      <div className={s.bar}>
        <div>
          <small>
            {owner
              ? "Gestión de jornada"
              : archived
                ? "Archivo deportivo · Primera edición"
                : data.pilot
                  ? "Rendimiento deportivo"
                  : "Rendimiento individual"}
          </small>
          <h1>{owner ? "MVP comunitario" : "Estadísticas"}</h1>
        </div>
        <label>
          Período
          <select
            value={scope}
            onChange={(ev) => router.push(link(panel, ev.target.value))}
          >
            {periods.map(([v, name]) => (
              <option key={v} value={v}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <button
          aria-label="Actualizar estadísticas"
          onClick={() => router.refresh()}
        >
          <RefreshCw size={19} />
        </button>
      </div>
      {owner &&
        data.pilot &&
        players.some((p) => !Number.isSafeInteger(p.pj) || p.pj < 1) && (
          <p role="alert">
            Revisa los PJ incoherentes antes de confirmar goleadores.
          </p>
        )}
      {data.pilot && !owner && (
        <nav aria-label="Secciones de estadísticas" className={s.switcher}>
          {[
            ["resumen", "Resumen"],
            ["jugadores", "Jugadores"],
            ["ideal", "Equipo ideal"],
          ].filter(([v]) => !archived || v !== "ideal").map(([v, name]) => (
            <Link
              key={v}
              aria-current={panel === v ? "page" : undefined}
              prefetch={false}
              href={link(v)}
            >
              {name}
            </Link>
          ))}
        </nav>
      )}
      {owner && data.pilot && (
        <p>
          {data.review ? "Equipo ideal en revisión. " : ""}
          {data.ideal?.pending
            ? "Selección provisional. Completá las actas, los autores y los totales de TAB."
            : ""}
        </p>
      )}
      {panel === "ideal" ? (
        <Ideal data={data} period={label} />
      ) : panel === "resumen" ? (
        <Overview
          key={scope}
          period={label}
          data={data}
          e={e}
          ranking={(k) => href(r, k)}
        />
      ) : owner ? (
        vote
      ) : (
        <>
          <nav aria-label="Estadística" className={s.tabs}>
            {Object.entries(categories).map(([k, text]) => (
              <a
                href={href(r, k as Category)}
                key={k}
                onClick={(ev) => {
                  if (
                    !ev.ctrlKey &&
                    !ev.metaKey &&
                    !ev.shiftKey &&
                    !ev.altKey
                  ) {
                    ev.preventDefault();
                    window.history.pushState(null, "", ev.currentTarget.href);
                  }
                }}
                aria-current={k === kind ? "page" : undefined}
              >
                {text}
              </a>
            ))}
          </nav>
          <div className={s.grid}>
            <section className={s.box} data-scorers={scorer}>
              <header className={s.head}>
                <ChartNoAxesColumn />
                <h2>{categories[kind]}</h2>
                <span>Top {limit}</span>
              </header>
              <div className={s.legend}>
                <span>Pos.</span>
                <span>Jugador · Equipo</span>
                {scorer && (
                  <>
                    <span className={s.metric}>PJ</span>
                    <span className={s.metric}>G/PJ</span>
                  </>
                )}
                <span>{scorer ? "Goles" : "Total"}</span>
              </div>
              {lines.length ? (
                <ol>
                  {lines
                    .slice(0, all ? undefined : limit)
                    .map(({ p, rank }) => (
                      <li key={p.key} value={rank} data-first={rank === 1}>
                        <span>{rank}</span>
                        <div>
                          <Identity e={e} p={p} archived={archived} />
                          {scorer && (
                            <small className={s.mobileRate}>
                              {p.pj} PJ · {rate(p.g!, p.pj)} goles/partido
                            </small>
                          )}
                        </div>
                        {scorer && (
                          <>
                            <span className={s.metric}>{p.pj}</span>
                            <span className={s.metric}>{rate(p.g!, p.pj)}</span>
                          </>
                        )}
                        <b>
                          {p[kind]}
                          {p.partial.includes(kind) ? "*" : ""}
                        </b>
                      </li>
                    ))}
                </ol>
              ) : (
                <p className={s.empty}>
                  {archived && kind === "c"
                    ? "La primera edición no tiene registros de votación comunitaria."
                    : players.length
                      ? "Todavía no hay logros confirmados en esta categoría."
                      : "Todavía no hay estadísticas individuales confirmadas"}
                </p>
              )}
              {lines.length > limit && (
                <Link
                  prefetch={false}
                  scroll={false}
                  className={s.more}
                  href={href(r, kind, !all)}
                >
                  {all ? "Mostrar solo el top" : "Mostrar empatados"}
                </Link>
              )}
            </section>
            <aside>
              <div className={s.context}>
                <strong>{label}</strong>
                <p>
                  {archived
                    ? `${data.games} de ${data.sports} resultados con registros individuales recuperados.`
                    : `${data.games} de ${data.sports} partidos deportivos con acta conciliada.`}
                </p>
                {scorer && lines.some((l) => l.provisional) && (
                  <p>
                    Clasificación provisional. Si faltan actas o autores en un
                    grupo empatado, se comparte el puesto hasta completar los
                    datos.
                  </p>
                )}
                {invalid.length > 0 && (
                  <p>Hay registros sin PJ válidos en revisión.</p>
                )}
                {players.some((p) => p.partial.includes(kind)) && (
                  <p>* Datos parciales. Faltan registros por confirmar.</p>
                )}
                <p>
                  {scorer
                    ? archived
                      ? "PJ son participaciones acreditadas. G/PJ usa solo los partidos en que se pudo acreditar la participación."
                      : "A igual número de goles, gana el mayor promedio. PJ son partidos jugados y G/PJ son goles por partido."
                    : kind === "c"
                      ? "Cuenta premios de jornada, incluidos los compartidos. No se otorgan en eliminatorias."
                      : "Los empates comparten posición. Solo cuentan los totales confirmados."}
                </p>
              </div>
              {!archived && days.length > 0 && (
                <div className={s.context}>
                  <strong>Votación de la afición</strong>
                  {r ? (
                    <a href="#votacion">
                      Ver jornada {r}
                      <ArrowRight size={18} />
                    </a>
                  ) : (
                    <div className={s.days}>
                      {days.map((n) => (
                        <Link
                          prefetch={false}
                          key={n}
                          href={href(n, "c") + "#votacion"}
                        >
                          J{n}
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </aside>
          </div>
          {vote}
        </>
      )}
    </div>
  );
}

export function DayVote({ e, round }: { e: string; round: number }) {
  const [doc, set] = useState<{
    poll: Day;
    people: PlayerLine[];
    now: string;
  } | null>();
  const [failed, fail] = useState(false);
  const [rev, bump] = useState(0);
  const refresh = () => {
    set(undefined);
    fail(false);
    bump((v) => v + 1);
  };
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/comunidad?recurso=jornada&evento=" + e + "&jornada=" + round, {
      cache: "no-store",
      signal: stop.signal,
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const data = await r.json();
        if (!stop.signal.aborted) set(data);
      })
      .catch(() => {
        if (!stop.signal.aborted) fail(true);
      });
    return () => stop.abort();
  }, [e, round, rev]);
  return (
    <div className={s.root}>
      {failed ? (
        <p role="alert">
          No se pudo consultar la votación.{" "}
          <button onClick={refresh}>Reintentar</button>
        </p>
      ) : doc === undefined ? (
        <p role="status">Cargando candidaturas…</p>
      ) : doc === null ? (
        <p>Sin votación disponible.</p>
      ) : (
        <Ballot e={e} {...doc} reload={refresh} owner={false} />
      )}
      <Link
        href={"/eventos/" + e + "/estadisticas?tipo=c&jornada=" + round}
        prefetch={false}
      >
        Ver estadísticas de la jornada
      </Link>
    </div>
  );
}
