import { CrestGallery } from "@/components/crest-gallery";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { crestCategories, crests, featuredCrestIds } from "@/lib/crests";

export const metadata = { title: "Escudos | Champions Fútbol Prohibido" };

export default function CrestsPage() {
  return <>
    <SiteHeader />
    <main id="contenido" tabIndex={-1} className="page-width management-page crest-collection">
      <h1 id="escudos" tabIndex={-1}>Escudos</h1>
      <p>48 diseños originales. Busca por club, país o número.</p>
      <CrestGallery crests={crests} categories={crestCategories} featuredIds={featuredCrestIds} />
      <p className="gallery-note">Los nombres de clubes indican la inspiración de cada diseño.</p>
    </main>
    <SiteFooter />
  </>;
}
