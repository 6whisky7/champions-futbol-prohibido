"use client";
import { useEffect, useRef, useState } from "react";
import type { LiveMatch, ScoreSide } from "@/lib/live";
import {
  movements,
  player,
  proposed,
  sides,
  type Card,
  type Change,
  type Pair,
  type Selection,
} from "@/lib/participation";
import { TeamIdentity } from "./team-identity";
import styles from "./participation.module.css";

type Draft = {
  revision: number;
  picks: Pair<Selection>;
  source: string;
  stamp: number;
};
const label = { home: "Local", away: "Visitante" };

export function SyncStatus({
  offline,
  received,
  now,
  rtt,
}: {
  offline: boolean;
  received: number | null;
  now: string;
  rtt?: number;
}) {
  const [age, setAge] = useState<number>();
  useEffect(() => {
    const tick = () => {
      if (!document.hidden)
        setAge(
          Math.max(
            0,
            Math.floor(
              (performance.now() - (received ?? performance.now())) / 1000,
            ),
          ),
        );
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [received]);
  return (
    <div className={styles.sync} data-off={offline || Number(age) > 15}>
      <strong>
        {offline
          ? "Lectura congelada"
          : Number(age) > 15
            ? "Lectura atrasada"
            : received === null
              ? "Sincronizando"
              : "Conectado"}
      </strong>
      <span>
        Última lectura{" "}
        {new Date(now).toLocaleTimeString("es-CR", {
          timeZone: "America/Costa_Rica",
          hourCycle: "h23",
        })}{" "}
        CR
        {received !== null && age !== undefined ? " · hace " + age + " s" : ""}
        {rtt !== undefined ? " · ida y vuelta ≈ " + rtt + " ms" : ""}
      </span>
    </div>
  );
}

type Props = { card: Card; locked: boolean; send: (x: Change) => void };
function persistDraft(slot: string, next: Draft) {
  sessionStorage.setItem(slot, JSON.stringify({ ...next, stamp: Date.now() }));
}
export function Prepare({
  card,
  match,
  scope,
  event,
  locked,
  send,
  close,
  lastRead,
  correction = false,
}: Props & {
  match: LiveMatch;
  scope: string;
  event: string;
  close: () => void;
  lastRead: string;
  correction?: boolean;
}) {
  const { roster: r } = card;
  const { starters: cap, min_start: min } = r.rules;
  const slot = [
    "cfp-picks",
    scope,
    event,
    match.id,
    correction ? card.attempt : "new",
  ].join(":");
  function fresh(): Draft {
    const fill = (s: ScoreSide) => {
      const p = proposed(r[s]);
      if (!correction) return p;
      const { on, keeper, covered } = card.initial[s];
      return { ...p, on, keeper, covered };
    };
    return {
      source: r.source,
      revision: card.rev,
      picks: { home: fill("home"), away: fill("away") },
      stamp: 0,
    };
  }
  const [d, set] = useState<Draft>(() => {
    try {
      const old = JSON.parse(sessionStorage.getItem(slot) ?? "null");
      if (old && Date.now() - old.stamp < 1800000 && old.source === r.source)
        return old;
    } catch {
      /* El borrador sigue en memoria. */
    }
    return fresh();
  });
  // Keep the prior labels only in this view while comparing roster revisions.
  const [original, rememberRoster] = useState(r);
  const [undo, remember] = useState<Draft>();
  const [current, tab] = useState<ScoreSide>("home");
  const [replace, ask] = useState<{ s: ScoreSide; id: string }>();
  const [ready, room] = useState(false),
    [reason, note] = useState("");
  const title = useRef<HTMLHeadingElement>(null);
  const stale =
    (correction && d.revision !== card.rev) ||
    r.source !== d.source ||
    sides.some(
      (s) =>
        d.picks[s].revision !== r[s]?.revision || d.picks[s].id !== r[s]?.id,
    );
  const conflict = !!card.attempt && !correction;
  useEffect(() => {
    title.current?.focus();
  }, []);
  useEffect(() => {
    if (!undo && !reason) return;
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [undo, reason]);
  function save(next: Draft) {
    remember(d);
    set(next);
    ask(undefined);
    try {
      persistDraft(slot, next);
    } catch {
      /* El borrador sigue en memoria. */
    }
  }
  function update(s: ScoreSide, patch: Partial<Selection>) {
    save({ ...d, picks: { ...d.picks, [s]: { ...d.picks[s], ...patch } } });
  }
  function choose(s: ScoreSide, id: string, out?: string) {
    const t = d.picks[s],
      members = r[s].members;
    const sub = (id: string) =>
      members.some((p) => p.id === id && p.role === "Suplente");
    const on = [...t.on],
      covered = [...t.covered];
    if (on.includes(id)) {
      if (sub(id)) covered.splice(on.filter(sub).indexOf(id), 1);
      on.splice(on.indexOf(id), 1);
    } else {
      if (sub(id)) {
        const absent = members.filter(
          (p) => !sub(p.id) && !on.includes(p.id) && !covered.includes(p.id),
        );
        if (!out && absent.length !== 1) {
          ask({ s, id });
          return;
        }
        const leaving = out ?? absent[0].id;
        if (on.includes(leaving)) on.splice(on.indexOf(leaving), 1);
        covered.push(leaving);
      }
      on.push(id);
    }
    update(s, {
      on,
      covered,
      keeper: t.keeper && on.includes(t.keeper) ? t.keeper : null,
    });
  }
  const valid = sides.every(
    (s) => d.picks[s].on.length >= min && d.picks[s].on.length <= cap,
  );
  const when = (zone?: string) =>
    match.scheduled_at
      ? new Date(match.scheduled_at).toLocaleString("es-CR", {
          timeZone: zone,
          dateStyle: "short",
          timeStyle: "short",
        })
      : "Sin horario asignado";
  return (
    <section className={styles.sheet} aria-labelledby="prepare-today">
      <h3 ref={title} tabIndex={-1} id="prepare-today">
        {correction ? "Corregir el inicio" : "Alineación del partido"}
      </h3>
      <p>
        {correction
          ? "Se volverán a validar todos los movimientos."
          : "Propuesta para hoy · La inscripción se conserva."}{" "}
        Mínimo {min} por equipo.
      </p>
      {stale || conflict ? (
        <div className={styles.alert} role="alert">
          <strong>
            {conflict
              ? "Otra pantalla confirmó el inicio."
              : "Cambió la plantilla o el partido."}
          </strong>
          {sides.map((s) => (
            <div key={s}>
              {label[s]} · Tu selección ({d.picks[s].on.length}){" "}
              {d.picks[s].on.map((id) => player(original[s], id)).join(", ")} ·
              Portería {player(original[s], d.picks[s].keeper)}
              <br />
              {conflict ? "Inicio confirmado" : "Plantilla actual"} ·{" "}
              {r[s]?.members
                .filter((p) => !conflict || card.initial[s].on.includes(p.id))
                .map((p) => p.roblox)
                .join(", ")}{" "}
              {conflict &&
                " · Portería " + player(r[s], card.initial[s].keeper)}
            </div>
          ))}
          {!conflict && r.home && r.away && (
            <button
              type="button"
              onClick={() => {
                rememberRoster(r);
                remember(undefined);
                const next = fresh();
                set(next);
                ask(undefined);
                try {
                  persistDraft(slot, next);
                } catch {
                  /* Solo en memoria. */
                }
                room(false);
              }}
            >
              Revisar nueva propuesta
            </button>
          )}
        </div>
      ) : (
        <>
          <div className={styles.tabs}>
            {sides.map((s) => (
              <button
                type="button"
                key={s}
                aria-pressed={current === s}
                onClick={() => tab(s)}
              >
                {label[s]} · {d.picks[s].on.length}/{cap}
              </button>
            ))}
          </div>
          <div className={styles.pair}>
            {sides.map((s) => {
              const t = d.picks[s],
                team = r[s],
                full = t.on.length >= cap;
              const subs = t.on.filter(
                (id) =>
                  team.members.find((p) => p.id === id)?.role === "Suplente",
              );
              return (
                <section
                  className={styles.side}
                  key={s}
                  data-selected={s === current}
                  aria-label={label[s]}
                >
                  <header>
                    <TeamIdentity name={team.name} crest={team.crest} />
                    <strong aria-live="polite">
                      {t.on.length}/{cap}
                    </strong>
                  </header>
                  {team.members.map((p) => {
                    const picked = t.on.includes(p.id),
                      blocked = t.covered.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className={styles.member}
                        data-picked={picked}
                      >
                        <label>
                          <input
                            type="checkbox"
                            checked={picked}
                            disabled={
                              locked ||
                              blocked ||
                              (!picked && full && p.role === "Titular")
                            }
                            onChange={() => choose(s, p.id)}
                          />
                          <span>
                            <b translate="no">{p.roblox}</b>
                            <small>
                              {p.role}
                              {p.captain ? " · Capitán" : ""}
                              {blocked
                                ? " · Reemplazado"
                                : picked
                                  ? " · Juega"
                                  : ""}
                            </small>
                          </span>
                        </label>
                        {picked && (
                          <button
                            type="button"
                            aria-label={"Portero " + p.roblox}
                            aria-pressed={t.keeper === p.id}
                            disabled={locked}
                            onClick={() =>
                              update(s, {
                                keeper: t.keeper === p.id ? null : p.id,
                              })
                            }
                          >
                            {t.keeper === p.id ? "Ataja" : "Portero"}
                          </button>
                        )}
                      </div>
                    );
                  })}
                  {replace?.s === s && (
                    <div
                      className={styles.alert}
                      role="group"
                      aria-label="Elegir reemplazo"
                    >
                      ¿A quién cubre {player(team, replace.id)}?
                      {team.members
                        .filter(
                          (p) =>
                            p.role === "Titular" &&
                            !t.covered.includes(p.id) &&
                            (full ? t.on.includes(p.id) : !t.on.includes(p.id)),
                        )
                        .map((p) => (
                          <button
                            type="button"
                            key={p.id}
                            onClick={() => choose(s, replace.id, p.id)}
                          >
                            Sale {p.roblox}
                          </button>
                        ))}
                      <button type="button" onClick={() => ask(undefined)}>
                        Cancelar cambio
                      </button>
                    </div>
                  )}
                  <footer>
                    {subs.map((id, i) => (
                      <p key={id}>
                        Entra {player(team, id)} por{" "}
                        {player(team, t.covered[i])}
                      </p>
                    ))}
                    Portería · {player(team, t.keeper)}
                    {t.on.length < min && (
                      <strong role="alert">
                        {" "}
                        Faltan {min - t.on.length} para iniciar.
                      </strong>
                    )}
                  </footer>
                </section>
              );
            })}
          </div>
          <div className={styles.summary}>
            {sides.map((s) => (
              <p key={s}>
                {label[s]} · {d.picks[s].on.length} presentes · Portería{" "}
                {player(r[s], d.picks[s].keeper)}
              </p>
            ))}
            {!correction && (
              <>
                <p>
                  CR · {when("America/Costa_Rica")}
                  {when() !== when("America/Costa_Rica") &&
                    " · Tu hora " + when()}
                </p>
                <p>
                  Última lectura ·{" "}
                  {new Date(lastRead).toLocaleTimeString("es-CR", {
                    timeZone: "America/Costa_Rica",
                    hourCycle: "h23",
                  })}{" "}
                  CR
                </p>
                <p>
                  Revisión al día ·{" "}
                  <a
                    href={"/obs/" + event + "/marcador"}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ver OBS ↗
                  </a>
                </p>
                <label>
                  <input
                    type="checkbox"
                    checked={ready}
                    onChange={(e) => room(e.target.checked)}
                  />{" "}
                  Sala disponible y jugadores presentes
                </label>
              </>
            )}
            {correction && (
              <label>
                Motivo de corrección
                <input
                  type="text"
                  value={reason}
                  maxLength={300}
                  onChange={(e) => note(e.target.value)}
                />
              </label>
            )}
          </div>
        </>
      )}
      <div className={styles.row}>
        <button type="button" onClick={close}>
          {conflict ? "Cerrar comparación" : "Volver"}
        </button>
        {!conflict && !stale && (
          <>
            <button
              type="button"
              disabled={locked}
              onClick={() => {
                save(fresh());
                room(false);
              }}
            >
              Restablecer
            </button>
            {undo && (
              <button
                type="button"
                disabled={locked}
                onClick={() => save(undo)}
              >
                Deshacer
              </button>
            )}
            <button
              type="button"
              className={styles.primary}
              disabled={
                locked ||
                !!replace ||
                !valid ||
                (correction ? reason.trim().length < 3 : !ready)
              }
              onClick={() => {
                const start = {
                  op: "start",
                  room: true,
                  source: r.source,
                  ...d.picks,
                };
                send(
                  correction
                    ? {
                        op: "correct",
                        attempt: card.attempt,
                        rev: card.rev,
                        seq: 0,
                        reason,
                        replacement: start,
                      }
                    : start,
                );
              }}
            >
              {correction ? "Guardar corrección" : "Confirmar inicio · 10 s"}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

export function Pitch({
  card,
  locked,
  send,
  fix,
  compact = false,
  countdown = false,
}: Props & { fix?: () => void; compact?: boolean; countdown?: boolean }) {
  const [reason, note] = useState(""),
    [seq, select] = useState("");
  const { state, roster: r } = card;
  const [editRev, revision] = useState(card.rev);
  const active = card.outcome === "open" && !countdown;
  return (
    <section className={styles.sheet}>
      <h3>
        {countdown
          ? "Inicio confirmado"
          : active
            ? "En cancha"
            : "Acta del partido"}
      </h3>
      {countdown && (
        <div>
          La participación cuenta al terminar la cuenta regresiva.{" "}
          {!compact && (
            <button
              type="button"
              disabled={locked}
              onClick={() =>
                send({ op: "cancel", rev: card.rev, attempt: card.attempt })
              }
            >
              Cancelar cuenta regresiva
            </button>
          )}
        </div>
      )}
      <div className={styles.pair}>
        {sides.map((s) => {
          const team = state[s],
            squad = r[s];
          return (
            <div className={styles.side} key={s} data-selected="true">
              <header>
                <TeamIdentity name={squad.name} crest={squad.crest} />
                <strong>{active ? team.on.length : team.played.length}</strong>
              </header>
              <footer>
                Portería · {player(squad, team.keeper)}
                {active && team.on.length < r.rules.min_start && (
                  <p>
                    {r.rules.starters === 3 && team.on.length === 1
                      ? "Puede continuar con uno."
                      : "Revisa la incidencia. El marcador se conserva."}
                  </p>
                )}
              </footer>
              {squad.members.map((p) => {
                const on = team.on.includes(p.id),
                  lost = team.out.includes(p.id),
                  played = team.played.includes(p.id);
                const canJoin =
                  !played &&
                  r.rules.starters === 3 &&
                  p.role === "Titular" &&
                  !team.covered.includes(p.id) &&
                  team.on.length < 3;
                const ops = on
                  ? ["keeper", "disconnect", "exit"]
                  : lost
                    ? ["return"]
                    : canJoin
                      ? ["late"]
                      : [];
                if (compact && !on) return null;
                return (
                  <div className={styles.move} key={p.id}>
                    <b translate="no">{p.roblox}</b> ·{" "}
                    {card.initial[s].on.includes(p.id)
                      ? countdown
                        ? "Inicio confirmado"
                        : "Titular inicial"
                      : played
                        ? "Entró"
                        : active || countdown
                          ? "Fuera"
                          : "No jugó"}
                    {played && !on && (lost ? " · Desconectado" : " · Salió")}
                    {active && !compact && ops.length > 0 && (
                      <details>
                        <summary>Acciones de {p.roblox}</summary>
                        {ops.map((op) => (
                          <button
                            key={op}
                            disabled={locked}
                            type="button"
                            onClick={() =>
                              send({
                                op,
                                player:
                                  op === "keeper" && team.keeper === p.id
                                    ? null
                                    : p.id,
                                side: s,
                                attempt: card.attempt,
                                rev: card.rev,
                              })
                            }
                          >
                            {op === "keeper"
                              ? team.keeper === p.id
                                ? "Dejar portería pendiente"
                                : "Ahora ataja"
                              : movements[op]}
                          </button>
                        ))}
                      </details>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {!compact && !countdown && card.outcome !== "administrative" && (
        <details>
          <summary>Movimientos y correcciones</summary>
          <button type="button" onClick={fix}>
            Corregir alineación inicial
          </button>
          {card.points?.map(
            ({ action: a, ms, period }, i) =>
              i > 0 && (
                <p key={i}>
                  {i} · P{period} · {Math.floor(ms / 1000)} s ·{" "}
                  {movements[a.op]} {a.side && player(r[a.side], a.player)}
                </p>
              ),
          )}
          {(card.points?.length ?? 0) > 1 && (
            <div className={styles.summary}>
              <label>
                {seq && editRev !== card.rev && (
                  <strong role="alert">
                    El acta cambió. Revisa la lista y vuelve a elegir.
                  </strong>
                )}
                Anular movimiento{" "}
                <select
                  value={seq}
                  onChange={(e) => {
                    select(e.target.value);
                    revision(card.rev);
                  }}
                >
                  <option value="">Elegir cambio</option>
                  {card.points?.map(
                    ({ action: a }, i) =>
                      i > 0 &&
                      a.op !== "void" && (
                        <option value={i} key={i}>
                          {i} · {movements[a.op]}
                        </option>
                      ),
                  )}
                </select>
              </label>
              <label>
                Motivo{" "}
                <input
                  type="text"
                  maxLength={300}
                  value={reason}
                  onChange={(e) => note(e.target.value)}
                />
              </label>
              <button
                type="button"
                disabled={
                  locked ||
                  !seq ||
                  editRev !== card.rev ||
                  reason.trim().length < 3
                }
                onClick={() => {
                  send({
                    op: "correct",
                    seq: +seq,
                    rev: card.rev,
                    attempt: card.attempt,
                    replacement: { op: "void" },
                    reason,
                  });
                  select("");
                  note("");
                }}
              >
                Confirmar anulación
              </button>
            </div>
          )}
        </details>
      )}
    </section>
  );
}
