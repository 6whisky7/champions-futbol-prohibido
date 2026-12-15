import {Lamina} from "@/components/lamina";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { notFound } from "next/navigation";
import { accountsEnabled } from "@/lib/astra";
import { SiteHeader } from "@/components/site-header";
import { createClient } from "@/lib/supabase/server";
import { Career, type Fact } from "./career";
import { idPattern } from "@/lib/whisky-community";
import type { PublicTeam } from "@/lib/public-competition";
import type { PlayerLine } from "@/lib/individual";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string>>;
}) {
  if (!accountsEnabled) notFound();
  const { id, partido, evento, equipo, nombre, key, club } = await searchParams;
  const client = await createClient();
  if ((id && !idPattern.test(id)) || (evento && !idPattern.test(evento)))
    notFound();
  if (evento) {
    const { data, error } = await client.rpc("astra_season", { e: evento });
    if (error || !data) notFound();
    const team = (data.teams as PublicTeam[]).find((t) =>
      equipo ? t.id === equipo : t.name === club,
    );
    const member = team?.members.find((m) => m.roblox === nombre);
    const line = (data.stats?.players as PlayerLine[] | undefined)?.find((p) =>
      key ? p.key === key : p.crest === team?.crest && p.name === nombre,
    );
    if (!line && !member) notFound();
    if (line && data.contexts?.[line.key])
      redirect("/jugadores?id=" + data.contexts[line.key]);
    const context = line
      ? createHash("md5")
          .update(evento + ":" + line.key)
          .digest("hex")
          .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")
      : undefined;
    const player = line ?? {
      crest: team!.crest,
      team: team!.name,
      name: member!.roblox,
    };
    const rows: Fact[] = ((data.rows ?? []) as Fact[])
      .filter((r) => line && r.key === line.key)
      .map((r) => ({
        ...r,
        context: r.key!,
        edition: data.stats.name,
        source: "season",
      }));
    return (
      <>
        <SiteHeader />
        <Career
          rows={rows}
          selected={context}
          event={evento}
          award={line?.c}
          fallback={player}
        />
      </>
    );
  }
  const { data, error } = await client.rpc("astra_board", {
    k: id ?? null,
    game_id: partido ?? null,
  });
  const score = partido ? data?.archiveGames?.[partido] : undefined;
  if (error || !data || (id && !data.rows.length) || (partido && !score && !data.rows.length))
    notFound();
  const posterQuery = new URLSearchParams({ partido: partido || "E7" });
  if (data.archiveRevision) posterQuery.set("revision", String(data.archiveRevision));
  return (
    <>
      <SiteHeader />
      {!id && <Lamina query={posterQuery.toString()} types={partido === "E7" ? ["resultado", "campeon", "mvp"] : partido ? ["resultado", "mvp"] : ["estadistica"]} />}
      <Career
        rows={data.rows}
        selected={id}
        game={partido}
        score={score}
        profile={data.profile}
      />
    </>
  );
}
