/* global fetch, crypto, URLSearchParams, setTimeout, clearTimeout */
const el = (id) => document.getElementById(id),
  val = (id) => el(id).value;
const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const options = (pairs, current = "") =>
  pairs
    .map((v) => {
      const [id, label] = Array.isArray(v) ? v : [v, v];
      return (
        '<option value="' +
        esc(id) +
        '" ' +
        (current === id ? "selected" : "") +
        ">" +
        esc(label) +
        "</option>"
      );
    })
    .join("");
const html = (id, s) => {
  el(id).innerHTML = s;
};
const on = (id, fn) => {
  el(id).onclick = fn;
};
const bind = (attr, fn) =>
  document
    .querySelectorAll("[data-" + attr + "]")
    .forEach((b) => (b.onclick = () => fn(b.dataset[attr])));
let state,
  report,
  match = "E7",
  action = "E7_G02",
  tab = true,
  timer,
  epoch = 0,
  draft,
  writing = false;
const params = () =>
  "?" +
  new URLSearchParams({
    space: val("space"),
    mode: val("mode"),
    scope: val("scope"),
  });
const notify = (text) => {
  clearTimeout(timer);
  el("msg").textContent = text;
  timer = setTimeout(() => {
    el("msg").textContent = "";
  }, 6000);
};
const show = (s) => {
  html("content", s);
  el("dialog").showModal();
  el("dialog").scrollTop = 0;
};
document.querySelector(".close").onclick = () => el("dialog").close();
async function api(path, body) {
  const r = await fetch(
    path + params(),
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  const result = await r.json();
  if (!r.ok) throw Error(result.error || "No se pudo abrir la vista.");
  return result;
}
const time = (t) =>
  t == null ? "Sin tiempo" : new Date(t * 1000).toISOString().slice(11, 23);
const crest = (t) => '<img src="/c/' + t.crest + '" alt="">';
const club = (k) => state.clubs[k];
const stat = (x, k) => (x[k] === 0 && x.partial.includes(k) ? "—" : x[k]);
function setup() {
  const dates = [...new Set(report.games.map((g) => g.date.slice(0, 10)))];
  html("date", options([["", "Todas las fechas"], ...dates]));
  html(
    "club",
    options([
      ["", "Todos los equipos"],
      ...Object.entries(state.clubs).map(([k, t]) => [k, t.name]),
    ]),
  );
  html(
    "type",
    options([
      ["", "Todas las acciones"],
      ...new Set(report.games.flatMap((g) => g.actions.map((x) => x.type))),
      "parada",
    ]),
  );
  html(
    "state",
    options([
      ["", "Todos los estados"],
      "Verificado por evidencia",
      "Deducido con respaldo",
      "Sin determinar",
      "pendiente",
      "aceptada",
      "corregida",
      "rechazada",
    ]),
  );
}
async function refresh() {
  const seq = ++epoch;
  try {
    const data = await api("/view");
    if (seq !== epoch) return;
    state = data;
    report = data.report;
    if (!el("date").options.length) setup();
    el("hint").textContent =
      (state.space === "ensayo"
        ? "Ensayo descartable. Tus pruebas quedan separadas de Mi revisión. "
        : "Revisión privada guardada en esta PC. ") +
      (state.mode === "aceptadas"
        ? "Solo intervenciones manuales."
        : "Resultados por evidencia y deducción respaldada. Las correcciones son opcionales.");
    html(
      "summary",
      [
        [report.sports, "Deportivos"],
        [report.goals, "Goles del acta"],
        [report.credited, "Con autor"],
        [
          report.games.filter((g) => g.dispute && !g.kind).length,
          "Diferencias",
        ],
        [report.people.length, "Jugadores"],
      ]
        .map(([n, t]) => "<div><b>" + n + "</b>" + t + "</div>")
        .join(""),
    );
    el("download").href = "/export" + params();
    el("undo").disabled = !state.rev;
    el("reset").hidden = state.space !== "ensayo";
    el("version").textContent =
      "Copia local · versión " + state.rev + " · sin conexión al torneo";
    render();
  } catch (e) {
    notify(e.message);
  }
}
const labelState = (x) =>
  x.origin === "automático"
    ? x.assessment
    : x.status + (x.conflict ? " · evidencia nueva" : "");
const filtered = (x) =>
  (!val("type") || val("type") === x.type) &&
  (!val("state") || val("state") === labelState(x)) &&
  (!val("club") ||
    val("club") === x.team ||
    ["clasificación", "incidencia"].includes(x.type) ||
    (x.type === "MVP" && !x.by)) &&
  (!el("doubt").checked || x.doubt || x.confidence === "baja" || !x.by) &&
  [x.by, x.accountHint]
    .join(" ")
    .toLowerCase()
    .includes(val("player").trim().toLowerCase());
function render() {
  if (!report) return;
  el("work").hidden = tab;
  el("results").hidden = !tab;
  for (const id of ["matches", "stats"])
    el(id).setAttribute("aria-pressed", String((id === "stats") === tab));
  if (tab) return stats();
  const visible = [...report.games]
    .reverse()
    .filter(
      (g) =>
        (!val("club") || g.teams.includes(val("club"))) &&
        g.date.startsWith(val("date")) &&
        g.actions.some(filtered),
    );
  if (!visible.some((g) => g.id === match)) match = visible[0]?.id;
  const g = visible.find((x) => x.id === match);
  el("count").textContent = "Partidos · " + visible.length;
  const last = el("list").scrollTop;
  html(
    "list",
    visible
      .map(
        (x) =>
          '<button data-game="' +
          x.id +
          '" aria-current="' +
          (x.id === match) +
          '" class="pick"><small>' +
          x.id +
          " · " +
          x.date.slice(5) +
          (x.dispute && !x.kind ? " · Revisar" : "") +
          "</small>" +
          x.teams
            .map(
              (k, i) =>
                "<span>" +
                crest(club(k)) +
                esc(club(k).name) +
                "<b>" +
                x.score[i] +
                "</b></span>",
            )
            .join("") +
          "</button>",
      )
      .join(""),
  );
  el("list").scrollTop = last;
  const sel = el("list").querySelector("[aria-current=true]");
  if (sel) {
    const box = el("list").getBoundingClientRect(),
      pos = sel.getBoundingClientRect();
    if (pos.bottom > box.bottom || pos.top < box.top)
      el("list").scrollTop += pos.top - box.top - 4;
    if (pos.right > box.right || pos.left < box.left)
      el("list").scrollLeft += pos.left - box.left - 4;
  }
  bind("game", (key) => {
    match = key;
    action = "";
    draft = null;
    render();
    el("list")
      .querySelector("[aria-current=true]")
      .focus({ preventScroll: true });
  });
  if (!g)
    return html(
      "detail",
      '<div class="body">No hay coincidencias. Probá limpiar los filtros.</div>',
    );
  const part = (k) =>
    "<div>" + crest(club(k)) + "<span>" + esc(club(k).name) + "</span></div>";
  const rows = g.actions.filter(filtered);
  const active =
    draft?.match === g.id
      ? draft
      : rows.find((x) => x.id === action) || rows[0];
  action = active.id;
  const partial = (n, f) =>
    n || (g.people.length && !g.people.some((x) => x.partial.includes(f)))
      ? " " + n
      : " —";
  html(
    "detail",
    '<div class="score">' +
      part(g.teams[0]) +
      "<div><small>" +
      g.phase +
      " · " +
      g.id +
      "</small><b>" +
      g.score.join(" – ") +
      "</b><small>" +
      g.date.slice(5) +
      " CR</small></div>" +
      part(g.teams[1]) +
      '</div><div class="body"><div class="metrics"><span><b>' +
      g.scored +
      "</b> con autor</span><span>" +
      g.missing +
      " sin autor</span><span>" +
      g.pj +
      " PJ detectados</span><span>Asist." +
      partial(g.assists, "a") +
      "</span><span>Paradas" +
      partial(g.saves, "s") +
      "</span><span>MVP · " +
      esc(g.mvp || "pendiente") +
      "</span></div>" +
      (g.dispute
        ? '<p class="warn">Web deportiva · índice administrativo. Copia local ' +
          (g.kind || "sin resolver") +
          (g.excluded ? " · excluida de los totales" : "") +
          "</p>"
        : "") +
      (g.issues.length
        ? '<p class="warn">' +
          esc(g.issues.join(" · ")) +
          " · Fuera de los rankings hasta conciliar.</p>"
        : "") +
      "<details><summary>Participación y mínimos observados</summary>" +
      table(g.people) +
      '</details><div class="row"><h3>' +
      rows.length +
      ' registros</h3><button class="end" id="add">+ Agregar dato</button></div><select id="mobile" aria-label="Seleccionar dato">' +
      options(
        rows.map((x) => [
          x.id,
          x.type + " · " + (x.by || "por identificar") + " · " + time(x.t),
        ]),
        action,
      ) +
      '</select><div class="review"><div class="actions">' +
      rows
        .map(
          (x) =>
            '<button data-act="' +
            x.id +
            '" aria-current="' +
            (x.id === action) +
            '" class="pick action"><small>' +
            x.type +
            " · " +
            time(x.t).slice(3, 8) +
            "</small>" +
            esc(x.by || x.value || "Sin determinar") +
            '<br><em class="pill ' +
            x.status +
            '">' +
            esc(labelState(x)) +
            "</em></button>",
        )
        .join("") +
      '</div><div id="editor"></div></div></div>',
  );
  function choose(id) {
    draft = null;
    action = id;
    render();
    document
      .querySelector(".actions [aria-current=true]")
      ?.focus({ preventScroll: true });
    if (el("mobile").offsetWidth) el("mobile").focus({ preventScroll: true });
  }
  bind("act", choose);
  const chosen = document.querySelector(".actions [aria-current=true]");
  if (chosen)
    chosen.parentElement.scrollTop =
      chosen.offsetTop - chosen.parentElement.offsetTop - 110;
  el("mobile").onchange = () => choose(val("mobile"));
  on("add", () => {
    show(
      '<h2>Agregar una observación</h2><p>Indicá el origen al guardar. Usá incidencia si el intento es dudoso.</p><select aria-label="Nuevo dato" id="newtype">' +
        options([
          "presencia",
          "parada",
          "paradas TAB",
          "asistencias TAB",
          "gol",
          "asistencia",
          "MVP",
          "incidencia",
        ]) +
        '</select> <button class="primary" id="new">Continuar</button>',
    );
    on("new", () => {
      draft = {
        id: "manual-" + crypto.randomUUID(),
        by: "",
        match: g.id,
        type: val("newtype"),
        team: g.teams[0],
        source: "Observación local",
        status: "pendiente",
        confidence: "manual",
        evidence: [],
      };
      el("dialog").close();
      render();
    });
  });
  editor(active, g);
}
function editor(x, g) {
  const kind = x.type === "clasificación",
    incident = x.type === "incidencia",
    assist = x.type === "asistencia",
    manual = x === draft;
  const label = (name, id, control, wide = "") =>
    '<label class="' +
    wide +
    '">' +
    name +
    control.replace("CONTROL", 'id="' + id + '"') +
    "</label>";
  const select = (name, id, list, selected) =>
    label(name, id, "<select CONTROL>" + options(list, selected) + "</select>");
  const numbers = x.type.endsWith("TAB") || x.type === "paradas cierre";
  const proof = x.evidence?.length
    ? '<div class="preview">' +
      x.evidence
        .map(
          (file) =>
            '<button data-img="' +
            file +
            '" aria-label="Ampliar ' +
            file +
            '"><img alt="Recorte de ' +
            esc(x.type) +
            '" src="/e/' +
            file +
            '"></button>',
        )
        .join("") +
      "</div>"
    : "";
  const names = [
    ...new Set(
      g.teams.flatMap((k) => [
        ...club(k).roster,
        ...report.games.flatMap((m) =>
          m.actions.filter((a) => a.team === k && a.by).map((a) => a.by),
        ),
      ]),
    ),
  ];
  html(
    "editor",
    '<div class="row"><h2>' +
      esc(x.type) +
      '</h2><span class="pill ' +
      x.status +
      '">' +
      esc(labelState(x)) +
      "</span></div>" +
      '<p class="muted">' +
      esc(x.source) +
      " · Confianza " +
      x.confidence +
      (x.before
        ? " · " +
          x.before.join("–") +
          " → " +
          x.after.join("–") +
          " según índice"
        : "") +
      "</p>" +
      proof +
      '<p class="muted">' +
      g.file +
      " · " +
      time(x.t) +
      "</p>" +
      (x.doubt
        ? '<p class="warn">Revisá identidad y evidencia. ' +
          (x.accountHint
            ? "Cuenta candidata · " + esc(x.accountHint)
            : "Sin asociación automática.") +
          "</p>"
        : "") +
      (assist
        ? "<p>Confirmá primero el gol vinculado. La falta de prueba no equivale a una jugada sin asistencia.</p>"
        : "") +
      (kind
        ? "<p>Solo se reclasifica esta copia. Reemplazá la nota por el motivo de tu decisión.</p>"
        : "") +
      '<div class="form">' +
      (!kind && !incident
        ? label(
            "Jugador",
            "by",
            '<input CONTROL list="aliases" maxlength="40" autocomplete="off" value="' +
              esc(x.by) +
              '"><datalist id="aliases">' +
              options(names) +
              "</datalist>",
          ) +
          select(
            "Equipo",
            "team",
            g.teams.map((k) => [k, club(k).name]),
            x.team,
          )
        : "") +
      (x.type === "presencia"
        ? select(
            "Participación",
            "role",
            [
              "participó",
              "titular",
              "entró",
              "tardía",
              "provisional",
              "sin jugar",
            ],
            x.role,
          )
        : "") +
      (kind
        ? select(
            "Tipo de partido",
            "value",
            [["", "Sin decidir"], "deportivo", "administrativo"],
            x.value,
          )
        : "") +
      (assist
        ? select(
            "Asistencia",
            "value",
            [
              ["", "Revisar autor"],
              ["ninguna", "Sin asistencia"],
            ],
            x.value,
          ) +
          (manual
            ? select(
                "Gol",
                "link",
                g.actions
                  .filter((a) => a.type === "gol")
                  .map((a) => [a.id, a.id.slice(-4) + " · " + a.by]),
              )
            : "")
        : "") +
      (numbers
        ? label(
            "Cantidad",
            "value",
            '<input CONTROL type="number" min="0" max="99" value="' +
              esc(x.value) +
              '">',
          )
        : "") +
      label(
        "Video en segundos",
        "seconds",
        '<input CONTROL type="number" min="0" step="any" value="' +
          esc(x.t) +
          '">',
      ) +
      label(
        "Reloj si se conoce",
        "clock",
        '<input CONTROL placeholder="mm:ss" maxlength="5" value="' +
          esc(x.clock) +
          '">',
      ) +
      label(
        "Evidencia o motivo",
        "note",
        '<textarea CONTROL rows="3" maxlength="140">' +
          esc(x.note) +
          "</textarea>",
        "both",
      ) +
      "</div>" +
      '<div class="row"><button class="primary" id="accept">Aceptar</button><button id="correct">Corregir</button><button class="negative" id="reject">Rechazar</button><button id="pending">Pendiente</button>' +
      (manual ? '<button id="cancel">Cancelar</button>' : "") +
      "</div>",
  );
  bind("img", (file) =>
    show(
      "<h3>" +
        esc(x.type) +
        " · " +
        time(x.t) +
        '</h3><img class="full" alt="Detalle" src="/e/' +
        file +
        '">',
    ),
  );
  if (manual)
    on("cancel", () => {
      draft = null;
      render();
    });
  if (assist)
    el("value").onchange = () => {
      if (val("value") === "ninguna") el("by").value = "";
    };
  for (const [id, status] of [
    ["accept", "aceptada"],
    ["correct", "corregida"],
    ["reject", "rechazada"],
    ["pending", "pendiente"],
  ])
    on(id, () => {
      const data = {
        ...x,
        status,
        clock: val("clock").trim(),
        t: val("seconds") === "" ? null : Number(val("seconds")),
        note: val("note").trim(),
      };
      for (const k of ["role", "value", "team", "by", "link"])
        data[k] = el(k) ? val(k).trim() : (x[k] ?? "");
      if (
        !manual &&
        status === "aceptada" &&
        !kind &&
        ["t", "clock", "team", "role", "value", "by", "note"].some(
          (k) => data[k] !== x[k],
        )
      )
        data.status = "corregida";
      preview("editar", data);
    });
}
function table(people) {
  return (
    '<table class="table"><thead><tr><th>Jugador</th><th>PJ</th><th>G</th><th>A</th><th>P</th><th>MVP</th></tr></thead><tbody>' +
    people
      .map(
        (x) =>
          "<tr><td>" +
          crest(x) +
          esc(x.name) +
          "</td><td>" +
          x.pj +
          "</td>" +
          ["g", "a", "s", "m"]
            .map((k) => "<td>" + stat(x, k) + "</td>")
            .join("") +
          "</tr>",
      )
      .join("") +
    '</tbody></table><p class="muted">PJ por participante observado. El guion indica falta de evidencia. P son paradas. Los valores parciales son mínimos.</p>'
  );
}
function stats() {
  const leaders = report.ranking.g
    .slice(0, 3)
    .map((x) => ({
      ...report.people.find((p) => p.key === x.key),
      rank: x.rank,
    }));
  const cover = [
    ["g", "Goles"],
    ["a", "Asistencias"],
    ["s", "Paradas"],
    ["m", "MVP"],
    ["pj", "PJ"],
  ]
    .map(
      ([k, n]) =>
        "<div><b>" +
        report.people.reduce((a, p) => a + p[k], 0) +
        "</b> " +
        n +
        "<br><small>" +
        report.games.filter((g) => !g.excluded && g.people.some((p) => p[k]))
          .length +
        " / " +
        report.sports +
        " partidos con registro</small></div>",
    )
    .join("");
  const person = (k) => report.people.find((p) => p.key === k);
  html(
    "results",
    '<div class="panel"><h2>Goleadores</h2><div class="team">' +
      leaders
        .map(
          (p) =>
            "<div>" +
            crest(p) +
            "<b>" +
            esc(p.name) +
            "</b>" +
            p.g +
            " goles · " +
            p.pj +
            " PJ</div>",
        )
        .join("") +
      '</div><div class="coverage">' +
      cover +
      '</div></div><div class="ideal"><h2>Equipo ideal · ' +
      (report.ideal?.pending ? "provisional" : "cobertura") +
      "</h2><p>" +
      report.complete +
      " de " +
      report.sports +
      " actas conciliadas. " +
      (report.ideal
        ? "Proyección sin entrega de premios."
        : "Disponible para jornada, liguilla y torneo.") +
      '</p><div class="team">' +
      (report.ideal?.picks || [])
        .map(person)
        .map(
          (x) =>
            "<div>" +
            crest(x) +
            "<b>" +
            esc(x.name) +
            "</b>" +
            esc(x.team) +
            "</div>",
        )
        .join("") +
      "</div></div>" +
      '<div class="panel"><h2>Balance deportivo</h2><p>' +
      report.avg +
      " goles por partido · Mayor suma de goles en " +
      (report.best.join(", ") || "—") +
      '. Sin corte histórico verificable para las previas.</p><table class="table"><tr><th>Equipo</th><th>PJ</th><th>GF</th><th>GC</th><th>GF/PJ</th><th>GC/PJ</th></tr>' +
      report.teams
        .map(
          (t) =>
            "<tr><td>" +
            crest(t) +
            esc(t.name) +
            "</td><td>" +
            t.pj +
            "</td><td>" +
            t.gf +
            "</td><td>" +
            t.gc +
            "</td>" +
            ["gf", "gc"]
              .map(
                (k) =>
                  "<td>" +
                  (t[k] / t.pj).toFixed(2).replace(".", ",") +
                  (t[k + "Best"] ? " ★" : "") +
                  "</td>",
              )
              .join("") +
            "</tr>",
        )
        .join("") +
      "</table><p>★ Mejor promedio en la fase. Sin desempatar goleadores por promedio si faltan PJ.</p></div>" +
      '<div class="grid">' +
      Object.entries({
        g: "Goles",
        a: "Asistencias",
        s: "Paradas",
        m: "MVP de Roblox",
        c: "MVP comunitario",
      })
        .map(
          ([k, name]) =>
            '<div class="panel"><h2>' +
            name +
            "</h2>" +
            (report.ranking[k].length
              ? '<table class="table"><tr><th>#</th><th>Jugador</th><th>PJ</th><th>Total</th>' +
                (k === "g" ? "<th>G/PJ</th>" : "") +
                "</tr>" +
                report.ranking[k]
                  .map((x) => {
                    const p = person(x.key);
                    return (
                      "<tr><td>" +
                      x.rank +
                      "</td><td>" +
                      crest(p) +
                      esc(p.name) +
                      "</td><td>" +
                      p.pj +
                      "</td><td><b>" +
                      x.value +
                      "</b></td>" +
                      (k === "g" ? "<td>" + p.avg + "</td>" : "") +
                      "</tr>"
                    );
                  })
                  .join("") +
                "</table>"
              : "<p>" +
                (k === "c"
                  ? "Sin votación histórica."
                  : "Sin datos suficientes.") +
                "</p>") +
            "</div>",
        )
        .join("") +
      '</div><div class="panel"><h2>Todos los participantes</h2>' +
      table(report.people) +
      "</div>",
  );
}
async function preview(op, data = {}) {
  if (writing || state.space !== val("space")) return;
  writing = true;
  const r = { op, data, rev: state.rev, req: crypto.randomUUID() };
  try {
    const changes = await api("/preview", r);
    show(
      "<h2>Revisá el cambio</h2><p>" +
        esc(val("space") === "ensayo" ? "Ensayo" : "Mi revisión") +
        " · " +
        esc(op) +
        " " +
        (op === "editar"
          ? esc(
              data.type +
                " · " +
                (data.by || data.value || "sin asignar") +
                " · " +
                data.status,
            )
          : "") +
        '</p><p class="muted">Jugador / goles / asistencias / paradas / MVP. Los ceros de la comparación indican cuánto se suma.</p>' +
        ["propuestas", "aceptadas"]
          .map(
            (k) =>
              "<h3>" +
              (k === "propuestas" ? "Archivo automático" : "Solo aceptadas") +
              "</h3>" +
              (changes[k]
                .map(
                  (x) =>
                    "<p><b>" +
                    x.id +
                    "</b> · " +
                    esc(x.from) +
                    "<br>→ " +
                    esc(x.to) +
                    "</p>" +
                    x.minus.map((v) => "<div>− " + esc(v) + "</div>").join("") +
                    x.plus.map((v) => "<div>+ " + esc(v) + "</div>").join("") +
                    esc(x.issues.join(" · ")),
                )
                .join("") || "<p>Sin cambios de totales.</p>"),
          )
          .join("") +
        '<p id="err"></p><button id="confirm" class="primary">Confirmar en esta copia</button> <button id="back">Volver</button>',
    );
    on("back", () => el("dialog").close());
    on("confirm", async () => {
      el("confirm").disabled = true;
      try {
        await api("/save", { ...r, proof: changes.proof });
        el("dialog").close();
        draft = null;
        await refresh();
        notify("Decisión guardada en la copia local.");
      } catch (e) {
        el("err").textContent = e.message;
        el("confirm").disabled = false;
      }
    });
  } catch (e) {
    el("dialog").close();
    notify(e.message);
  } finally {
    writing = false;
  }
}
on("recalc", refresh);
on("undo", () => preview("deshacer"));
on("reset", () => preview("reiniciar"));
on("history", () => {
  show(
    "<h2>Historial local</h2><p>Últimas 40 versiones. El JSON incluye el historial completo.</p>" +
      [...state.history, { rev: 0, op: "Extracción inicial" }]
        .map(
          (h) =>
            "<p><b>v" +
            h.rev +
            "</b> · " +
            esc(h.op) +
            " " +
            esc(h.id) +
            " " +
            (h.at ? new Date(h.at).toLocaleString("es-CR") : "") +
            " " +
            (h.rev < state.rev
              ? '<button data-rev="' + h.rev + '">Recuperar</button>'
              : "") +
            "</p>",
        )
        .join(""),
  );
  bind("rev", (v) => preview("volver", { target: Number(v) }));
});
on("import", () => el("upload").click());
el("upload").onchange = async () => {
  const file = el("upload").files[0];
  el("upload").value = "";
  if (!file) return;
  try {
    const { edition, space, ref, edits } = JSON.parse(await file.text());
    if (space !== state.space || ref !== state.ref || edition !== state.edition)
      throw Error();
    await preview("restaurar", { edition, space, ref, edits });
  } catch {
    notify("Seleccioná un JSON exportado desde este espacio y esta edición.");
  }
};
on("matches", () => {
  tab = false;
  render();
});
on("stats", () => {
  tab = true;
  render();
});
for (const id of ["mode", "space", "scope"])
  el(id).onchange = () => {
    draft = null;
    refresh();
  };
function clear() {
  for (const id of ["date", "type", "state", "club", "player"])
    el(id).value = "";
  el("doubt").checked = false;
  draft = null;
}
on("clear", () => {
  clear();
  render();
});
el("filters").oninput = () => {
  draft = null;
  render();
};
await refresh();
