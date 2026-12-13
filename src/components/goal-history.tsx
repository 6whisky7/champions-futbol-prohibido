import type { PublicGoal } from "@/lib/participation";
import s from "./stats.module.css";
export function minute(ms: number) {
  const sec = Math.floor(ms / 1000);
  return Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0") + "′";
}
export function GoalHistory({ goals }: { goals?: PublicGoal[] }) {
  if (!goals?.length) return null;
  return (
    <section className={s.panel} aria-label="Goles del partido">
      <h3>Goles</h3>
      {goals.map((g, i) => {
        const label = (
          <div>
            <strong>
              {minute(g.ms)} ·{" "}
              <span translate="no">{g.author || "Gol por identificar"}</span>
            </strong>
            {g.assist ? (
              <small>
                Asistencia de <span translate="no">{g.assist}</span>
              </small>
            ) : g.none ? (
              <small>Sin asistencia</small>
            ) : null}
          </div>
        );
        return (
          <div className={s.goal} key={i}>
            <div>{g.side === "home" && label}</div>
            <b>
              {g.hg}–{g.ag}
            </b>
            <div>{g.side === "away" && label}</div>
          </div>
        );
      })}
    </section>
  );
}
