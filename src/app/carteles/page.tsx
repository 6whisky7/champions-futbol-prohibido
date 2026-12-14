import { notFound } from "next/navigation";
import { postersEnabled, localPilot } from "@/lib/astra";
import { SiteHeader } from "@/components/site-header";
import { Lamina } from "@/components/lamina";
import Link from "next/link";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  if (!postersEnabled)
    notFound();
  const { tipo, n = "3", escudo = "12", acento, demo } = await searchParams;
  if (!localPilot && demo !== undefined) notFound();
  const types =
    demo === "1"
      ? ["campeon", "ideal", "comunidad"]
      : ["campeon", "resultado", "mvp", "estadistica"];
  if (types.includes(tipo))
    types.unshift(...types.splice(types.indexOf(tipo), 1));
  return (
    <>
      <SiteHeader />
      <main
        style={{
          maxWidth: 1060,
          padding: "30px 14px",
          margin: "auto",
          color: "#0b1b40",
        }}
      >
        <strong>CFP × WhiskyZC{localPilot && " · Laboratorio"}</strong>
        <h1 style={{ fontSize: "clamp(32px,5vw,56px)", fontWeight: 900 }}>
          {demo === "1" ? "Final simulada" : "Primera edición"}
        </h1>
        <nav
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 18,
            marginBlock: 16,
            fontWeight: 700,
            textDecoration: "underline",
          }}
        >
          <Link href="/carteles">Archivo E7</Link>
          <Link href="/jugadores?partido=E7">Ficha de la final</Link>
          {localPilot && <Link href="/carteles?demo=1">Probar equipos</Link>}
        </nav>
        {demo === "1" ? (
          <form
            style={{
              display: "flex",
              gap: 15,
              flexWrap: "wrap",
              alignItems: "center",
            }}
          >
            <input type="hidden" name="demo" value="1" />
            <label>
              Jugadores{" "}
              <select name="n" defaultValue={n}>
                {Array.from({ length: 11 }, (_, i) => (
                  <option value={i} key={i}>
                    {i || "Resolución"}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Escudo{" "}
              <select name="escudo" defaultValue={escudo}>
                {Array.from({ length: 48 }, (_, i) => (
                  <option key={i}>{String(i + 1).padStart(2, "0")}</option>
                ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                name="acento"
                value="1"
                defaultChecked={acento === "1"}
              />{" "}
              Marcador de color
            </label>
            <button className="trophy-button">Aplicar</button>
          </form>
        ) : (
          <p>
            nicon lasmanos 1–4 Akiperdemos · Participación acreditada, sin
            alineación inicial confirmada. Sin votación histórica. Equipo ideal
            pendiente.
          </p>
        )}
        <Lamina
          types={types}
          open
          query={
            demo === "1"
              ? new URLSearchParams({
                  demo,
                  n,
                  escudo,
                  acento: acento === "1" ? "1" : "0",
                }).toString()
              : "partido=E7"
          }
        />
      </main>
    </>
  );
}
