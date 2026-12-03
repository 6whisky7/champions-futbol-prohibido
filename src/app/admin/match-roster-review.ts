"use server";

import { requireOwner } from "@/lib/owner";
import type { Application } from "@/lib/applications";
import type { MatchDetailFeed } from "@/lib/match-lineups";

export type MatchRosterVerification = Pick<Application, "id" | "payload" | "state" | "anonymized_at" |
  "review_version" | "captain_confirmed" | "requirements_checked" | "member_checks" | "roster_review_pending">;

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

export async function readMatchRosterVerification(event: string, match: string, team: string) {
  const client = await requireOwner();
  if (![event, match, team].every((value) => uuid.test(value))) return null;
  const detail = await client.rpc("cfp_match_detail", { e: event, mid: match, admin: true });
  const eligible = (detail.data as MatchDetailFeed | null)?.lineups?.editors?.find((item) => item.id === team);
  if (detail.error || !eligible) return null;
  const { data, error } = await client.rpc("cfp_admin_applications", { e: event });
  if (error) throw new Error("No se pudo consultar la revisión.");
  const record = (data as Application[] | null)?.find((item) => item.id === team && item.state === "approved" && !item.anonymized_at);
  if (!record) return null;
  // The application's private history and contact metadata stay on the server.
  return {
    id: record.id, state: record.state, payload: record.payload, review_version: record.review_version,
    captain_confirmed: record.captain_confirmed, requirements_checked: record.requirements_checked,
    member_checks: record.member_checks, roster_review_pending: record.roster_review_pending,
  } satisfies MatchRosterVerification;
}
