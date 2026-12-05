"use client";

import { useState } from "react";
import { CircleHelp } from "lucide-react";
import Image from "next/image";
import { Button } from "./ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "./ui/dialog";
import styles from "./registration-wizard.module.css";
import type { UsernameKind } from "@/lib/application-validation";

const guides = {
  roblox: { label: "Roblox", handle: "@SOYWHYSKY", height: 267 },
  tiktok: { label: "TikTok", handle: "@whiskyzc", height: 297 },
};

export function RegistrationUsernameHelp({ platform }: { platform: UsernameKind }) {
  const guide = guides[platform];
  const [open, setOpen] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  return <Dialog open={open} onOpenChange={value => { setZoomed(false); setOpen(value); }}>
    <DialogTrigger render={<button type="button" className={styles.handleHelpTrigger} />}>
      <CircleHelp size={16} aria-hidden="true" /> ¿Dónde encuentro mi usuario de {guide.label}?
    </DialogTrigger>
    <DialogContent className={styles.handleHelpDialog} showCloseButton={false}>
      <DialogHeader>
        <DialogTitle>Identifica tu usuario de {guide.label}</DialogTitle>
        <DialogDescription>Abre tu perfil y busca el identificador con @ debajo del nombre visible. Puedes escribirlo con o sin @ en CFP.</DialogDescription>
      </DialogHeader>
      {open && <figure className={styles.handleZoom} data-zoom={zoomed}
        tabIndex={zoomed ? 0 : undefined} aria-label={zoomed ? "Imagen ampliada. Desplázate para ver el recorte completo." : undefined}>
        <Image src={"/ayuda-inscripcion/" + platform + ".jpg"} width={548} height={guide.height} unoptimized
          alt={`En la captura de ${guide.label}, el identificador ${guide.handle} está debajo del nombre visible y marcado con un recuadro rojo.`} />
      </figure>}
      <div className={styles.handleHelpControls}>
        <Button type="button" variant="outline" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>Ampliar imagen</Button>
        <DialogClose render={<Button type="button" className="action-link" />}>Cerrar</DialogClose>
      </div>
    </DialogContent>
  </Dialog>;
}
