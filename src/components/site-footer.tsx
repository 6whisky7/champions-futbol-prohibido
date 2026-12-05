import { Brand } from "./brand";
import Link from "next/link";
import { BrandMotionControl } from "./brand-motion-control";

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="site-footer-inner page-width">
        <Brand trophy />
        <p>
          Fútbol Prohibido en Roblox · <span translate="no">@whiskyzc</span>
          <BrandMotionControl />
        </p>
        <nav aria-label="Enlaces de pie de página">
          <a href="/evento-actual">Evento actual</a>
          <Link prefetch={false} href="/campeones">Campeones y récords</Link>
          <Link prefetch={false} href="/privacidad">Privacidad y contacto</Link>
          <a className="footer-top" href="#inicio-pagina">Volver arriba</a>
        </nav>
      </div>
    </footer>
  );
}
