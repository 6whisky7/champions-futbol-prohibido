import type { LeagueMatch } from "./league/types";
export type ManagementOperation = "unlist" | "privatize" | "list" | "archive" | "trash" | "restore" | "duplicate";
export type EventManagement = {
  locked: boolean;
  teams: number;
  applications: number;
  results: number;
  history: { action: ManagementOperation; reason: string; at: string }[];
};
export type RoundReview = {
  round: number;
  matches: LeagueMatch[];
  pending: number;
  signature: string;
  closed_at: string | null;
  history_count: number;
  history: { at: string; reason: string; actor: string }[];
  historical: boolean;
};
export const managementActions: Record<ManagementOperation, { label: string; description: string }> = {
  unlist: { label: "Ocultar del listado", description: "Sale de los listados y la portada. Los enlaces directos siguen disponibles." },
  privatize: { label: "Hacer privado", description: "Solo el propietario puede consultar la edición. Se cierran sus vistas públicas, exportaciones y fuentes OBS." },
  list: { label: "Mostrar públicamente", description: "La visibilidad pública vuelve a depender del estado de publicación del evento." },
  archive: { label: "Archivar", description: "Pasa al archivo administrativo. Conserva sus datos y su visibilidad pública. Sale de la portada." },
  trash: { label: "Enviar a papelera", description: "Retira la edición de la web y de la administración principal. Puedes restaurarla con sus datos." },
  restore: { label: "Restaurar ubicación", description: "Recupera la ubicación anterior. Conserva la visibilidad y el estado de publicación de la edición." },
  duplicate: { label: "Duplicar como borrador", description: "Copia la configuración y los requisitos compatibles. La nueva edición inicia sin participantes, calendario ni resultados." },
};
