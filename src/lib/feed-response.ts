// Event visibility is checked on every poll. Validators skip unchanged payloads
// without leaving cached event data in a shared CDN after an owner hides it.
export function feedHeaders(stamp?: string | null) {
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (stamp) headers.set("ETag", '"' + stamp + '"');
  return headers;
}

export function seenFeed(request: Request) {
  return request.headers.get("if-none-match")?.match(/^"([0-9a-f]{32}(?:\.[0-9a-f]{32})?)"$/)?.[1] ?? null;
}
