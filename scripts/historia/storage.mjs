import pg from "pg";
import assert from "node:assert/strict";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import { hash, project, validate } from "./engine.mjs";
export const root = "E:/CFP-Astra-6/";
const config = {
  host: "127.0.0.1",
  port: 55446,
  database: "postgres",
  user: "lector5",
  application_name: "cfp5",
  connectionTimeoutMillis: 4000,
};
async function check(c) {
  await c.connect();
  const {
    rows: [x],
  } = await c.query(
    "select inet_server_addr()::text h,inet_server_port() p,current_database() db,current_user u",
  );
  assert(
    x.h === "127.0.0.1/32" &&
      x.p === 55446 &&
      x.db === "postgres" &&
      x.u === c.user,
  );
}
if (process.argv[2] === "init") {
  const c = new pg.Client({
    ...config,
    user: "astra6",
    password: fs.readFileSync(root + "private/admin.key", "utf8").trim(),
  });
  await check(c);
  assert.equal(
    (await c.query("show data_directory")).rows[0].data_directory
      .replaceAll("\\", "/")
      .toLowerCase(),
    "e:/cfp-astra-6/pg",
  );
  const k = root + "private/app.key";
  if (!fs.existsSync(k))
    fs.writeFileSync(k, randomBytes(30).toString("hex"), { flag: "wx" });
  const pw = fs.readFileSync(k, "utf8");
  assert.match(pw, /^[a-f0-9]{60}$/);
  const fn = fs
    .readFileSync(
      new URL(
        "../../supabase/migrations/20261213175428_ideal_selection.sql",
        import.meta.url,
      ),
      "utf8",
    )
    .split("create function cfp_private.attach_ideal")[0]
    .replace("create function", "create or replace function");
  await c.query("begin");
  if (
    !(await c.query("select 1 from pg_roles where rolname='lector5'")).rowCount
  )
    await c.query("create role lector5 login password '" + pw + "'");
  await c.query(`create schema if not exists cfp_private;
 revoke all on schema public from public;
 revoke all on database postgres from public;
 grant connect on database postgres to lector5;
 create schema if not exists lab;
 create table if not exists lab.history(space text,rev int,req uuid,at timestamptz default clock_timestamp(),payload jsonb,primary key(space,rev), unique(space,req));
 grant usage on schema lab,cfp_private to lector5;
 grant select,insert on lab.history to lector5;
 ${fn}
 revoke all on function cfp_private.ideal_v1(jsonb,text) from public;
 grant execute on function cfp_private.ideal_v1(jsonb,text) to lector5;
 commit;`);
  await c.end();
  console.log("PASS PostgreSQL privado inicializado y motor A06 cargado");
}
export async function open() {
  const c = new pg.Client({
    ...config,
    password: fs.readFileSync(root + "private/app.key", "utf8"),
  });
  await check(c);
  return c;
}
export const base = () =>
  JSON.parse(fs.readFileSync(root + "private/base.json", "utf8"));
export async function load(c, space, rev) {
  const {
    rows: [r],
  } = await c.query(
    "select rev,payload from lab.history where space=$1 and ($2::int is null or rev=$2) order by rev desc limit 1",
    [space, rev ?? null],
  );
  if (rev) assert(r);
  const backup =
    space === "revision"
      ? JSON.parse(fs.readFileSync(root + "private/revision.json", "utf8"))
          .edits
      : {};
  return { rev: r?.rev ?? 0, edits: r?.payload.edits ?? backup };
}
const keys = ["by", "t", "note", "role", "clock", "status", "value"];
export async function next(c, b, space, s, request) {
  const { op, data } = request;
  let edits = { ...s.edits };
  const read = (v, id) => {
    const m = b.games.find((g) => g.id === v.match);
    assert(m);
    const orig = m.actions.find((x) => x.id === id);
    assert(
      orig || (/^manual-[a-f0-9-]{36}$/.test(id) && v.type !== "clasificación"),
    );
    let row = orig ?? {
      match: m.id,
      id,
      type: v.type,
      team: v.team,
      evidence: [],
      link: v.link ?? null,
      confidence: "manual",
      source: "Revisión local",
      attempt: "revisión",
    };
    if (!orig && row.link)
      assert(
        typeof row.link === "string" && /^[a-zA-Z0-9_-]{1,60}$/.test(row.link),
      );
    row = { ...row, ...Object.fromEntries(keys.map((k) => [k, v[k]])) };
    if (orig && (row.by !== orig.by || v.team !== orig.team)) {
      row.accountHint = "";
      row.doubt = true;
    }
    if (orig && !["clasificación", "incidencia"].includes(orig.type)) {
      assert(m.teams.includes(v.team));
      row.team = v.team;
    }
    if (
      row.type === "clasificación" &&
      ["aceptada", "corregida"].includes(row.status)
    )
      assert(
        row.note.trim() !== orig.note.trim(),
        "Explicá tu decisión de clasificación.",
      );
    if (!orig && ["aceptada", "corregida"].includes(row.status))
      assert(row.t !== null && row.note.trim());
    row.origin = "manual";
    row.overrides = orig
      ? Object.fromEntries(
          [...keys, "team"]
            .filter((k) => row[k] !== orig[k])
            .map((k) => [k, row[k]]),
        )
      : {};
    if (orig && v.fingerprint && v.fingerprint !== orig.fingerprint)
      row.conflict = true;
    if (orig && row.by !== orig.by) delete row.archiveName;
    validate(row, m);
    return row;
  };
  if (op === "restaurar") {
    assert(
      data.edition === b.edition &&
        data.ref === b.ref &&
        data.space === space &&
        typeof data.edits === "object",
    );
    edits = Object.fromEntries(
      Object.entries(data.edits).map(([id, v]) => [id, read(v, id)]),
    );
  } else if (op === "volver") {
    assert(
      Number.isInteger(data.target) && data.target >= 0 && data.target < s.rev,
    );
    edits = (await load(c, space, data.target)).edits;
  } else if (op === "deshacer") {
    assert(s.rev > 0);
    edits = (await load(c, space, s.rev - 1)).edits;
  } else if (op === "reiniciar") {
    assert(space === "ensayo");
    edits = {};
  } else {
    assert(op === "editar" && typeof data.id === "string");
    if (edits[data.id])
      assert(
        edits[data.id].match === data.match &&
          edits[data.id].type === data.type,
      );
    edits[data.id] = read(data, data.id);
  }
  assert(Object.keys(edits).length <= 1500);
  const view = project(b, edits),
    strict = project(b, edits, "aceptadas");
  for (const game of strict.games)
    assert(!game.issues.length, game.issues.join(" · "));
  if (op === "editar") {
    const m = view.games.find((x) => x.id === data.match);
    if (
      m.issues.length &&
      data.status !== "rechazada" &&
      data.status !== "pendiente"
    )
      throw Error(m.issues.join(" · "));
  }
  return { edits, view, strict };
}
export async function apply(c, b, space, request) {
  assert(["ensayo", "revision"].includes(space));
  await c.query("begin");
  try {
    await c.query("select pg_advisory_xact_lock(501)");
    const old = await load(c, space);
    const last = (
      await c.query(
        "select payload from lab.history where space=$1 and req=$2",
        [space, request.req],
      )
    ).rows[0];
    if (last) {
      assert(last.payload.fingerprint === hash(request));
      await c.query("commit");
      return old.rev;
    }
    assert.equal(
      old.rev,
      request.rev,
      "Versión antigua. Recargá antes de guardar.",
    );
    const { edits } = await next(c, b, space, old, request);
    await c.query(
      "insert into lab.history(space,rev,req,payload) values($1,$2,$3,$4)",
      [
        space,
        old.rev + 1,
        request.req,
        {
          edits,
          op: request.op,
          id: request.op === "editar" ? request.data.id : undefined,
          fingerprint: hash(request),
        },
      ],
    );
    await c.query("commit");
    return old.rev + 1;
  } catch (err) {
    await c.query("rollback");
    throw err;
  }
}
export async function calculate(c, b, edits, mode, scope) {
  const report = project(b, edits, mode, scope);
  const closed =
    b.finished &&
    (scope === "total" || scope === "liga" || /^J[1-4]$/.test(scope));
  if (closed && report.sports) {
    const doc = {
      closed,
      slots: 3,
      players: report.people,
      sports: report.sports,
      games: report.complete,
      goals: report.goals,
      credited: report.credited,
    };
    const {
      rows: [r],
    } = await c.query("select cfp_private.ideal_v1($1,$2) ideal", [
      doc,
      b.edition + scope,
    ]);
    report.ideal = r.ideal;
  }
  return report;
}
