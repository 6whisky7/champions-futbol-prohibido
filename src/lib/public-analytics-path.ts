const eventId = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const eventPage = new RegExp(
  "^/eventos/" + eventId + "(?:/(?:calendario|resultados|clasificacion|eliminatorias|equipos)|/(?:equipos|partidos)/" + eventId + ")?$",
  "i",
);
const publicPages = new Set(["/", "/eventos", "/evento-actual", "/escudos", "/como-se-juega", "/comunidad", "/campeones", "/privacidad"]);

export function isPublicAnalyticsPath(path: string) {
  return publicPages.has(path) || eventPage.test(path);
}

export function analyticsRoutePath(path: string) {
  const parts = path.split("/");
  if (parts[1] !== "eventos" || !parts[2]) return path;
  parts[2] = "[id]";
  if (parts[4]) parts[4] = parts[3] === "equipos" ? "[team]" : "[match]";
  return parts.join("/");
}

export function analyticsPageUrl(raw: string, origin: string, referrer: string) {
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin || url.username || url.password || !isPublicAnalyticsPath(url.pathname)) return null;
    if (referrer) {
      const source = new URL(referrer);
      if (!["http:", "https:"].includes(source.protocol) || source.search || source.hash || source.username || source.password ||
          (source.origin === origin ? !isPublicAnalyticsPath(source.pathname) : source.pathname !== "/")) return null;
    }
    return url.origin + analyticsRoutePath(url.pathname);
  } catch {
    return null;
  }
}
