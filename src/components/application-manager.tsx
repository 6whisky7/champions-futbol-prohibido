"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Occupancy } from "./occupancy";
import { ExpiryTime } from "./expiry-time";
import { RosterLineup } from "./roster-lineup";
import { SaveStatus } from "./save-status";
import { TeamRosterEditor } from "./team-roster-editor";
import { TeamIdentityEditor } from "./team-identity-editor";
import { listenTeamUpdates, notifyTeamUpdate } from "./team-update";
import Image from "next/image";
import { crests } from "@/lib/crests";
import { type Application, type RosterSettings, type SavedChecks, stateLabels } from "@/lib/applications";
import { reviewApplication } from "@/app/admin/solicitudes/actions";
import { RequirementChecks } from "@/components/requirement-checks";
const actionLabels: Record<string, string> = {
  test_fixture: "Plantilla admitida para ensayo privado",
  confirm: "Capitán confirmado",
  requirements: "Requisitos revisados",
  requirement: "Comprobación de integrante",
  approve: "Equipo aprobado",
  reject: "Solicitud rechazada",
  correct: "Datos corregidos",
  edit_team: "Ficha del equipo actualizada",
  edit_member: "Datos de integrante corregidos",
  replace_member: "Plantilla modificada",
  swap_roles: "Titular y suplente intercambiados",
  change_captain: "Capitán cambiado",
  promote: "Promoción desde espera",
  pending: "Solicitud recibida",
  waiting: "Ingreso a espera",
  expired: "Plazo vencido",
};
function formatTime(value: string) {
  return (
    new Date(new Date(value).getTime() - 6 * 3600000)
      .toISOString()
      .slice(0, 16)
      .replace("T", " ") + " · Costa Rica"
  );
}
export function ApplicationManager({
  items,
  eventId,
  capacity,
  open,
  locked,
  identityLocked,
  roster,
  initialFilter = "pending",
  initialSelected, invites=[],
}: {
  items: Application[]; invites?: {id:string;accepted:number;count:number}[];
  eventId: string;
  capacity: number;
  open: boolean;
  locked: boolean;
  identityLocked: boolean;
  roster: RosterSettings;
  initialFilter?: string;
  initialSelected?: string;
}) {
  const [filter, setFilter] = useState(initialFilter),
    [search, setSearch] = useState(""),
    [selected, setSelected] = useState<string | null>(initialSelected ?? null),
    [reason, setReason] = useState(""),
    [message, setMessage] = useState(""),
    [busy, setBusy] = useState(false),
    [editing, setEditing] = useState(false),
    [decisionPanel, setDecisionPanel] = useState<"reject" | "promote">(),
    [editingIdentity, setEditingIdentity] = useState(false);
  const router = useRouter();
  useEffect(() => listenTeamUpdates(eventId, () => router.refresh()), [eventId, router]);
  useEffect(() => {
    if (!selected) return;
    function refresh() { if (!document.hidden) router.refresh(); }
    const timer = window.setInterval(refresh, 8000);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, selected]);
  const pending = items.filter((a) => a.state === "pending").length,
    approved = items.filter((a) => a.state === "approved").length;
  const term = search.toLowerCase();
  const visible = items.filter((item) => (!filter || item.state === filter) &&
    `${item.payload.name} ${item.payload.members[Number(item.payload.captain)]?.roblox}`.toLowerCase().includes(term));
  const [savedChecks, setSavedChecks] = useState<SavedChecks>();
  const selectedItem = items.find((item) => item.id === selected);
  const a = selectedItem && savedChecks?.id === selectedItem.id && savedChecks.review_version > selectedItem.review_version
    ? { ...selectedItem, ...savedChecks } : selectedItem;
  const pendingInvites=invites.some(v=>v.id===selected&&v.count>v.accepted);
  const canEdit = Boolean(a && !locked && !a.anonymized_at && ["waiting", "pending", "approved"].includes(a.state));
  async function act(decision: string) {
    if (!a) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await reviewApplication(a.id, decision, a.review_version, decision === "reject" || decision === "promote" ? reason : "");
      setMessage(result);
      if (result === "Guardado.") {
        router.refresh();
        notifyTeamUpdate(eventId);
        setDecisionPanel(undefined);
        setReason("");
      }
    } catch {
      setMessage(
        "No se pudo confirmar el guardado. Conserva los campos y consulta el estado antes de repetir.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Occupancy pending={pending} approved={approved} capacity={capacity} />
      <p className="admin-note">Inscripciones {open ? "abiertas" : "cerradas"} · {items.filter((item) => item.state === "waiting").length} equipos en lista de espera</p>
      <div className="event-form admin-filters">
        <label htmlFor="application-search">Buscar equipo o capitán</label>
        <input
          id="application-search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <label htmlFor="application-state">Estado</label>
        <select
          id="application-state"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">Todos</option>
          {Object.entries(stateLabels).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <ul
        className="application-list admin-request-list"
        id="application-list"
        tabIndex={-1}
      >
        {visible.map((a) => (
            <li key={a.id}>
              <Image
                src={crests.find((c) => c.id === a.payload.crest)?.src ?? ""}
                alt={`Escudo ${a.payload.crest}`}
                width={72}
                height={72}
              />
              <div>
                <h2>{a.payload.name}</h2>
                <p>
                  <span className="admin-state" data-state={a.state}>
                    {stateLabels[a.state]}
                  </span>{" "}
                  · Capitán:{" "}
                  {a.payload.members[Number(a.payload.captain)]?.roblox || "Sin datos"} · {a.payload.members.length} integrantes
                </p>
                <p>Solicitud: {formatTime(a.created_at)} · {a.requirements_checked ? "Requisitos revisados" : "Requisitos por revisar"}</p>
                <p className="admin-note">{a.state === "pending" ? "Siguiente: " + (!a.captain_confirmed ? "confirmar capitán" : !a.requirements_checked ? "comprobar requisitos" : "decidir aprobación") : a.state === "waiting" ? open ? "Promoción si queda cupo" : "Espera con inscripciones cerradas" : "Consultar ficha e historial"}</p>
                {a.expires_at && a.state === "pending" && (
                  <ExpiryTime at={a.expires_at} />
                )}
                <button
                  className="trophy-button"
                  aria-label={"Revisar " + a.payload.name}
                  disabled={busy}
                  onClick={() => {
                    setSelected(a.id);
                    requestAnimationFrame(() => {
                      document.getElementById("detail-title")?.focus();
                      document
                        .getElementById("application-detail")
                        ?.scrollIntoView({
                          behavior: "instant",
                          block: "start",
                        });
                    });
                    setReason("");
                    setMessage("");
                    setEditing(false);
                    setEditingIdentity(false);
                    setDecisionPanel(undefined);
                  }}
                >
                  Revisar
                </button>
              </div>
            </li>
          ))}
      </ul>
      {!visible.length && (
        <div className="admin-empty compact">
          <h2>No hay solicitudes para esta vista</h2>
          <p>Cambia el estado o la búsqueda para consultar otros equipos.</p>
        </div>
      )}
      {a && (
        <section className="application-detail" id="application-detail">
          <h2 id="detail-title" tabIndex={-1}>
            Equipo · {a.payload.name}
          </h2>
          <p>
            {stateLabels[a.state]} · Solicitud del {formatTime(a.created_at)}
          </p>
          <Image src={"/escudos-mini/" + a.payload.crest + ".png"} width={84} height={84} alt="Escudo del equipo" unoptimized />
          {!locked && <div className="review-actions" aria-label="Acciones de la solicitud">
            {pendingInvites&&<p>Faltan invitaciones por aceptar. Las referencias cfp_ son plazas reservadas sin datos confirmados.</p>}
            {a.state === "pending" && <button type="button" className="action-link" data-action="approve"
              disabled={busy || pendingInvites || !a.captain_confirmed || !a.requirements_checked || !a.member_checks?.every((m) => m.follow && m.group && m.friend) || a.member_checks?.length !== a.payload.members.length}
              onClick={() => void act("approve")}>Aprobar solicitud</button>}
            {["pending", "waiting"].includes(a.state) && <button type="button" className="trophy-button review-reject"
              data-action="reject" disabled={busy} aria-expanded={decisionPanel === "reject"}
              onClick={() => { setEditing(false); setReason(""); setDecisionPanel(decisionPanel === "reject" ? undefined : "reject"); }}>
              Rechazar solicitud
            </button>}
            {canEdit && <button type="button" className="trophy-button" aria-expanded={editing}
              onClick={() => { setDecisionPanel(undefined); setEditingIdentity(false); setEditing(!editing); }}>
              {editing ? "Cerrar editor" : "Editar plantilla"}
            </button>}
            {a.state === "waiting" && <button type="button" className="trophy-button" disabled={busy || !open}
              onClick={() => { setEditing(false); setReason(""); setDecisionPanel("promote"); }}>Promover y reservar plaza</button>}
          </div>}
          {decisionPanel && !locked && <form className="event-form review-decision" onSubmit={(event) => {
            event.preventDefault();
            if (reason.trim().length >= 3) void act(decisionPanel);
          }}>
            <label htmlFor="review-reason">{decisionPanel === "reject" ? "Motivo del rechazo" : "Motivo de la promoción"} (privado)</label>
            <textarea id="review-reason" autoFocus value={reason} minLength={3} maxLength={1000} required
              onChange={(event) => setReason(event.target.value)} />
            {decisionPanel === "reject" && <p className="admin-note">El rechazo libera las reservas de esta solicitud.</p>}
            <div className="review-actions">
              <button type="button" className="trophy-button" onClick={() => setDecisionPanel(undefined)}>Cancelar</button>
              <button type="submit" className="action-link" disabled={busy || reason.trim().length < 3}>
                {decisionPanel === "reject" ? "Confirmar rechazo" : "Confirmar promoción"}
              </button>
            </div>
          </form>}
          <SaveStatus busy={busy} message={message} />
          {editing && canEdit && <TeamRosterEditor key={a.id} eventId={eventId} team={a} roster={roster} approved={a.state === "approved"} onSaved={(reviewPending) => {
            setEditing(false);
            setMessage(reviewPending ? "Plantilla guardada con verificaciones pendientes." : "Plantilla guardada. Verificaciones al día.");
            router.refresh();
          }} />}
          {canEdit && !identityLocked && !editing && !decisionPanel && <>
            <button type="button" className="trophy-button" aria-expanded={editingIdentity}
              onClick={() => setEditingIdentity(!editingIdentity)}>{editingIdentity ? "Cerrar datos del equipo" : "Editar nombre o escudo"}</button>
            {editingIdentity && <TeamIdentityEditor key={a.id} eventId={eventId} application={a} onSaved={() => {
              setEditingIdentity(false);
              setMessage("Datos del equipo actualizados.");
              router.refresh();
            }} />}
          </>}
          <h3>Jugadores</h3>
          <RosterLineup
            members={a.payload.members.map((m, i) => ({
              ...m,
              role: i < roster.starters ? "Titular" : "Suplente",
              captain: String(i) === a.payload.captain,
            }))}
          />
          {a.history.some(h => h.action === "test_fixture") ? (
            <p className="admin-note">Plantilla ficticia de ensayo. La admisión de prueba no acredita cuentas, requisitos ni autorizaciones reales.</p>
          ) : <>
          <h3>Requisitos</h3>
          {a.state === "pending" && (
            <p className="admin-note">
              Para aprobar, confirma al capitán y guarda la revisión de los requisitos de toda la plantilla.
            </p>
          )}
          <p>
            Capitán:{" "}
            {a.captain_confirmed
              ? "Confirmado"
              : "Por confirmar desde su perfil declarado"}
          </p>
          <p>
            Requisitos:{" "}
            {a.requirements_checked
              ? "Revisados"
              : "Revisar a todos: seguimiento, La Chapizza y amistad con SOYWHYSKY"}
          </p>
          </>}
          {!locked && !a.captain_confirmed && (a.state === "pending" || a.roster_review_pending) && (
            <button type="button" className="trophy-button" disabled={busy} onClick={() => void act("confirm")}>
              Confirmar capitán desde su cuenta declarada
            </button>
          )}
          {!a.history.some((item) => item.action === "test_fixture") && <RequirementChecks
            key={a.id}
            application={a}
            eventId={eventId}
            readOnly={locked}
            roster={roster}
            onSaved={(result) => { setSavedChecks(result); router.refresh(); }}
          />}
          <details className="guided-options">
            <summary>Historial privado</summary>
            {a.payload.number && <p className="admin-note">Número de equipo guardado en la solicitud anterior: {a.payload.number}</p>}
            <p className="admin-note">Referencia {a.id}</p>
          <p className="admin-note">
            {a.accepted_privacy_version
              ? `Aviso presentado: ${a.accepted_privacy_version}. Aceptación registrada por quien envió; no acredita el consentimiento de toda la plantilla.`
              : "Sin aceptación versionada registrada. No se presume consentimiento por una inscripción anterior."}
          </p>
          <ul>
            {a.history.map((h, i) => (
              <li key={i}>
                {formatTime(h.at)} · {actionLabels[h.action] ?? h.action} ·{" "}
                {h.reason || "Cambio de plantilla"}
                {h.actor && (
                  <details>
                    <summary>Quién realizó la acción</summary>
                    <p>Identificador del usuario verificado: {h.actor}</p>
                  </details>
                )}
                {((h.after_checks?.length ?? 0) > 0 ||
                  (h.before_checks?.length ?? 0) > 0) && (
                  <details>
                    <summary>Comprobaciones anteriores y nuevas</summary>
                    {h.action === "correct" ? (
                      <p>
                        La corrección reinició la confirmación y los requisitos.
                        Consulta las plantillas anterior y nueva.
                      </p>
                    ) : (
                      <ul>
                        {(h.after_checks ?? []).flatMap((m, index) =>
                          (["follow", "group", "friend"] as const)
                            .filter(
                              (key) =>
                                h.before_checks?.[index]?.[key] !== m[key],
                            )
                            .map((key) => (
                              <li key={index + key}>
                                {h.after_payload?.members[index]?.roblox ??
                                  `Integrante ${index + 1}`}{" "}
                                ·{" "}
                                {key === "follow"
                                  ? "Seguimiento"
                                  : key === "group"
                                    ? "La Chapizza"
                                    : "Amistad Roblox"}
                                :{" "}
                                {h.before_checks?.[index]?.[key]
                                  ? "revisado"
                                  : "pendiente"}{" "}
                                → {m[key] ? "revisado" : "pendiente"}
                              </li>
                            )),
                        )}
                      </ul>
                    )}
                  </details>
                )}
                {h.before_payload && (
                  <details>
                    <summary>Consultar datos anteriores y nuevos</summary>
                    <p>Capitán: {Number(h.before_payload.captain) + 1} → {h.after_payload ? Number(h.after_payload.captain) + 1 : "—"}.</p>
                    <p>
                      Antes: {h.before_payload.name} · Escudo{" "}
                      {h.before_payload.crest} ·{" "}
                      {h.before_payload.members
                        .map((m) => `${m.roblox} / ${m.tiktok}${m.number ? " · Nº " + m.number : ""}`)
                        .join(", ")}
                    </p>
                    <p>
                      Después: {h.after_payload?.name} · Escudo{" "}
                      {h.after_payload?.crest} ·{" "}
                      {h.after_payload?.members
                        .map((m) => `${m.roblox} / ${m.tiktok}${m.number ? " · Nº " + m.number : ""}`)
                        .join(", ")}
                    </p>
                  </details>
                )}
              </li>
            ))}
          </ul>
          </details>
        </section>
      )}
    </>
  );
}
