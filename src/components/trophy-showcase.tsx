"use client";

import { trophyV4 } from "@/lib/astra";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { ModelViewerElement } from "@google/model-viewer";

const v4 = trophyV4;
export function TrophyShowcase() {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<ModelViewerElement | null>(null);
  const [manual, setManual] = useState(false);
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState("idle");

  useEffect(() => {
    const stage = host.current?.parentElement;
    if (!stage) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          if (
            v4 &&
            (navigator as Navigator & { connection?: { saveData: boolean } })
              .connection?.saveData
          )
            setManual(true);
          else {
            // Start the GLB alongside the viewer chunk only on visible stages.
            if (v4 && !document.querySelector('link[data-cfp-glb]')) {
              const hint = document.createElement("link");
              hint.rel = "preload";
              hint.as = "fetch";
              hint.crossOrigin = "anonymous";
              hint.href = "/trofeo/v04/web.glb";
              hint.dataset.cfpGlb = "";
              document.head.append(hint);
            }
            setActive(true);
          }
        }
        if (viewer.current) viewer.current.hidden = !entry.isIntersecting;
      },
      { threshold: 0.05 },
    );
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!active) return;
    let disposed = false;
    let failed = false;
    const onVisibility = () => {
      const r = host.current?.getBoundingClientRect();
      if (viewer.current)
        viewer.current.hidden =
          document.hidden || !r || r.bottom < 0 || r.top > window.innerHeight;
    };
    document.addEventListener("visibilitychange", onVisibility);
    const fail = () => {
      failed = true;
      viewer.current?.remove();
      if (!disposed) setStatus("error");
    };
    const timer = window.setTimeout(fail, 30000);
    import("@google/model-viewer")
      .then(({ ModelViewerElement }) => {
        if (disposed) return;
        Object.assign(window, {
          ModelViewerElement: { dracoDecoderLocation: "/trofeo/draco/" },
        });
        ModelViewerElement.minimumRenderScale =
          v4 && window.innerWidth < 768 ? 0.5 : 0.75;
        const element = document.createElement(
          "model-viewer",
        ) as ModelViewerElement;
        viewer.current = element;
        const attributes = {
          src: v4 ? "/trofeo/v04/web.glb" : "/trofeo/cfp-v03-web.glb",
          alt: "Trofeo Champions Fútbol Prohibido en 3D. Usa las flechas para girarlo.",
          "camera-controls": "",
          "disable-zoom": "",
          "disable-pan": "",
          "touch-action": "pan-y",
          "camera-orbit": v4 ? "0deg 88deg auto" : "28.81deg 82.56deg auto",
          "field-of-view": "26deg",
          "environment-image": "/trofeo/cfp-studio-v2.hdr",
          exposure: v4 ? "1.12" : "1",
          "tone-mapping": "agx",
          "interaction-prompt": "none",
          loading: "eager",
          tabindex: "-1",
        };
        Object.entries(attributes).forEach(([key, value]) =>
          element.setAttribute(key, value),
        );
        element.addEventListener(
          "keydown",
          (event) => {
            if (
              !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(
                event.key,
              )
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            const orbit = element.getCameraOrbit();
            const theta =
              (orbit.theta * 180) / Math.PI +
              (event.key === "ArrowLeft"
                ? -10
                : event.key === "ArrowRight"
                  ? 10
                  : 0);
            const phi = Math.max(
              25,
              Math.min(
                145,
                (orbit.phi * 180) / Math.PI +
                  (event.key === "ArrowUp"
                    ? -10
                    : event.key === "ArrowDown"
                      ? 10
                      : 0),
              ),
            );
            element.cameraOrbit = `${theta}deg ${phi}deg ${orbit.radius}m`;
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
              element.jumpCameraToGoal();
          },
          { capture: true },
        );
        let modelReady = false,
          environmentReady = false;
        const reveal = async () => {
          if (!modelReady || !environmentReady) return;
          await element.updateComplete;
          // Keep the poster until model, HDR and a rendered frame are prepared.
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              if (!disposed && !failed) {
                window.clearTimeout(timer);
                element.tabIndex = 0;
                setStatus("ready");
              }
            }),
          );
        };
        element.addEventListener(
          "load",
          () => {
            modelReady = true;
            void reveal();
          },
          { once: true },
        );
        element.addEventListener(
          "environment-change",
          () => {
            environmentReady = true;
            void reveal();
          },
          { once: true },
        );
        element.addEventListener("error", fail);
        element.addEventListener("webglcontextlost", fail, { capture: true });
        host.current?.append(element);
      })
      .catch(fail);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearTimeout(timer);
      viewer.current?.remove();
      viewer.current = null;
    };
  }, [active]);

  return (
    <figure
      className="trophy-showcase"
      data-v4={v4 || undefined}
      aria-label="Trofeo del campeonato"
    >
      {v4 && (
        <link
          rel="preload"
          href="/trofeo/v04/tribuna.webp"
          as="image"
          fetchPriority="high"
        />
      )}
      <div className="trophy-stage" data-status={status}>
        <div className="trophy-light-beams" aria-hidden="true" />
        <Image
          className="trophy-poster"
          src={v4 ? "/trofeo/v04/copa.webp" : "/trofeo/cfp-v03-poster.webp"}
          alt="Trofeo dorado y negro de Champions Fútbol Prohibido, con balón y asas curvas"
          width={840}
          height={1120}
          sizes="(max-width: 767px) 90vw, 520px"
          preload
        />
        <div ref={host} className="trophy-viewer" hidden={status === "error"} />
      </div>
      <figcaption>
        <div className="trophy-controls">
          {manual && !active ? (
            <button className="trophy-button" onClick={() => setActive(true)}>
              Ver en 3D
            </button>
          ) : (
            <button
              className="trophy-button trophy-reset"
              type="button"
              disabled={status !== "ready"}
              onClick={() => {
                if (viewer.current) {
                  viewer.current.cameraOrbit = "0deg 90deg auto";
                  viewer.current.jumpCameraToGoal();
                }
              }}
            >
              Vista frontal
            </button>
          )}
        </div>
        <p className="trophy-hint" role="status">
          {manual && !active
            ? "Ahorro de datos activo."
            : status === "error"
              ? "El 3D no está disponible. Puedes seguir viendo el trofeo en imagen."
              : status === "ready"
                ? "Arrastra a los lados o usa las flechas. Desliza hacia arriba para seguir leyendo."
                : "Preparando el trofeo…"}
        </p>
      </figcaption>
    </figure>
  );
}
