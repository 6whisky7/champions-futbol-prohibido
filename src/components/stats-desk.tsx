"use client";
import { useEffect, useRef, useState } from "react";
import type { ScoreSide } from "@/lib/live";
import {
  player,
  sides,
  type Card,
  type Goal,
  type Stats,
  type StatChange,
  type Line,
} from "@/lib/participation";
import type { useClockOperation } from "./clock-operations";
import { minute } from "./goal-history";
import s from "./stats.module.css";

type Props = {
  card: Card;
  stats: Stats;
  operation: ReturnType<typeof useClockOperation>;
  scope?: string;
  remove?: ScoreSide;
  clearRemove: () => void;
  locked: boolean;
  now: string;
  received: number | null;
};
type Submit = (
  x: Omit<StatChange, "presence" | "rev" | "attempt">,
) => Promise<boolean | undefined> | undefined;
function revision(b: Stats) {
  return { attempt: b.attempt, rev: b.rev, presence: b.presence };
}
function stale(saved: Stats, b: Stats) {
  return saved.rev !== b.rev || saved.presence !== b.presence;
}
function read<T>(key: string, initial: T): T {
  try {
    const cache = JSON.parse(sessionStorage.getItem(key) || "null");
    if (cache && Date.now() - cache.time < 1800000) return cache.value;
  } catch {
    /* La pestaña conserva la edición en memoria. */
  }
  return initial;
}
function store(key: string, value?: unknown) {
  try {
    if (value === undefined) sessionStorage.removeItem(key);
    else
      sessionStorage.setItem(key, JSON.stringify({ time: Date.now(), value }));
  } catch {
    /* La pestaña conserva la edición en memoria. */
  }
}
function Window({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={box}
      className={s.modal}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className={s.head}>
        <h3>{title}</h3>
        <button type="button" onClick={close}>
          Cerrar
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Credit({
  goal: g,
  props,
  close,
  auto,
  save,
  slot,
}: {
  goal: Goal;
  props: Props;
  close: () => void;
  auto: boolean;
  save: Submit;
  slot: string;
}) {
  const { stats, card, locked, operation } = props;
  const team = card.roster[g.side];
  const [before] = useState(stats);
  const key = slot + ":" + g.id;
  const [values, set] = useState(() =>
    read(key, {
      author: g.author ?? "",
      assist: g.none ? "none" : (g.assist ?? ""),
      revision: stats.rev,
    }),
  );
  const change = (author: string, assist: string) => {
    const next = { author, assist, revision: stats.rev };
    set(next);
    store(key, next);
  };
  // Use the post-goal server sample. New polls never renew this deadline.
  const [until] = useState(
    () =>
      (props.received ?? performance.now()) +
      Math.min(30000, Date.parse(g.deadline) - Date.parse(props.now)),
  );
  const [left, tick] = useState(() =>
    Math.ceil((until - performance.now()) / 1000),
  );
  useEffect(() => {
    if (!auto) return;
    function update() {
      tick(Math.ceil((until - performance.now()) / 1000));
    }
    const id = setInterval(update, 250);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", update);
    };
  }, [until, auto]);
  const expired = auto && left <= 0;
  useEffect(() => {
    if (expired) close();
  }, [expired, close]);
  if (expired) return null;
  const options = team.members.filter((m) => g.eligible.includes(m.id));
  const changed = stale(before, stats);
  const invalid =
    (!!values.author && !g.eligible.includes(values.author)) ||
    (!!values.assist &&
      values.assist !== "none" &&
      !g.eligible.includes(values.assist));
  return (
    <Window title="Registrar gol" close={close}>
      <div className={s.banner}>
        <strong>
          {team.name} · {g.hg}–{g.ag}
        </strong>
        <span>{auto ? left + " s" : minute(g.ms)}</span>
      </div>
      <p>El gol ya cuenta. Puedes completar los nombres después.</p>
      <label>
        Goleador
        <select
          value={values.author}
          onChange={(e) =>
            change(
              e.target.value,
              !e.target.value || e.target.value === values.assist
                ? ""
                : values.assist,
            )
          }
        >
          <option value="">Por confirmar</option>
          {options.map((m) => (
            <option key={m.id} value={m.id}>
              {m.roblox}
            </option>
          ))}
        </select>
      </label>
      <label>
        Asistencia
        <select
          value={values.assist}
          onChange={(e) => change(values.author, e.target.value)}
        >
          <option value="">Por confirmar</option>
          <option value="none">Sin asistencia</option>
          {options
            .filter((m) => m.id !== values.author && values.author)
            .map((m) => (
              <option key={m.id} value={m.id}>
                {m.roblox}
              </option>
            ))}
        </select>
      </label>
      {(changed || invalid || values.revision !== stats.rev) && (
        <p role="alert">
          Cambió el acta. Revisa el gol guardado y tu borrador.{" "}
          {changed ? (
            "Cierra y vuelve a abrir."
          ) : (
            <>
              <button
                disabled={!!invalid}
                onClick={() => change(values.author, values.assist)}
              >
                Revisé el borrador
              </button>
              <button onClick={() => change("", "")}>Limpiar selección</button>
            </>
          )}
        </p>
      )}
      <p role="status">
        {operation.status !== "Cambio guardado." && operation.status}
      </p>
      <button
        className={s.primary}
        disabled={locked || changed || invalid || values.revision !== stats.rev}
        onClick={async () => {
          if (
            await save({
              op: "credit",
              goal: g.id,
              author: values.author || null,
              assist: values.assist === "none" ? null : values.assist || null,
              none: values.assist === "none",
            })
          ) {
            store(key);
            close();
          }
        }}
      >
        Guardar
      </button>
    </Window>
  );
}
function Appearance({ card, operation, locked, stats }: Props) {
  const [open, show] = useState(false),
    [who, select] = useState(""),
    [time, setTime] = useState(""),
    [why, reason] = useState("");
  const [version, remember] = useState(card.rev);
  if (card.roster.rules.starters !== 3) return null;
  const people = sides.flatMap((side) =>
    card.roster[side].members
      .filter(
        (x) =>
          x.role === "Titular" &&
          !card.state[side].covered.includes(x.id) &&
          (!card.state[side].played.includes(x.id) ||
            card.confirmed?.[side].includes(x.id)),
      )
      .map((x) => ({ ...x, side })),
  );
  const item = people.find((x) => x.id === who);
  const known = item && card.confirmed?.[item.side].includes(who);
  const parts = /^([0-9]{1,3}):([0-5][0-9])(?:[.,](\d{1,3}))?$/.exec(time);
  const ms = parts
    ? (Number(parts[1]) * 60 + Number(parts[2])) * 1000 +
      Number((parts[3] || "").padEnd(3, "0"))
    : undefined;
  if (!people.length || !stats.official) return null;
  return (
    <>
      <button
        disabled={locked}
        onClick={() => {
          remember(card.rev);
          select("");
          setTime("");
          reason("");
          show(true);
        }}
      >
        Registrar participación
      </button>
      {open && (
        <Window title="Registrar participación" close={() => show(false)}>
          <label>
            Jugador habilitado
            <select value={who} onChange={(e) => select(e.target.value)}>
              <option value="">Elige un titular</option>
              {people.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.roblox} · {card.roster[x.side].name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Ingreso deportivo {known ? "" : "(opcional)"}
            <input
              value={time}
              onChange={(e) => setTime(e.target.value)}
              placeholder="m:ss o m:ss.000"
            />
          </label>
          {item && (
            <p className={s.preview}>
              {item.roblox} ·{" "}
              {known ? "Conserva su PJ." : "Suma un partido jugado."}{" "}
              {parts
                ? "Se revisará quién estaba en cancha desde el ingreso."
                : "Sin hora, solo se habilitan TAB y MVP. No se atribuyen jugadas."}{" "}
              Se conservan titulares y marcador.
            </p>
          )}
          <label>
            Motivo privado
            <input
              value={why}
              maxLength={300}
              onChange={(e) => reason(e.target.value)}
            />
          </label>
          <p role="status">
            {version !== card.rev
              ? "Cambió el acta. Vuelve a revisar."
              : operation.status}
          </p>
          <button
            className={s.primary}
            disabled={
              locked ||
              version !== card.rev ||
              !item ||
              why.trim().length < 3 ||
              !!((known || time) && !parts)
            }
            onClick={async () => {
              if (
                item &&
                (await operation.submit("start", undefined, {
                  op: "appearance",
                  side: item.side,
                  player: who,
                  reason: why,
                  ms,
                  rev: version,
                  attempt: stats.attempt,
                }))
              )
                show(false);
            }}
          >
            Confirmar participación
          </button>
        </Window>
      )}
    </>
  );
}
function Review({ props, save }: { props: Props; save: Submit }) {
  const { card, stats: b, operation, locked } = props;
  const [open, setOpen] = useState(false);
  const [initial, setInitial] = useState(b);
  const [edit, choose] = useState<StatChange["edit"]>();
  const [id, pick] = useState("");
  const [time, setTime] = useState("");
  const [reason, explain] = useState("");
  const [evidence, prove] = useState("");
  const score = b.official!;
  const changed =
    stale(initial, b) || initial.official?.version !== score.version;
  const delta = { home: score.hg - b.hg, away: score.ag - b.ag };
  const missing = sides.find((side) => delta[side] > 0);
  const excess = b.goals.filter((g) => delta[g.side] < 0);
  const goal = excess.find((g) => g.id === id);
  const adding = edit === "insert";
  const switching = edit === "switch";
  const parts = /^(\d{1,3}):([0-5]\d)(?:[.,](\d{1,3}))?$/.exec(time.trim());
  const ms = parts
    ? (+parts[1] * 60 + +parts[2]) * 1000 +
      Number((parts[3] || "").padEnd(3, "0"))
    : undefined;
  const target = adding
    ? id === "home" || id === "away"
      ? id
      : undefined
    : switching
      ? missing
      : undefined;
  const ready = adding
    ? target && ms !== undefined && evidence.trim().length >= 3
    : !!goal;
  const result = (side: ScoreSide) =>
    (side === "home" ? b.hg : b.ag) +
    Number(target === side) -
    Number(goal?.side === side);
  const done = result("home") === score.hg && result("away") === score.ag;
  const summary = (
    <div className={s.comparison}>
      <div>
        Oficial
        <strong>
          {score.hg}–{score.ag}
        </strong>
      </div>
      <div>
        Acta
        <strong>
          {b.hg}–{b.ag}
        </strong>
      </div>
      <div>
        Por ajustar
        <strong>
          {sides.map((k) => (delta[k] > 0 ? "+" : "") + delta[k]).join(" / ")}
        </strong>
      </div>
    </div>
  );
  return (
    <section className={s.panel} aria-label="Conciliación del acta">
      <h3>Historial en revisión</h3>
      <p>
        {card.roster.home.name} · {card.roster.away.name}
      </p>
      {summary}
      <p>
        El historial queda oculto hasta que coincida con el marcador oficial.
      </p>
      <button
        className={s.primary}
        disabled={locked}
        onClick={() => {
          setInitial(b);
          setOpen(true);
        }}
      >
        Revisar goles
      </button>
      {open && (
        <Window title="Revisar goles" close={() => setOpen(false)}>
          {summary}
          <p>Local / visitante · Solo cambia el acta.</p>
          <label>
            Corrección
            <select
              value={edit ?? ""}
              onChange={(e) => {
                choose(e.target.value as StatChange["edit"]);
                pick("");
              }}
            >
              <option value="">Elige una acción</option>
              {!!excess.length && missing && (
                <option value="switch">Cambiar de equipo</option>
              )}
              {!!excess.length && (
                <option value="delete">Retirar un gol</option>
              )}
              {missing && <option value="insert">Añadir un gol omitido</option>}
            </select>
          </label>
          {edit &&
            (adding ? (
              <>
                <label>
                  Equipo
                  <select value={id} onChange={(e) => pick(e.target.value)}>
                    <option value="">Elige el equipo</option>
                    {sides
                      .filter((k) => delta[k] > 0)
                      .map((k) => (
                        <option key={k} value={k}>
                          {card.roster[k].name}
                        </option>
                      ))}
                  </select>
                </label>
                <label>
                  Tiempo deportivo (m:ss o m:ss.000)
                  <input
                    value={time}
                    maxLength={10}
                    onChange={(e) => setTime(e.target.value)}
                  />
                </label>
                <label>
                  Evidencia privada
                  <input
                    value={evidence}
                    maxLength={300}
                    onChange={(e) => prove(e.target.value)}
                  />
                </label>
                <p>Sin un instante fiable, deja la revisión pendiente.</p>
              </>
            ) : (
              <label>
                Jugada
                <select value={id} onChange={(e) => pick(e.target.value)}>
                  <option value="">Elige el gol exacto</option>
                  {excess.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.hg}–{g.ag} · {minute(g.ms)} ·{" "}
                      {card.roster[g.side].name} ·{" "}
                      {g.author
                        ? player(card.roster[g.side], g.author)
                        : "Sin identificar"}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          {ready && (
            <div className={s.preview} role="status">
              <strong>
                Acta tras el cambio · {result("home")}–{result("away")}
              </strong>
              {goal && (
                <p>
                  {switching && target
                    ? "Pasa a " +
                      card.roster[target].name +
                      " sin atribuciones."
                    : "Se retira esta jugada."}{" "}
                  {goal.assist &&
                    "Se desvincula el pase de " +
                      player(card.roster[goal.side], goal.assist) +
                      ". Revisa su total en TAB."}
                </p>
              )}
              <p>
                Se conservan las paradas y el MVP.{" "}
                {done ? "Se recuperará el historial." : "Seguirá en revisión."}
              </p>
            </div>
          )}
          <label>
            Motivo privado
            <input
              value={reason}
              maxLength={300}
              onChange={(e) => explain(e.target.value)}
            />
          </label>
          {changed ? (
            <p role="alert">Cambió la revisión. Cierra y vuelve a revisar.</p>
          ) : (
            <p role="status">
              {operation.status !== "Cambio guardado." && operation.status}
            </p>
          )}
          <button
            className={s.primary}
            disabled={locked || changed || !ready || reason.trim().length < 3}
            onClick={async () => {
              if (
                await save({
                  op: "repair",
                  edit,
                  official: score,
                  goal: goal?.id,
                  side: target,
                  reason: reason.trim(),
                  ...(adding ? { ms, evidence: evidence.trim() } : {}),
                })
              ) {
                setOpen(false);
                choose(undefined);
                pick("");
                explain("");
                setTime("");
                prove("");
              }
            }}
          >
            Confirmar corrección
          </button>
          <button onClick={() => setOpen(false)}>Dejar pendiente</button>
        </Window>
      )}
    </section>
  );
}
export function StatsDesk(props: Props) {
  const { stats: b, card, operation: op, remove, clearRemove, locked } = props;
  const [editing, edit] = useState<string>();
  const [tab, show] = useState(false);
  const [deleting, select] = useState<string>();
  const slot = ["cfp-stats", props.scope, b.attempt].join(":");
  const capture =
    op.capture &&
    b.goals.find((g) => Date.parse(g.at) === Date.parse(op.capture!));
  const goal = b.goals.find((g) => g.id === editing) || capture;
  const close = () => {
    edit(undefined);
    op.dismiss();
  };
  const save: Submit = (x) =>
    op.submit("start", undefined, { ...x, ...revision(b) });
  const final = card.outcome === "finished";
  if (b.review && b.official && final)
    return <Review props={props} save={save} />;
  if (b.review)
    return (
      <p className={s.alert}>
        Revisión pendiente. Comprueba el resultado y el intento antes de
        atribuir goles.
      </p>
    );
  return (
    <section className={s.panel} aria-label="Acta estadística">
      <div className={s.head}>
        <h3>Goles del partido</h3>
        <span>
          {
            b.goals.filter(
              (g) => !g.author || (!g.assist && !g.none) || g.conflict,
            ).length
          }{" "}
          por revisar
        </span>
      </div>
      {!b.goals.length && <p>Aún no hay goles registrados.</p>}
      {b.goals.map((g) => {
        const team = card.roster[g.side];
        return (
          <div className={s.entry} key={g.id}>
            <strong>
              {minute(g.ms)}
              <small>
                {g.hg}–{g.ag}
              </small>
            </strong>
            <div>
              <small>{team.name}</small>
              {g.conflict ? (
                <strong role="alert">Revisar participación</strong>
              ) : (
                <>
                  <b>
                    {g.author ? player(team, g.author) : "Gol por identificar"}
                  </b>
                  <small>
                    {g.assist
                      ? "Asistencia de " + player(team, g.assist)
                      : g.none
                        ? "Sin asistencia"
                        : "Asistencia pendiente"}
                  </small>
                </>
              )}
            </div>
            <button disabled={locked} onClick={() => edit(g.id)}>
              Editar
            </button>
          </div>
        );
      })}
      {final && <Appearance {...props} />}
      {b.warning && <p role="alert">{b.warning}</p>}
      {goal && (
        <Credit
          key={goal.id}
          props={props}
          goal={goal}
          close={close}
          auto={!editing}
          slot={slot}
          save={save}
        />
      )}
      {remove && !final && (
        <Window
          title="Retirar gol"
          close={() => {
            clearRemove();
            select(undefined);
          }}
        >
          <p>
            Elige el gol de {card.roster[remove].name}. Se retirarán sus
            atribuciones y se recalculará la secuencia.
          </p>
          {b.goals
            .filter((g) => g.side === remove)
            .map((g) => (
              <button
                key={g.id}
                aria-pressed={deleting === g.id}
                onClick={() => select(g.id)}
              >
                {minute(g.ms)} · {g.hg}–{g.ag} ·{" "}
                {g.author
                  ? player(card.roster[remove], g.author)
                  : "Por identificar"}
              </button>
            ))}
          <p role="status">{op.status}</p>
          <button
            className={s.danger}
            disabled={
              locked ||
              !b.goals.some((g) => g.id === deleting && g.side === remove)
            }
            onClick={async () => {
              if (await save({ op: "remove", goal: deleting })) {
                clearRemove();
                select(undefined);
              }
            }}
          >
            Confirmar retirada
          </button>
        </Window>
      )}
      {final && (
        <>
          <div className={s.head}>
            <h3>Estadísticas de Roblox</h3>
            <button onClick={() => show(!tab)} aria-expanded={tab}>
              {tab ? "Cerrar TAB" : "Abrir TAB"}
            </button>
          </div>
          {tab && <Tab props={props} slot={slot} save={save} />}
          <Award props={props} save={save} />
        </>
      )}
    </section>
  );
}
function participants(c: Card, side: ScoreSide) {
  return c.roster[side].members.filter((m) =>
    c.state[side].played.includes(m.id),
  );
}
function Award({
  props: { card, stats: b, locked, operation },
  save,
}: {
  props: Props;
  save: Submit;
}) {
  const [draft, set] = useState<{
    player: string;
    rev: number;
    presence: number;
  }>();
  const [reason, note] = useState("");
  const value = draft?.player ?? b.mvp ?? "";
  const outdated =
    draft && (draft.rev !== b.rev || draft.presence !== b.presence);
  return (
    <div className={s.summary}>
      <label>
        MVP oficial de Roblox
        <select
          value={value}
          onChange={(e) => set({ player: e.target.value, ...revision(b) })}
        >
          <option value="">Por confirmar</option>
          {sides.map((side) => (
            <optgroup key={side} label={card.roster[side].name}>
              {participants(card, side).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.roblox}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      {b.mvp && value !== b.mvp && (
        <label>
          Motivo de corrección
          <input
            maxLength={300}
            value={reason}
            onChange={(e) => note(e.target.value)}
          />
        </label>
      )}
      {outdated && (
        <p role="alert">
          Cambió el acta. Revisa la selección.{" "}
          <button onClick={() => set(undefined)}>Ver guardado</button>
        </p>
      )}
      <button
        disabled={
          locked ||
          !!outdated ||
          value === (b.mvp ?? "") ||
          (!!b.mvp && reason.trim().length < 3)
        }
        onClick={async () => {
          if (await save({ op: "mvp", player: value || null, reason })) {
            set(undefined);
            note("");
          }
        }}
      >
        Guardar MVP
      </button>
      <span role="status">{operation.status}</span>
    </div>
  );
}
function Tab({
  props: { card, stats: b, locked },
  slot,
  save,
}: {
  props: Props;
  slot: string;
  save: Submit;
}) {
  const [side, pick] = useState<ScoreSide>("home");
  const counts = (id: string) => ({
    goals: b.goals.filter((g) => !g.conflict && g.author === id).length,
    links: b.goals.filter((g) => !g.conflict && g.assist === id).length,
  });
  function fresh() {
    return Object.fromEntries(
      sides.flatMap((t) =>
        participants(card, t).map((p) => [
          p.id,
          b.totals[p.id] ?? { assists: null, saves: null },
        ]),
      ),
    ) as Record<string, Line>;
  }
  const key = slot + ":tab";
  const [draft, set] = useState(() =>
    read(key, { rows: fresh(), ...revision(b), dirty: false }),
  );
  const rows = draft.dirty ? draft.rows : fresh();
  const outdated =
    draft.dirty && (draft.rev !== b.rev || draft.presence !== b.presence);
  const [confirm, ask] = useState(false);
  const players = participants(card, side);
  const total = (field: keyof Line) =>
    players.reduce(
      (sum, m) =>
        sum +
        (rows[m.id]?.[field] ?? (field === "assists" ? counts(m.id).links : 0)),
      0,
    );
  function cell(id: string, name: string, field: keyof Line, label: string) {
    const value = rows[id]?.[field] ?? null;
    const base = value ?? (field === "assists" ? counts(id).links : 0);
    function update(n: number | null) {
      const next = {
        rows: { ...rows, [id]: { ...rows[id], [field]: n } },
        ...revision(b),
        dirty: true,
      };
      set(next);
      store(key, next);
      ask(false);
    }
    return (
      <div>
        <small>{label}</small>
        <div className={s.step}>
          <button
            aria-label={"Restar " + label + " " + name}
            disabled={base <= 0}
            onClick={() => update(base - 1)}
          >
            −
          </button>
          <input
            type="number"
            inputMode="numeric"
            min="0"
            step="1"
            aria-label={label + " " + name}
            value={value ?? ""}
            placeholder={field === "assists" && base ? String(base) : "—"}
            onChange={(e) =>
              update(e.target.value === "" ? null : Number(e.target.value))
            }
          />
          <button
            aria-label={"Sumar " + label + " " + name}
            onClick={() => update(base + 1)}
          >
            +
          </button>
        </div>
      </div>
    );
  }
  return (
    <div>
      <p>
        El total de asistencias incluye los pases vinculados. Deja en blanco lo
        que falte por revisar.
      </p>
      <div className={s.tabs}>
        {sides.map((t) => (
          <button key={t} aria-pressed={side === t} onClick={() => pick(t)}>
            {card.roster[t].name}
          </button>
        ))}
      </div>
      <fieldset disabled={outdated || locked}>
        {players.map((p) => (
          <div key={p.id} className={s.row}>
            <div>
              <strong translate="no">{p.roblox}</strong>
              <small>
                {counts(p.id).goals} goles · {counts(p.id).links} asist.
                vinculadas
              </small>
            </div>
            {cell(p.id, p.roblox, "assists", "Asistencias totales")}
            {cell(p.id, p.roblox, "saves", "Paradas")}
          </div>
        ))}
      </fieldset>
      <p>
        {total("assists")} asistencias · {total("saves")} paradas ·{" "}
        {
          players.filter(
            (p) => rows[p.id]?.assists == null || rows[p.id]?.saves == null,
          ).length
        }{" "}
        filas pendientes
      </p>
      {outdated ? (
        <p role="alert">
          Cambió el acta. Se conserva tu copia.{" "}
          <button
            onClick={() => {
              store(key);
              set({ rows: fresh(), ...revision(b), dirty: false });
              ask(false);
            }}
          >
            Descartar y ver guardado
          </button>
        </p>
      ) : (
        <div className={s.head}>
          <span>{draft.dirty ? "Cambios sin guardar" : "Sin cambios"}</span>
          {confirm ? (
            <>
              <button onClick={() => ask(false)}>Volver</button>
              <button
                className={s.primary}
                disabled={locked}
                onClick={async () => {
                  if (await save({ op: "tab", totals: rows })) {
                    store(key);
                    set({ ...draft, dirty: false });
                    ask(false);
                  }
                }}
              >
                Confirmar TAB
              </button>
            </>
          ) : (
            <button
              disabled={!draft.dirty || locked || b.conflict}
              onClick={() => ask(true)}
            >
              Guardar TAB
            </button>
          )}
        </div>
      )}
    </div>
  );
}
