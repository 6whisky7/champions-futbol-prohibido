export const ideasCategories = { games: "Videojuegos", tournaments: "Torneos", web: "Mejoras de la web", other: "Otros" };
export const ideaStates = { voting: "En votación", approved: "Aprobada", done: "Realizada", dismissed: "Descartada", hidden: "Oculta" };
export const ideaSorts = { recent: "Más recientes", oldest: "Más antiguas", support: "Más apoyadas", votes: "Más votadas", done: "Realizadas" };
export const reportReasons = { spam: "Spam o enlace engañoso", harassment: "Insultos o acoso", privacy: "Datos privados", other: "Otro motivo" };
export const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export type Idea = {
  id: string; category: keyof typeof ideasCategories; title: string; body: string;
  state: keyof typeof ideaStates; created_at: string; positive: number; negative: number;
};
export type CommunityFlags = { suggestions: boolean; votes: boolean; predictions: boolean };
export type CommunityList = Pick<CommunityFlags, "suggestions" | "votes"> & { ideas: Idea[]; more: boolean };
export type Prediction = { open: boolean; home: number; away: number };
export type CommunityNotice = { id: string; title: string; event: string; at: string; href: string };
export const communityAction = {
  suggest: ["category", "title", "body"],
  vote: ["id", "direction"],
  report: ["id", "reason"],
  ballot: ["event","round","version"],
  matchday: ["event","round","version","choice"],
  predict: ["event", "match", "side"],
} as const;
export type CommunityAction = keyof typeof communityAction;
