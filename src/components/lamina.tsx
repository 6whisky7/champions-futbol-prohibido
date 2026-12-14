"use client";
import { useEffect, useState, useRef } from "react";
import { Download, Share2 } from "lucide-react";
import { localPilot } from "@/lib/astra";
import s from "./lamina.module.css";
export const enabled =
  localPilot && process.env.NEXT_PUBLIC_CFP_POSTERS === "local78";
const titles: Record<string, string> = {
  campeon: "Campeón",
  mvp: "MVP oficial",
  ideal: "Equipo ideal",
  comunidad: "MVP comunitario",
  resultado: "Resultado",
  estadistica: "Estadística",
};
export function Lamina({
  query,
  types,
  open = false,
}: {
  query: string;
  types: string[];
  open?: boolean;
}) {
  const [visible, setVisible] = useState(open);
  if (!enabled) return null;
  return (
    <div className={s.root}>
      <button
        type="button"
        aria-expanded={visible}
        onClick={() => setVisible(!visible)}
      >
        <Share2 size={19} />
        {visible ? "Cerrar carteles" : "Compartir y descargar"}
      </button>
      {visible && (
        <Panel key={query + types.join()} query={query} types={types} />
      )}
    </div>
  );
}
function Panel({ query, types }: { query: string; types: string[] }) {
  const [type, setType] = useState(types[0]),
    [format, setFormat] = useState("v");
  const [retry, setRetry] = useState(0);
  const src = "/api/lamina?" + query + "&tipo=" + type + "&formato=" + format;
  return (
    <div className={s.panel}>
      <div className={s.options}>
        <label>
          Cartel
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {types.map((t) => (
              <option value={t} key={t}>
                {titles[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Formato
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="v">Vertical · 1080 × 1920</option>
            <option value="h">Horizontal · 1920 × 1080</option>
          </select>
        </label>
      </div>
      <Preview
        key={src + retry}
        src={src}
        file={"cfp-" + type + "-" + format + ".png"}
        retry={() => setRetry((r) => r + 1)}
      />
    </div>
  );
}
function Preview({
  src,
  file,
  retry,
}: {
  src: string;
  file: string;
  retry: () => void;
}) {
  const [image, setImage] = useState(""),
    [message, setMessage] = useState("Preparando cartel…"),
    [share, setShare] = useState(false);
  const blob = useRef<File | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let url = "";
    fetch(src, { signal: controller.signal, cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw Error(String(r.status));
        const f = new File([await r.blob()], file, { type: "image/png" });
        if (controller.signal.aborted) return;
        blob.current = f;
        url = URL.createObjectURL(f);
        setImage(url);
        setMessage("");
        setShare(Boolean(navigator.canShare?.({ files: [f] })));
      })
      .catch((e) => {
        if (!controller.signal.aborted)
          setMessage(
            e.message === "404"
              ? "Faltan datos públicos confirmados o la decisión sigue pendiente."
              : "No se pudo preparar el cartel. Volvé a intentarlo.",
          );
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, file]);
  return (
    <>
      <span role="status">{message}</span>
      {image ? (
        <div className={s.preview}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="Vista previa del cartel deportivo" src={image} />
          <div>
            <a download={file} href={image}>
              <Download size={18} />
              Descargar PNG
            </a>
            {share && (
              <button
                onClick={async () => {
                  try {
                    await navigator.share({ files: [blob.current!] });
                  } catch {
                    setMessage("Podés descargar el PNG.");
                  }
                }}
              >
                Compartir archivo
              </button>
            )}
            {location.origin ===
              "https://champions-futbol-prohibido.vercel.app" &&
            /^\/eventos\/[0-9a-f-]{36}(?:\/partidos\/[0-9a-f-]{36}|\/estadisticas)?$/.test(
              location.pathname,
            ) ? (
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      location.origin + location.pathname,
                    );
                    setMessage("Enlace copiado");
                  } catch {
                    setMessage("No se pudo copiar el enlace.");
                  }
                }}
              >
                Copiar enlace público
              </button>
            ) : (
              <small>Prueba local · sin enlace público</small>
            )}
          </div>
        </div>
      ) : (
        message !== "Preparando cartel…" && (
          <button onClick={retry}>Reintentar</button>
        )
      )}
    </>
  );
}
