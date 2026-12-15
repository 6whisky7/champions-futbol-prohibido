"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

function forget() {
  try {
    for (const key of Object.keys(sessionStorage)) {
      if (/^cfp-(clock|stats|picks):/.test(key)) sessionStorage.removeItem(key);
    }
  } catch { /* Storage can be disabled. */ }
}

export function PrivateSession() {
  const path = usePathname();
  useEffect(() => {
    const login = path.startsWith("/admin") ? "/admin/acceso" : "/live/acceso";
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("cfp-local-session") : null;
    if (path === login) {
      forget();
      if (new URLSearchParams(location.search).has("salida")) {
        channel?.postMessage("closed");
        location.replace(login);
      }
    }
    const reset = () => {
      forget();
      if (path !== login) location.replace(login);
    };
    if (channel) channel.onmessage = reset;
    const restored = (e: PageTransitionEvent) => { if (e.persisted) location.reload(); };
    window.addEventListener("pageshow", restored);
    return () => {
      channel?.close();
      window.removeEventListener("pageshow", restored);
    };
  }, [path]);
  return null;
}
