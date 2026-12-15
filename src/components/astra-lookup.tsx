"use client";
import { useState } from "react";
import { checkSlot } from "@/app/mi-cuenta/actions";
import { stateLabels } from "@/lib/applications";
import s from "./astra.module.css";
export function Lookup({
  onPick,
  selected,
  disabled,
}: {
  onPick: (ref?: string, label?: string) => void;
  selected?: string;
  disabled?: boolean;
}) {
  const [q, set] = useState(""),
    [busy, wait] = useState(false),
    [msg, say] = useState("");
  return (
    <div className={s.lookup}>
      {selected ? (
        <>
          <b>{selected} · Datos vinculados</b>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              onPick();
              set("");
            }}
          >
            Agregar manualmente
          </button>
        </>
      ) : (
        <>
          <label>
            Buscar jugador
            <input
              placeholder="@usuarioCFP o código temporal"
              maxLength={32}
              value={q}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              onChange={(e) => set(e.target.value)}
            />
          </label>
          <div className={s.actions}>
            <button
              type="button"
              disabled={busy || disabled || !q.trim()}
              onClick={async () => {
                wait(true);
                try {
                  const res = await checkSlot("lookup", { query: q.trim() });
                  say(res.error || "");
                  if (res.ref) onPick(res.ref, res.label);
                } catch {
                  say("Vuelve a intentarlo.");
                } finally {
                  wait(false);
                }
              }}
            >
              Buscar jugador
            </button>
            <span>O agregar manualmente abajo</span>
          </div>
          <span role="status">{msg}</span>
        </>
      )}
    </div>
  );
}
const states: Record<string, string> = {
  ...stateLabels,
  accepted: "Aceptada",
  declined: "Rechazada",
  expired: "Vencida",
};
type Detail = {
  team: string;
  state: string;
  until: string;
  slots: { slot: number; state: string }[];
};
export function Receipt() {
  const [key, set] = useState(""),
    [msg, say] = useState(""),
    [result, show] = useState<Detail>(),
    [busy, wait] = useState(false);
  async function run(op: string, data = {}) {
    wait(true);
    say("");
    try {
      const r = await checkSlot(op, { secret: key.trim(), ...data });
      if (r.error) {
        show(undefined);
        say(r.error);
      } else if (op === "rotate" || op === "revoke") {
        set(r.secret ?? "");
        show(undefined);
        say(
          r.secret
            ? "Copia tu nuevo comprobante. El anterior ya no sirve."
            : "Acceso revocado.",
        );
      } else {
        show(r);
        if (op === "replace") say("Cambio registrado.");
      }
    } catch {
      say("Comprueba el estado antes de repetir.");
    } finally {
      wait(false);
    }
  }
  return (
    <section className={s.box} id="comprobante">
      <h2>Comprobante privado</h2>
      <p>Consulta tu solicitud sin iniciar sesión. No compartas esta clave.</p>
      <label>
        Clave del comprobante
        <input
          autoComplete="off"
          value={key}
          onChange={(e) => {
            set(e.target.value);
            show(undefined);
          }}
        />
      </label>
      <button disabled={busy || !key} onClick={() => run("receipt")}>
        Consultar solicitud
      </button>
      <span role="status">{msg}</span>
      {result && (
        <>
          <h3>
            {result.team} · {states[result.state]}
          </h3>
          <small>
            Acceso hasta {new Date(result.until).toLocaleString("es-CR")}
          </small>
          {result.slots.map((v) => (
            <div key={v.slot}>
              <b>
                Plaza {v.slot + 1} · {states[v.state]}
              </b>
              {["pending", "waiting"].includes(result.state) &&
                ["declined", "expired"].includes(v.state) && (
                  <details>
                    <summary>Sustituir esta plaza</summary>
                    <Lookup
                      disabled={busy}
                      onPick={(ref) => run("replace", { slot: v.slot, ref })}
                    />
                    <form
                      className={s.stack}
                      onSubmit={(e) => {
                        e.preventDefault();
                        run("replace", {
                          slot: v.slot,
                          ...Object.fromEntries(new FormData(e.currentTarget)),
                        });
                      }}
                    >
                      <label>
                        Roblox
                        <input name="roblox" required />
                      </label>
                      <label>
                        TikTok privado
                        <input name="tiktok" required />
                      </label>
                      <button disabled={busy}>
                        Guardar sustitución manual
                      </button>
                    </form>
                  </details>
                )}
            </div>
          ))}
          <div className={s.actions}>
            <button disabled={busy} onClick={() => run("rotate")}>
              Renovar clave
            </button>
            <button
              disabled={busy}
              className={s.muted}
              onClick={() => {
                if (confirm("¿Revocar el acceso por comprobante?"))
                  run("revoke");
              }}
            >
              Revocar
            </button>
          </div>
        </>
      )}
    </section>
  );
}
