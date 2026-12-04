import Link from "next/link";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import { publicCompetition, publishedEvents } from "@/lib/public-competition";
import { sportingRecords, type PublicMatch } from "@/lib/public-matches";
import { getCrest } from "@/lib/crests";
import { eventDate, type TournamentEvent } from "@/lib/events";
import type { Champion } from "@/lib/knockout";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import "./hall.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Campeones y récords | Champions Fútbol Prohibido" };

type Edition = NonNullable<Awaited<ReturnType<typeof publicCompetition>>>;

function Crest({ id, size }: { id: string; size: number }) {
  const crest = getCrest(id);
  return <Image src={"/escudos-mini/" + crest.id + ".png"} width={size} height={size} alt="" unoptimized />;
}

function EditionRow({ event, champion }: { event: TournamentEvent; champion?: Champion | null }) {
  return <li>
    <Link className="hall-edition" href={`/eventos/${event.id}`}>
      {champion && <Crest id={champion.team.crest} size={64} />}
      <span className="hall-edition-copy">
        <strong>{event.name}</strong>
        {champion ? <>
          <span>{champion.team.name} · {champion.final.kind === "sport" ? "Final deportiva" : "Resolución administrativa"}</span>
          <time dateTime={champion.closed_at}>{eventDate(champion.closed_at)}</time>
        </> : <span>Sin campeón confirmado</span>}
      </span>
      <ArrowRight className="hall-row-arrow" aria-hidden="true" />
    </Link>
  </li>;
}

function RecordBoard({ title, total, matches, editions }: {
  title: string;
  total: number;
  matches: PublicMatch[];
  editions: Map<string, TournamentEvent>;
}) {
  return <section className="hall-record">
    <header><h3>{title}</h3><strong>{total} {total === 1 ? "gol" : "goles"}</strong></header>
    <ul>
      {matches.map((match) => {
        const event = editions.get(match.id)!;
        return <li key={match.id}>
          <Link className="hall-result" href={`/eventos/${event.id}/partidos/${match.id}`}>
            <span className="hall-result-teams">
              <span>{match.homeCrest && <Crest id={match.homeCrest} size={30} />}<strong>{match.homeName}</strong></span>
              <b className="hall-score" aria-label={match.hg + " a " + match.ag}>{match.hg}–{match.ag}</b>
              <span>{match.awayCrest && <Crest id={match.awayCrest} size={30} />}<strong>{match.awayName}</strong></span>
            </span>
            <span className="hall-result-context">{event.name} · {match.phase} <ArrowRight aria-hidden="true" /></span>
          </Link>
        </li>;
      })}
    </ul>
  </section>;
}

export default async function Champions() {
  const editions = await publishedEvents();
  const data: Edition[] = [];
  // Keep every published edition, with at most eight edition reads in flight.
  for (let i = 0; i < editions.length; i += 8) {
    const batch = await Promise.all(editions.slice(i, i + 8).map((edition) => publicCompetition(edition.id)));
    data.push(...batch.filter((edition): edition is Edition => edition !== null));
  }

  const championByEdition = new Map<string, Champion>();
  const editionByMatch = new Map<string, TournamentEvent>();
  const matches = data.flatMap(({ event, knockout, matches }) => {
    if (knockout?.champion) championByEdition.set(event.id, knockout.champion);
    for (const match of matches) editionByMatch.set(match.id, event);
    return matches;
  });
  const [latest] = Array.from(championByEdition).sort((a, b) =>
    Date.parse(b[1].closed_at) - Date.parse(a[1].closed_at));
  const records = sportingRecords(matches);

  return <>
    <SiteHeader />
    <main className="page-width hall-page" id="contenido" tabIndex={-1}>
      <section className="hall-stage" aria-labelledby="hall-title">
        <div className="hall-stage-copy">
          <h1 id="hall-title">Campeones</h1>
          {latest ? <>
            <div className="hall-feature">
              <Crest id={latest[1].team.crest} size={80} />
              <div>
                <p>Último campeón</p>
                <h2>{latest[1].team.name}</h2>
                <p>{latest[1].event_name}</p>
              </div>
            </div>
            <Link className="hall-stage-link" href={`/eventos/${latest[0]}`}>Ver edición campeona <ArrowRight aria-hidden="true" /></Link>
          </> : <>
            <p className="hall-empty-note">Aún no hay campeones confirmados.</p>
            <Link className="hall-stage-link" href="/eventos">Ver eventos <ArrowRight aria-hidden="true" /></Link>
          </>}
        </div>
        <Image className="hall-trophy" src="/trofeo/cfp-v03-poster.webp" width={840} height={1120}
          alt="Trofeo de Champions Fútbol Prohibido" fetchPriority="high" unoptimized />
      </section>

      <section className="hall-block" aria-labelledby="hall-editions">
        <h2 id="hall-editions">Ediciones</h2>
        {data.length ? <ul className="hall-editions">
          {data.map(({ event, knockout }) => <EditionRow key={event.id} event={event} champion={knockout?.champion} />)}
        </ul> : <p className="hall-empty">Todavía no hay ediciones publicadas.</p>}
      </section>

      <section className="hall-block" aria-labelledby="hall-records">
        <div className="hall-block-heading">
          <h2 id="hall-records">Récords deportivos</h2>
          {records.count > 0 && <p>{records.count} {records.count === 1 ? "partido oficial" : "partidos oficiales"} con resultado deportivo</p>}
        </div>
        {records.count ? <div className="hall-records">
          <RecordBoard title="Mayor diferencia de goles" total={Math.abs(records.margin[0].hg! - records.margin[0].ag!)}
            matches={records.margin} editions={editionByMatch} />
          <RecordBoard title="Más goles en un encuentro" total={records.goals[0].hg! + records.goals[0].ag!}
            matches={records.goals} editions={editionByMatch} />
        </div> : <p className="hall-empty">Aún no hay resultados deportivos oficiales para calcular récords.</p>}
      </section>
    </main>
    <SiteFooter />
  </>;
}
