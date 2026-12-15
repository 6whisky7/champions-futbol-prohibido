"use client";
import { localPilot } from "@/lib/astra";
import { createClient } from "@supabase/supabase-js";
import { getSupabaseConfig } from "@/lib/supabase/config";
import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Receipt } from "@/components/astra-lookup";
import s from "@/components/astra.module.css";
let singleton: ReturnType<typeof makePlayer>;
function player() {
  return (singleton ??= makePlayer());
}
function makePlayer() {
  const { url, publishableKey } = getSupabaseConfig();
  return createClient(url, publishableKey, {
    auth: { storageKey: "cfp-astra-player", flowType: "implicit" },
  });
}
type Profile = {
  display: string;
  handle: string;
  roblox?: string;
  tiktok?: string;
  visible: boolean;
  searchable: boolean;
  photo?: string;
};
type Data = {
  profile?: Profile;
  invites?: {
    id: string;
    state: string;
    team: string;
    event: string;
    slot: number;
    role: string;
    deadline: string;
    crest: string;
  }[];
  claims?: { context: string; stage: string; edition: string }[];
  sessions: { created: string; current: boolean }[];
};
const labels: Record<string, string> = {
  accepted: "Aceptada · falta aprobación",
  approved: "Equipo aprobado",
  expired: "Vencida",
  declined: "Rechazada",
  pending: "Pendiente",
  linked: "Vinculado",
  revoked: "Rectificado",
  denied: "Denegado",
  withdrawn: "Retirado",
};
const date = (v: string) => new Date(v).toLocaleString("es-CR");
export function Account() {
  const [user, set] = useState<Data | null>(),
    [msg, say] = useState(""),
    [busy, wait] = useState(false),
    [mode, choose] = useState("Entrar"),
    [code, give] = useState(""),
    [claim, target] = useState(""),
    [preview, show] = useState("");
  async function load() {
    const client = player();
    const { data, error } = await client.rpc("astra_me", { op: "read" });
    if (error || !data) {
      await client.auth.signOut({ scope: "local" });
      set(null);
      say("Sesión no disponible o perfil de baja.");
      return;
    }
    set(data);
    show("");
    if (data.profile?.photo) {
      const { data: path } = await client.rpc("astra_path", {
        obj: data.profile.photo,
      });
      if (path) show("/api/foto?id=" + data.profile.photo);
      else {
        const { data: files } = await client.storage.from("astra6").list();
        const path = files?.find((f) => f.id === data.profile.photo)?.name;
        if (path) {
          const { data: file } = await client.storage
            .from("astra6")
            .download(path);
          if (file) show(URL.createObjectURL(file));
        }
      }
    }
  }
  useEffect(() => {
    const client = player();
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY") choose("Cambiar contraseña");
      if (session && event !== "TOKEN_REFRESHED") {
        target(new URLSearchParams(location.search).get("ficha") ?? "");
        setTimeout(() => void load(), 0);
      } else if (!session) {
        set(null);
        give("");
        show("");
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(
    () => () => {
      if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    say("");
    try {
      await fn();
    } catch {
      say("No se pudo confirmar el cambio. Comprueba la sesión y los datos.");
    } finally {
      wait(false);
    }
  }
  async function action(op: string, d = {}, success = "Cambio guardado.") {
    const client = player();
    const { data, error } = await client.rpc("astra_me", { op, d });
    if (error) {
      say(
        error.code === "23505"
          ? "Ese alias o vínculo ya existe."
          : "Revisa los campos o actualiza la sesión.",
      );
      return false;
    }
    if (data.code) give(data.code);
    if (op === "save") give("");
    if (op === "retire") {
      await client.auth.signOut();
      set(null);
    } else await load();
    say(data.error ?? success);
    return !data.error;
  }
  async function erase(id?: string) {
    if (!id) return;
    const bucket = player().storage.from("astra6");
    const { data } = await bucket.list();
    const item = data?.find((x) => x.id === id);
    if (item && (await bucket.remove([item.name])).error)
      throw Error("Storage");
  }
  const p = user?.profile;
  const fixtures = user?.invites ?? [];
  return (
    <main className={s.page} id="contenido">
      <div className={s.hero}>
        <div>
          <small>{localPilot ? "CFP / LABORATORIO LOCAL" : "CFP / JUGADORES"}</small>
          <h1>{p?.display || "Mi cuenta"}</h1>
          <p>
            {p
              ? "@" +
                p.handle +
                " · " +
                (p.visible ? "Ficha visible" : "Perfil privado")
              : "Tu perfil de jugador es opcional."}
          </p>
        </div>
        {!preview && fixtures.find((f) => f.state === "approved") && (
          <Image
            src={
              "/avatares/v1/" +
              fixtures.find((f) => f.state === "approved")!.crest +
              "-0-128.webp"
            }
            alt=""
            width={96}
            height={96}
            unoptimized
          />
        )}
        {preview && (
          <Image
            className={s.avatar}
            unoptimized
            src={preview}
            width={96}
            height={96}
            alt=""
            onError={() => show("")}
          />
        )}
        <Link href="/jugadores">Estadísticas y carrera →</Link>
      </div>
      <div className={s.actions}>
        <Link href="/eventos">Inscribir equipo</Link>
        <a href="#comprobante">Consultar comprobante</a>
        {user && (
          <>
            <a href="#bandeja">Invitaciones</a>
            <a href="#ajustes">Configuración</a>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await player().auth.signOut({ scope: "local" });
                })
              }
            >
              Cerrar sesión
            </button>
          </>
        )}
      </div>
      <p
        style={{ marginBlock: 14, position: "sticky", top: 6, zIndex: 2 }}
        className={msg ? s.badge : ""}
        role="status"
      >
        {busy ? "Procesando…" : msg}
      </p>
      <div className={s.grid}>
        <div className={s.stack}>
          {user === undefined ? (
            <p>Cargando sesión…</p>
          ) : !user || mode === "Cambiar contraseña" ? (
            <section className={s.box}>
              <h2>{mode}</h2>
              {!user && (
                <div className={s.actions}>
                  {["Entrar", "Crear cuenta", "Recuperar acceso"].map((m) => (
                    <button
                      className={m === mode ? "" : s.muted}
                      key={m}
                      onClick={() => {
                        choose(m);
                        say("");
                      }}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              )}
              <form
                className={s.stack}
                onSubmit={(e) => {
                  e.preventDefault();
                  const fd = new FormData(e.currentTarget),
                    email = String(fd.get("email")).trim().toLowerCase(),
                    password = String(fd.get("password"));
                  void run(async () => {
                    const { auth } = player(),
                      redirectTo = location.origin + "/mi-cuenta";
                    if (
                      localPilot && !user &&
                      (!/^[a-z0-9._+-]+@example\.invalid$/.test(email) ||
                        email === "owner@example.invalid")
                    ) {
                      say(
                        "Usa una cuenta ficticia de jugador @example.invalid.",
                      );
                      return;
                    }
                    const { error } =
                      mode === "Cambiar contraseña"
                        ? await auth.updateUser({ password })
                        : mode === "Crear cuenta"
                          ? await auth.signUp({
                              email,
                              password,
                              options: { emailRedirectTo: redirectTo },
                            })
                          : mode === "Recuperar acceso"
                            ? await auth.resetPasswordForEmail(email, {
                                redirectTo,
                              })
                            : await auth.signInWithPassword({
                                email,
                                password,
                              });
                    if (error) {
                      say(
                        "Revisa los datos, la confirmación del correo o el plazo del enlace.",
                      );
                      return;
                    }
                    if (mode === "Cambiar contraseña") {
                      choose("Entrar");
                      say("Contraseña guardada.");
                    } else if (mode !== "Entrar")
                      say(
                        localPilot ? "Revisa el buzón local de prueba y abre el enlace en este navegador." : "Si el correo es válido, abrí el enlace que recibirás en este navegador.",
                      );
                  });
                }}
              >
                {!user && (
                  <label>
                    {localPilot ? "Correo de prueba" : "Correo electrónico"}
                    <input
                      type="email"
                      required
                      name="email"
                      placeholder={localPilot ? "jugador@example.invalid" : undefined}
                      autoComplete="email"
                    />
                  </label>
                )}
                {mode !== "Recuperar acceso" && (
                  <label>
                    Contraseña · 10 caracteres o más
                    <input
                      name="password"
                      type="password"
                      minLength={10}
                      required
                      autoComplete={
                        mode === "Entrar" ? "current-password" : "new-password"
                      }
                    />
                  </label>
                )}
                <button disabled={busy}>Continuar</button>
              </form>
              {localPilot && <a href={process.env.NEXT_PUBLIC_SUPABASE_URL?.endsWith(":58921") ? "http://127.0.0.1:58924" : "http://127.0.0.1:58624"} target="_blank" rel="noreferrer">
                Abrir buzón local de prueba ↗
              </a>}
            </section>
          ) : (
            <>
              {p && (
                <>
                  <section className={s.box} id="bandeja">
                    <div className={s.row}>
                      <h2>Invitaciones</h2>
                      <button
                        className={s.muted}
                        disabled={busy}
                        onClick={() => run(load)}
                      >
                        Actualizar
                      </button>
                    </div>
                    {!fixtures.some((v) => v.state !== "approved") && (
                      <p>No tienes invitaciones pendientes.</p>
                    )}
                    {fixtures
                      .filter((v) => v.state !== "approved")
                      .map((v) => (
                        <article className={s.stack} key={v.id + v.slot}>
                          <div className={s.actions}>
                            <Image
                              unoptimized
                              width={50}
                              height={50}
                              src={"/escudos-mini/" + v.crest + ".png"}
                              alt=""
                            />
                            <div>
                              <h3>
                                {v.team} · {v.role}
                              </h3>
                              {v.event}
                            </div>
                          </div>
                          <div className={s.badge}>
                            {labels[v.state]} · {date(v.deadline)}
                          </div>
                          {v.state === "pending" && (
                            <form
                              className={s.stack}
                              onSubmit={(e) => {
                                e.preventDefault();
                                void run(async () => {
                                  await action("accept", {
                                    id: v.id,
                                    slot: v.slot,
                                    consent: true,
                                  });
                                });
                              }}
                            >
                              <label>
                                <input required type="checkbox" />
                                Autorizo compartir mi Roblox (
                                {p.roblox || "falta completar"}) y TikTok (
                                {p.tiktok || "falta completar"}) con la
                                organización. Roblox podrá figurar en la
                                plantilla pública. TikTok queda privado.
                              </label>
                              <div className={s.actions}>
                                <button disabled={busy}>Aceptar plaza</button>
                                <button
                                  type="button"
                                  className={s.muted}
                                  disabled={busy}
                                  onClick={() =>
                                    run(async () => {
                                      await action("decline", {
                                        id: v.id,
                                        slot: v.slot,
                                      });
                                    })
                                  }
                                >
                                  Rechazar
                                </button>
                              </div>
                            </form>
                          )}
                        </article>
                      ))}
                  </section>
                  <section className={s.box}>
                    <h2>Mis equipos</h2>
                    {fixtures
                      .filter((v) => v.state === "approved")
                      .map((v) => (
                        <p key={v.id}>
                          {v.team} · {v.event} · {v.role}
                        </p>
                      ))}
                    {!fixtures.some((v) => v.state === "approved") && (
                      <p>
                        Se muestran tras tu aceptación y la aprobación del
                        equipo.
                      </p>
                    )}
                  </section>
                  <section className={s.box}>
                    <h2>Historial deportivo</h2>
                    <Link href="/jugadores">Buscar una ficha de edición</Link>
                    <div id="vinculo" />
                    {claim && (
                      <form
                        className={s.stack}
                        onSubmit={(e) => {
                          e.preventDefault();
                          const proof = new FormData(e.currentTarget).get(
                            "proof",
                          );
                          void run(async () => {
                            if (
                              await action(
                                "claim",
                                {
                                  context: claim,
                                  proof,
                                  ...Object.fromEntries(
                                    [
                                      ...new URLSearchParams(location.search),
                                    ].filter(
                                      ([k]) => k === "event" || k === "key",
                                    ),
                                  ),
                                },
                                "Solicitud privada enviada.",
                              )
                            )
                              target("");
                          });
                        }}
                      >
                        <Link
                          href={
                            new URLSearchParams(location.search).has("event")
                              ? "/jugadores?evento=" +
                                new URLSearchParams(location.search).get(
                                  "event",
                                ) +
                                "&key=" +
                                new URLSearchParams(location.search).get("key")
                              : "/jugadores?id=" + claim
                          }
                        >
                          Revisar ficha seleccionada
                        </Link>
                        <label>
                          Prueba privada para el organizador
                          <textarea
                            required
                            minLength={12}
                            maxLength={400}
                            name="proof"
                            placeholder="Referencia verificable del partido o registro. Sin contraseñas ni documentos personales."
                          />
                        </label>
                        <button disabled={busy}>Solicitar vínculo</button>
                      </form>
                    )}
                    {user.claims?.map((c, i) => (
                      <div className={s.row} key={i}>
                        <Link href={"/jugadores?id=" + c.context}>
                          {c.edition}
                        </Link>
                        {labels[c.stage]}
                        {["linked", "pending"].includes(c.stage) && (
                          <button
                            className={s.muted}
                            disabled={busy}
                            onClick={() => {
                              if (
                                confirm(
                                  "¿Retirar el vínculo sin borrar las actas?",
                                )
                              )
                                void run(async () => {
                                  await action("detach", {
                                    context: c.context,
                                  });
                                });
                            }}
                          >
                            Desvincular
                          </button>
                        )}
                      </div>
                    ))}
                  </section>
                </>
              )}
              <section className={s.box} id="ajustes">
                <h2>{p ? "Configuración" : "Completa tu ficha"}</h2>
                <form
                  className={s.stack}
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    void run(async () => {
                      await action("save", {
                        ...Object.fromEntries(fd),
                        visible: fd.has("visible"),
                        searchable: fd.has("searchable"),
                      });
                    });
                  }}
                >
                  <label>
                    Usuario CFP
                    <input
                      name="handle"
                      defaultValue={p?.handle}
                      required
                      pattern="@?[A-Za-z][A-Za-z0-9_]{2,23}"
                      placeholder="jugador_10"
                    />
                  </label>
                  <label>
                    Nombre visible
                    <input
                      name="display"
                      defaultValue={p?.display}
                      required
                      maxLength={45}
                    />
                  </label>
                  <label>
                    Roblox
                    <input
                      name="roblox"
                      defaultValue={p?.roblox ?? ""}
                      maxLength={21}
                    />
                  </label>
                  <label>
                    TikTok privado
                    <input
                      name="tiktok"
                      defaultValue={p?.tiktok ?? ""}
                      maxLength={25}
                    />
                  </label>
                  <p>
                    Son cuentas declaradas. Confirmar el correo no las verifica.
                    Editarlas no cambia inscripciones aceptadas ni actas.
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      name="visible"
                      defaultChecked={p?.visible}
                    />
                    Mostrar nombre, alias, foto y carrera en las fichas
                    vinculadas
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      name="searchable"
                      defaultChecked={p?.searchable}
                    />
                    Permitir invitaciones buscando mi alias exacto
                  </label>
                  <button disabled={busy}>Guardar perfil</button>
                </form>
              </section>
            </>
          )}
        </div>
        <div className={s.stack}>
          {p && (
            <>
              <section className={s.box}>
                <h2>Invitación privada</h2>
                <p>
                  Comparte un código de un solo uso. Caduca en 15 minutos. Cada
                  código nuevo sustituye al anterior.
                </p>
                <button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await action("code", {}, "Código listo.");
                    })
                  }
                >
                  Generar código
                </button>
                {code && <code className={s.badge}>{code}</code>}
              </section>
              <section className={s.box}>
                <h2>Foto opcional</h2>
                <p>
                  JPG, PNG o WebP · 2 MB máximo. Sin foto se usa el avatar del
                  equipo.
                </p>
                <input
                  type="file"
                  aria-label="Subir foto"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    void run(async () => {
                      if (file.size > 2097152) {
                        say("La foto supera los 2 MB.");
                        return;
                      }
                      const { data } = await player().auth.getSession();
                      const r = await fetch("/api/foto", {
                        method: "POST",
                        headers: {
                          Authorization: "Bearer " + data.session?.access_token,
                        },
                        body: file,
                      });
                      if (!r.ok) {
                        say(
                          "Imagen no válida. Prueba otro archivo de hasta 12 megapíxeles.",
                        );
                        return;
                      }
                      await erase(p.photo);
                      await load();
                      say("Foto guardada.");
                    });
                  }}
                />
                {p.photo && (
                  <button
                    disabled={busy}
                    className={s.muted}
                    onClick={() =>
                      run(async () => {
                        await erase(p.photo);
                        await action("remove");
                      })
                    }
                  >
                    Quitar foto
                  </button>
                )}
              </section>
            </>
          )}
          {user && (
            <section className={s.box}>
              <h2>Sesiones</h2>
              {user.sessions.map((v, i) => (
                <p key={i}>
                  {v.current ? "Esta sesión" : "Otra sesión"} ·{" "}
                  {date(v.created)}
                </p>
              ))}
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const r = await player().auth.signOut({ scope: "others" });
                    if (r.error) throw r.error;
                    await load();
                  })
                }
              >
                Cerrar otras sesiones
              </button>
              {p && (
                <details>
                  <summary>Baja deportiva</summary>
                  <p>
                    Oculta tu ficha, desvincula tu historial y rechaza
                    invitaciones pendientes. Se conservan las actas y las
                    inscripciones aceptadas. Tu acceso deportivo quedará
                    inhabilitado. No elimina el registro de Auth.
                  </p>
                  <button
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "¿Dar de baja el perfil deportivo? Esta acción es permanente.",
                        )
                      )
                        void run(async () => {
                          await erase(p.photo);
                          await action("retire");
                        });
                    }}
                  >
                    Dar de baja
                  </button>
                </details>
              )}
            </section>
          )}
          <Receipt />
        </div>
      </div>
    </main>
  );
}
