import { CommunityBoard } from "@/components/community-board";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";

export const metadata = { title: "Comunidad WhiskyZC | Champions Fútbol Prohibido" };

export default function CommunityPage() {
  return <>
    <SiteHeader />
    <main className="management-page page-width community-page" id="contenido" tabIndex={-1}>
      <header>
        <h1>Comunidad WhiskyZC</h1>
        <p>Comparte ideas para los torneos, la web y los próximos directos.</p>
      </header>
      <CommunityBoard />
    </main>
    <SiteFooter />
  </>;
}
