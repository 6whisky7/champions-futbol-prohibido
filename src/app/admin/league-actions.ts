"use server";
import { matchLabels, type League, type LeagueMatch } from "@/lib/league/types";
import { costaRicaInstant } from "@/lib/event-setup";
import { unresolved } from "@/lib/public-matches";
import { requireOwner } from "@/lib/owner";
import { revalidatePath } from "next/cache";
export async function leagueAction(
  eventId: string,
  action: string,
  p: Record<string, unknown>,
  revision: number,
) {
  const c = await requireOwner();
  if (["preview", "regenerate", "confirm"].includes(action)) {
    const { data, error } = await c.rpc("cfp_league_read", {
      e: eventId,
      admin: true,
    });
    if (error || !data?.readiness?.ready)
      return (
        data?.readiness?.reasons?.join(" ") ??
        "No se pudo comprobar la preparación del evento."
      );
  }
  const result =
    action === "preview"
      ? await c.rpc("cfp_league_preview", { e: eventId })
      : await c.rpc("cfp_league_action", {
          e: eventId,
          action,
          p,
          expected: revision,
        });
  if (result.error) return result.error.message;
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");
  return "Guardado.";
}


type MatchEdit =
  | { mode: "score"; home: number; away: number; reason: string }
  | { mode: "decision"; kind: string; reason: string }
  | { mode: "schedule"; date: string; room: number; reason: string; requestKey: string };

export async function saveLeagueMatch(
  eventId: string,
  matchId: string,
  revision: number,
  version: number,
  edit: MatchEdit,
): Promise<{ ok: true; league: League; match: LeagueMatch } | { ok: false; message: string }> {
  const client = await requireOwner();
  const fail = (message: string) => ({ ok: false as const, message });
  const stale = "El partido cambió mientras lo editabas. Revisa el marcador guardado antes de volver a intentarlo.";
  if (
    ![eventId, matchId].every((id) => /^[a-f0-9-]{36}$/i.test(id)) ||
    ![revision, version].every((n) => Number.isSafeInteger(n) && n >= 0)
  ) return fail("Vuelve a abrir el partido desde el calendario.");

  const read = async () => {
    const { data, error } = await client.rpc("cfp_league_read", { e: eventId, admin: true });
    return error ? null : (data as League | null);
  };
  const current = await read();
  if (!current || current.state !== "active") return fail("No se pudo abrir este partido de la liguilla.");
  const match = current.matches.find((row) => row.id === matchId);
  if (!match) return fail(stale);
  if (edit.mode === "schedule") {
    const date = costaRicaInstant(edit.date);
    if (!date || !Number.isInteger(edit.room) || edit.room < 1 || edit.room > 24)
      return fail("Elige una fecha y sala válidas.");
    if (edit.reason.trim().length < 3 || edit.reason.length > 900)
      return fail("Escribe el motivo de la reprogramación (de 3 a 900 caracteres).");
    const saved = await client.rpc("cfp_save_round_schedule", {
      e: eventId, target_round: match.round, expected: revision, reason: edit.reason.trim(), request_key: edit.requestKey,
      rows: { single: true, matches: [{ id: matchId, date, room: edit.room }] },
    });
    if (saved.error) return fail(saved.error.code === "P0001" ? saved.error.message :
      "No pudimos confirmar la reprogramación. Reintenta con los mismos datos.");
    revalidatePath("/admin", "layout");
    revalidatePath("/eventos", "layout");
    const league = await read();
    const row = league?.matches.find((item) => item.id === matchId);
    return league && row ? { ok: true, league, match: row } :
      fail("Se guardó la operación. Recarga para ver la última versión del partido.");
  }
  if (match.version !== version || current.revision !== revision) return fail(stale);

  let kind: string, hg: number, ag: number;
  const { scheduled_at } = match;
  let reason: string;
  switch (edit.mode) {
    case "score":
      kind = "sport";
      hg = edit.home;
      ag = edit.away;
      if (![hg, ag].every((n) => Number.isInteger(n) && n >= 0 && n <= 2147483647))
        return fail("Introduce los goles de ambos equipos.");
      if (hg === ag || Math.abs(hg - ag) > 4)
        return fail("Debe haber un ganador. La diferencia máxima es de cuatro goles.");
      reason = unresolved(match.kind) ? "Registro deportivo de un partido pendiente." : edit.reason.trim();
      break;
    case "decision":
      if (!Object.hasOwn(matchLabels, edit.kind) || edit.kind === "sport")
        return fail("Selecciona una decisión para el partido.");
      kind = edit.kind;
      hg = kind === "absence_away" ? 3 : kind === "abandon_away" ? 4 : 0;
      ag = kind === "absence_home" ? 3 : kind === "abandon_home" ? 4 : 0;
      reason = edit.reason.trim();
      break;
    default:
      return fail("Selecciona una acción para el partido.");
  }
  if (reason.length < 3 || reason.length > 1000) return fail("Escribe un motivo de 3 a 1000 caracteres.");

  const result = await client.rpc("cfp_league_action", {
    e: eventId,
    action: "match",
    p: { id: matchId, kind, hg, ag, scheduled_at, reason },
    expected: revision,
  });
  if (result.error) {
    const latest = await read();
    return fail(latest && latest.revision !== revision ? stale : result.error.message);
  }
  revalidatePath("/admin", "layout");
  revalidatePath("/eventos", "layout");

  const league = await read();
  const saved = league?.matches.find((row) => row.id === matchId);
  if (
    !league || !saved || saved.version !== version + 1 || saved.kind !== kind ||
    saved.hg !== hg || saved.ag !== ag ||
    (saved.scheduled_at ? Date.parse(saved.scheduled_at) : null) !== (scheduled_at ? Date.parse(scheduled_at) : null)
  ) return fail("No se pudo confirmar el guardado. Revisa el partido en el calendario antes de volver a guardar.");
  return { ok: true, league, match: saved };
}

export async function reviewDisqualification(eventId: string, teamId: string, revision: number) {
  const client = await requireOwner();
  const { data, error } = await client.rpc("cfp_preview_disqualification", { e: eventId, team: teamId, expected: revision });
  if (error || !data) return { error: error?.code === "P0001" ? error.message : "No se pudo revisar la descalificación." };
  return data as { revision: number; before: League["table"]; after: League["table"];
    changes: { before: LeagueMatch; after: LeagueMatch; original?: LeagueMatch }[] };
}

export async function updateRankingRule(eventId: string, revision: number, apply: boolean) {
  const client = await requireOwner();
  const effective = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Costa_Rica", dateStyle: "short" }).format(new Date());
  const { data, error } = await client.rpc("cfp_update_ranking_rule", { e: eventId, expected: revision, effective, apply });
  if (error || !data) return { error: error?.code === "P0001" ? error.message : "No se pudo revisar el reglamento." };
  if (apply) {
    revalidatePath("/admin", "layout");
    revalidatePath("/eventos", "layout");
  }
  return data as { revision: number; before: League["table"]; after: League["table"]; effective_on: string };
}
