import { ParticipationAction } from "@/components/participation-action";
import { TrophyShowcase } from "@/components/trophy-showcase";
import { ArrowUpRight } from "lucide-react";
import { LegacyCrestLink } from "@/components/legacy-crest-link";
import Image from "next/image";
import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { HomeSpotlight } from "@/components/home-spotlight";
import { crests, featuredCrestIds } from "@/lib/crests";

export default function Home() {
  return <>
    <SiteHeader />
    <main id="contenido" tabIndex={-1}>
      <HomeSpotlight trophy={<TrophyShowcase />} />

      <section className="page-width crest-sampler" id="escudos" tabIndex={-1} aria-labelledby="gallery-title">
        <div><h2 id="gallery-title">Escudos para tu equipo</h2><LegacyCrestLink /></div>
        <ul aria-label="Muestra de escudos">
          {featuredCrestIds.slice(0, 4).map((id) => {
            const crest = crests.find((item) => item.id === id);
            return crest && <li key={id}><Image src={"/escudos-mini/" + id + ".png"} alt={crest.club}
              width={92} height={92} loading="lazy" unoptimized /></li>;
          })}
        </ul>
      </section>

      <section className="page-width home-rules" id="torneo" aria-labelledby="tournament-title">
        <div id="formato" tabIndex={-1}>
          <h2 id="tournament-title">De la liguilla a la final</h2>
          <p>Tres titulares por equipo, cinco minutos por partido y una copa en juego.</p>
        </div>
        <Link prefetch={false} className="trophy-button" href="/como-se-juega">Cómo se juega</Link>
      </section>

      <section className="community-section" id="comunidad" tabIndex={-1} aria-labelledby="community-title">
        <div className="page-width community-inner">
          <div>
            <h2 id="community-title">La comunidad CFP</h2>
            <p>Sigue a <strong translate="no">@whiskyzc</strong> para ver partidos y convocatorias.</p>
            <a className="plain-link" href="https://www.tiktok.com/@whiskyzc" target="_blank" rel="noopener noreferrer">
              TikTok <ArrowUpRight aria-hidden="true" /><span className="sr-only"> (se abre en otra pestaña)</span>
            </a>
          </div>
          <ParticipationAction />
        </div>
      </section>
    </main>
    <SiteFooter />
  </>;
}
