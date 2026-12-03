"use client";

import { useEffect } from "react";
import Link from "next/link";

const legacyKeys = ["buscar", "liga", "mostrar", "escudo", "evento"];

export function LegacyCrestLink() {
  useEffect(() => {
    const current = new URL(window.location.href);
    const filter = new URLSearchParams(current.search);
    for (const key of [...filter.keys()]) {
      if (!legacyKeys.includes(key)) filter.delete(key);
    }
    if (filter.size && (["#escudos", "#filtros"].includes(current.hash) ||
      (!current.hash && legacyKeys.slice(0, 4).some((key) => filter.has(key))))) {
      window.location.replace("/escudos?" + filter.toString());
    }
  }, []);
  return <Link className="action-link" href="/escudos">Explorar los 48 escudos</Link>;
}
