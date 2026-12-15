import assert from "node:assert/strict";
import { analyticsPageUrl } from "../src/lib/public-analytics-path.ts";

const origin = "https://example.invalid";
const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
for (const path of ["/admin", "/admin/analitica", "/obs", "/live", "/api/participacion", "/contactos/confirmar"]) {
  assert.equal(analyticsPageUrl(path, origin, ""), null);
}
for (const ref of [origin + "/admin", origin + "/?dato=privado", "https://example.org/cuenta"]) {
  assert.equal(analyticsPageUrl("/", origin, ref), null);
}
assert.equal(analyticsPageUrl("/eventos/" + id + "/partidos/" + id + "?param=1#detalle", origin, ""),
  origin + "/eventos/[id]/partidos/[match]");
console.log("PASS rutas públicas anónimas y exclusión de vistas y referencias privadas");
