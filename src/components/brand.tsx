import Link from "next/link";
import Image from "next/image";

export function Brand({ href = "/", trophy = false }: { href?: string; trophy?: boolean }) {
  return (
    <Link
      className="brand"
      href={href}
      translate="no"
    >
      {trophy ? <Image src="/trofeo/cfp-v03-marca.webp" className="brand-trophy" alt="" width={25} height={46} unoptimized />
        : <span className="brand-mark" aria-hidden="true">
        CFP
      </span>}
      <span className="brand-name">
        Champions{" "}<span>Fútbol Prohibido</span>
      </span>
    </Link>
  );
}
