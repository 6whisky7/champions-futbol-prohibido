"use client";

import { useEffect, useRef } from "react";

const motionKey = "cfp-background-paused";

export function BrandMotionControl() {
  const toggle = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      if (toggle.current) toggle.current.checked = sessionStorage.getItem(motionKey) === "true";
    } catch { /* The control also works without browser storage. */ }
  }, []);

  return <label className="brand-motion-control">
    <input ref={toggle} type="checkbox" onChange={(event) => {
      try { sessionStorage.setItem(motionKey, String(event.currentTarget.checked)); }
      catch { /* The current page keeps the selected setting. */ }
    }} />
    Pausar fondo animado
  </label>;
}
