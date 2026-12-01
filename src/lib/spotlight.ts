import type { EventFormat } from "./events";
import type { LiveMatch } from "./live";

type PublicEdition = { id: string; name: string };
type Spotlight =
  | { kind: "idle" }
  | { kind: "event"; event: PublicEdition & { starts_at: string; format: EventFormat } }
  | { kind: "next" | "live" | "final"; event: PublicEdition; match: LiveMatch }
  | { kind: "summary"; event: PublicEdition; round: number; until: string; results: LiveMatch[] };
export type SpotlightFeed = Spotlight & { now: string };

const hour = 3600000;
export function countdownTone(ms: number) {
  if (ms <= 0) return "waiting";
  if (ms < 6 * hour) return "soon";
  if (ms <= 24 * hour) return "today";
  return "later";
}
export function countdownDigits(ms: number) {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(sec / 3600), mins = Math.floor(sec / 60) % 60, seconds = sec % 60;
  return [hours, mins, seconds].map((part) => String(part).padStart(2,"0")).join(":");
}
