import http from "node:http";
import fs from "node:fs";
import { randomBytes, createHmac } from "node:crypto";
import { Buffer } from "node:buffer";
import assert from "node:assert/strict";
import { base, open, load, next, apply, calculate, root } from "./storage.mjs";
import { project, validate } from "./engine.mjs";

const b = base();
const files = new Map();
for (const g of b.games)
  for (const x of g.actions) {
    validate(x, g);
    for (const fn of x.evidence) {
      assert(/^[\w.-]+\.jpg$/.test(fn));
      files.set("/e/" + fn, [root + "evidence/" + fn, "image/jpeg"]);
    }
  }
for (const { crest } of Object.values(b.teams)) {
  assert(/^\d\d$/.test(crest));
  files.set("/c/" + crest, [
    new URL("../../public/escudos-mini/" + crest + ".png", import.meta.url),
    "image/png",
  ]);
}
for (const n of ["barlow-condensed-700"]) {
  const family = n.slice(0, -4);
  files.set("/font/" + n, [
    root +
      "app/node_modules/@fontsource/" +
      family +
      "/files/" +
      family +
      "-latin-" +
      n.slice(-3) +
      "-normal.woff2",
    "font/woff2",
  ]);
}
for (const n of ["ui.mjs", "style.css"])
  files.set("/" + n, [
    new URL(n, import.meta.url),
    n.endsWith(".mjs") ? "text/javascript" : "text/css",
  ]);
const cookie = "cfparchive=" + randomBytes(32).toString("hex");
const secret = randomBytes(32);
const sign = (space, r) =>
  createHmac("sha256", secret)
    .update(JSON.stringify([space, r]))
    .digest("hex");
function diff(before, after) {
  const result = [];
  for (let i = 0; i < before.games.length; i++) {
    const a = before.games[i],
      z = after.games[i];
    if (JSON.stringify(a) === JSON.stringify(z)) continue;
    const summary = (m) =>
      [
        m.excluded ? "Administrativo" : m.kind || "Deportivo de referencia",
        m.scored + " G",
        m.assists + " A",
        m.saves + " P",
        m.pj + " PJ",
        m.mvp || "MVP pendiente",
      ].join(" · ");
    const stats = (m) =>
      m.people.map((x) => [x.name, x.g, x.a, x.s, x.m].join(" / "));
    const first = stats(a),
      last = stats(z);
    result.push({
      id: a.id,
      from: summary(a),
      to: summary(z),
      minus: first.filter((x) => !last.includes(x)),
      plus: last.filter((x) => !first.includes(x)),
      issues: z.issues,
    });
  }
  return result;
}
http
  .createServer(async (req, res) => {
    const send = (status, value, type = "application/json") => {
      res.writeHead(status, {
        "Content-Type":
          type.startsWith("image/") || type.startsWith("font/")
            ? type
            : type + "; charset=utf-8",
      });
      res.end(type === "application/json" ? JSON.stringify(value) : value);
    };
    res.setHeader("Cache-Control", "private, no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const host = req.headers.host;
    if (
      !["localhost:4065", "127.0.0.1:4065"].includes(host) ||
      !["none", "same-origin", undefined].includes(
        req.headers["sec-fetch-site"],
      )
    )
      return send(403, { error: "Acceso local únicamente" });
    const u = new URL(req.url, "http://" + host);
    if (req.method === "GET" && u.pathname === "/") {
      res.setHeader(
        "Set-Cookie",
        cookie + "; HttpOnly; SameSite=Strict; Path=/",
      );
      return send(
        200,
        fs.readFileSync(new URL("index.html", import.meta.url)),
        "text/html",
      );
    }
    if (!req.headers.cookie?.split("; ").includes(cookie))
      return send(403, { error: "Volvé a abrir la página local." });
    const post = req.method === "POST";
    if (
      post &&
      (req.headers.origin !== "http://" + host ||
        req.headers["content-type"] !== "application/json")
    )
      return send(403, { error: "Origen incorrecto" });
    let c;
    try {
      if (req.method === "GET" && files.has(u.pathname)) {
        const [path, mime] = files.get(u.pathname);
        return send(200, fs.readFileSync(path), mime);
      }
      if (
        !(
          post
            ? ["/preview", "/save"]
            : req.method === "GET"
              ? ["/view", "/export"]
              : []
        ).includes(u.pathname)
      )
        return send(404, {});
      const space = u.searchParams.get("space"),
        mode = u.searchParams.get("mode"),
        scope = u.searchParams.get("scope");
      assert(["ensayo", "revision"].includes(space));
      assert(
        ["propuestas", "aceptadas"].includes(mode) &&
          ["total", "liga", ...b.games.map((x) => x.phase)].includes(scope),
      );
      let r;
      if (post) {
        let size = 0;
        const chunks = [];
        for await (const chunk of req) {
          size += chunk.length;
          assert(size <= 2000000);
          chunks.push(chunk);
        }
        r = JSON.parse(Buffer.concat(chunks).toString());
        assert(/^[a-f0-9-]{36}$/.test(r.req));
      }
      c = await open();
      if (u.pathname === "/save") {
        const { proof, ...request } = r;
        assert.equal(proof, sign(space, request));
        return send(200, { rev: await apply(c, b, space, request) });
      }
      const state = await load(c, space);
      if (post) {
        assert.equal(state.rev, r.rev, "Otra pestaña guardó antes. Recargá.");
        const { view, strict } = await next(c, b, space, state, r);
        return send(200, {
          proof: sign(space, r),
          propuestas: diff(project(b, state.edits), view),
          aceptadas: diff(project(b, state.edits, "aceptadas"), strict),
        });
      }
      const download = u.pathname === "/export";
      const { rows: history } = await c.query(
        "select rev,at,payload->>'op' op,payload->>'id' id" +
          (download ? ",payload->'edits' edits" : "") +
          " from lab.history where space=$1 and rev<=$2 order by rev desc" +
          (download ? "" : " limit 40"),
        [space, state.rev],
      );
      const report = await calculate(
        c,
        b,
        state.edits,
        mode,
        download ? "total" : scope,
      );
      if (download)
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="CFP-' + space + "-" + state.rev + '.json"',
        );
      send(200, {
        edition: b.edition,
        ref: b.ref,
        space,
        mode,
        rev: state.rev,
        clubs: b.teams,
        report,
        history,
        ...(download ? { edits: state.edits } : {}),
      });
    } catch (e) {
      const msg = e.message || "";
      send(400, {
        error:
          e.code === "ECONNREFUSED"
            ? "Iniciá la base del laboratorio."
            : /^[\p{L} .áéíóú·ñ]+$/u.test(msg) &&
                !msg.startsWith("The expression")
              ? msg
              : "Revisá los datos, el segundo de video y la justificación. Aceptá primero el gol si vas a confirmar su asistencia.",
      });
    } finally {
      if (c) await c.end();
    }
  })
  .listen(4065, "127.0.0.1", () =>
    console.log("CFP local en http://localhost:4065/"),
  );
