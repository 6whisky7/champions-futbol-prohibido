"use client";

import { useSyncExternalStore } from "react";

const display = { dateStyle: "medium", timeStyle: "short" } as const;
const basis = new Intl.DateTimeFormat("es-CR", { ...display, timeZone: "America/Costa_Rica" });
const visitor = new Intl.DateTimeFormat("es-CR", display);
const subscribe = () => () => {};

export function VisitorTime({ date }: { date: string }) {
  const instant = new Date(date);
  const local = useSyncExternalStore(
    subscribe,
    () => visitor.format(instant)
      + " · " + Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " "),
    () => basis.format(instant).replaceAll(/\s/g, " ") + " · Costa Rica",
  );
  return <time dateTime={date}>{local}</time>;
}
