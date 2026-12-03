"use client";

import { useSyncExternalStore } from "react";
import { costaRicaTime, localMatchTime } from "@/lib/local-times";

const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const snapshot = () => Math.floor(Date.now() / 60000);
const server = () => -1;

function subscribe(listener: () => void) {
  listeners.add(listener);
  timer ??= setInterval(() => listeners.forEach((notify) => notify()), 15000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

export function VisitorTime({ date }: { date: string }) {
  const minute = useSyncExternalStore(subscribe, snapshot, server);
  const instant = new Date(date);
  if (!Number.isFinite(instant.getTime())) return <span>Sin horario confirmado</span>;
  const fallback = costaRicaTime.format(instant).replaceAll(/\s/g, " ") + " · Costa Rica";
  const local = minute < 0 ? { short: fallback, exact: fallback } : localMatchTime(instant, new Date(minute * 60000));
  return <time dateTime={date} title={local.exact}>
    <span aria-hidden="true">{local.short}</span><span className="sr-only">{local.exact}</span>
  </time>;
}
