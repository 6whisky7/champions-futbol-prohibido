"use client";
import { useEffect, useState } from "react";
import type { Club } from "@/lib/individual";
import { Comparison } from "./comparison";
import s from "./sports.module.css";
type Preview = {
  home: Club;
  away: Club;
  version: number;
  corrected: boolean;
  kickoff: string | null;
  unavailable?: boolean;
};
export function MatchPreview({
  event,
  match,
  started,
}: {
  event: string;
  match: string;
  started: boolean;
}) {
  const [data, write] = useState<Preview | null>();
  const [retry, again] = useState(0);
  const [failure, setFail] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({
      evento: event,
      partido: match,
      recurso: "previa",
    });
    fetch("/api/comunidad?" + params, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) throw Error();
        const next = await r.json();
        if (!controller.signal.aborted) {
          write(next);
          setFail(false);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setFail(true);
      });
    return () => controller.abort();
  }, [event, match, retry, started]);
  if (data === null && !failure) return null;
  return (
    <section className={s.preview} aria-label="Previa estadística">
      {failure ? (
        <p>
          Previa no disponible.{" "}
          <button onClick={() => again(retry + 1)}>Reintentar</button>
        </p>
      ) : !data ? (
        <p role="status">Consultando la previa…</p>
      ) : data.unavailable ? (
        <p>No hay datos suficientes para reconstruir la previa.</p>
      ) : (
        <>
          <Comparison a={data.home} b={data.away} preview />
          <p>
            {data.kickoff
              ? "Al inicio del partido"
              : "Resultados anteriores de esta edición"}{" "}
            · Versión {data.version}
            {data.corrected
              ? " · Hubo correcciones posteriores en la edición. Se conserva la previa original."
              : ""}
          </p>
        </>
      )}
    </section>
  );
}
