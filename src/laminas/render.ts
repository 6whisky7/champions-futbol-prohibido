import sharp from "sharp";
import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  createCanvas,
  GlobalFonts,
  loadImage,
  type Image,
} from "@napi-rs/canvas";
import colors from "../lib/champion-crest-colors.json" with { type: "json" };

export type Badge = { name: string; crest: string };
export type Side = Badge & { goals: number | null };
export type Card = {
  kind: "campeon" | "resultado" | "mvp" | "comunidad" | "estadistica" | "ideal";
  edition: string;
  period: string;
  people: Badge[];
  sides: Side[];
  note: string;
  lines: string[];
  value?: string;
  route?: Badge[];
  sample?: boolean;
  accent?: boolean;
};
const dir = join(process.cwd(), "src", "laminas");
const palettes: Record<string, string[]> = {
  ...colors,
  "12": ["#1453bd", "#bd174c"],
  "11": ["#fafafa", "#8e9db6"],
  "17": ["#ffda03", "#191a1e"],
};
const titles = {
  campeon: "CAMPEÓN",
  resultado: "RESULTADO",
  mvp: "MVP OFICIAL",
  comunidad: "VOTO COMUNITARIO",
  estadistica: "DESTACADO",
  ideal: "EQUIPO IDEAL",
};
for (const [file, alias] of [
  ["barlow-condensed-latin-900", "Podium"],
  ["barlow-latin-900", "Club"],
  ["barlow-latin-600", "Label"],
]) {
  if (!GlobalFonts.registerFromPath(join(dir, file + "-normal.woff"), alias))
    throw Error("Falta fuente " + alias);
}
const assets = new Map<string, Promise<Image>>();
function image(name: string) {
  if (!/^(?:arena|lider|jugador[1-9]|0[1-9]|[1-3]\d|4[0-8]|copa)$/.test(name))
    throw Error("Recurso inválido");
  let promise = assets.get(name);
  if (!promise) {
    promise = loadImage(
      name === "copa"
        ? join(process.cwd(), "public/trofeo/v04/copa.webp")
        : join(dir, name + ".webp"),
    ).catch((e) => {
      assets.delete(name);
      throw e;
    });
    assets.set(name, promise);
  }
  return promise;
}
function rgb(hex: string) {
  return [1, 3, 5].map((n) => parseInt(hex.slice(n, n + 2), 16));
}
function kit(src: Image, colors: string[]) {
  const cv = createCanvas(src.width, src.height),
    ctx = cv.getContext("2d");
  ctx.drawImage(src, 0, 0);
  const pixels = ctx.getImageData(0, 0, cv.width, cv.height),
    d = pixels.data;
  const palette = colors.map(rgb);
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i],
      g = d[i + 1],
      b = d[i + 2],
      top = Math.max(g, b),
      diff = top - Math.max(r, Math.min(g, b));
    if (diff < 6 || !d[i + 3]) continue;
    const tint = palette[Number(b > g)],
      k = Math.min(1, (diff - 6) / 25);
    for (let c = 0; c < 3; c++)
      d[i + c] =
        d[i + c] * (1 - k) +
        k * ((tint[c] * top) / 224 + Math.max(0, r - 80) * 0.29);
  }
  ctx.putImageData(pixels, 0, 0);
  return cv;
}
const ivory = "#fff8e8",
  ink = "#060b19";
export async function scene(id: string, wide: boolean) {
  const w = wide ? 1920 : 1080,
    h = wide ? 1080 : 1920;
  const cv = createCanvas(w, h),
    c = cv.getContext("2d");
  const [main, alt] = palettes[id];
  c.drawImage(await image("arena"), 0, wide ? -440 : 0, w, wide ? 1690 : h);
  const data = c.getImageData(0, 0, w, h),
    d = data.data,
    a = rgb(main),
    b = rgb(alt);
  for (let x = 0; x < w; x++) {
    const f = 0.5 + 0.5 * Math.cos((x / w) * 11);
    for (let i = x * 4; i < d.length; i += w * 4) {
      const v = d[i] / 255;
      for (let j = 0; j < 3; j++)
        d[i + j] =
          [5, 8, 16][j] +
          (a[j] * f + b[j] * (1 - f)) * (0.09 + v * 0.74) +
          v * v * 174;
    }
  }
  c.putImageData(data, 0, 0);
  const haze = c.createRadialGradient(
    w * (wide ? 0.69 : 0.5),
    h * 0.56,
    10,
    w * (wide ? 0.69 : 0.5),
    h * 0.56,
    610,
  );
  haze.addColorStop(0, main + "db");
  haze.addColorStop(0.58, alt + "40");
  haze.addColorStop(1, alt + "00");
  c.fillStyle = haze;
  c.fillRect(0, 0, w, h);
  let seed = 121;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 320; i++) {
    const x = rand() * w,
      y = (0.08 + rand() * 0.79) * h;
    if (Math.abs(x - w * (wide ? 0.7 : 0.5)) < w * 0.19 && y < h * 0.36)
      continue;
    c.save();
    c.translate(x, y);
    c.rotate(rand() * 6);
    c.fillStyle = [main, alt, "#fff"][i % 3];
    c.globalAlpha = 0.25 + rand() * 0.7;
    c.fillRect(0, 0, 2 + rand() * 6, 3 + rand() * 18);
    c.restore();
  }
  const shade = c.createLinearGradient(0, 0, wide ? w : 0, wide ? 0 : h);
  for (const [stop, alpha] of wide
    ? [
        [0, 0.92],
        [0.32, 0.83],
        [0.6, 0.08],
        [1, 0.18],
      ]
    : [
        [0, 0.9],
        [0.21, 0.62],
        [0.41, 0.02],
        [0.61, 0.04],
        [0.76, 0.92],
        [1, 1],
      ])
    shade.addColorStop(stop, "rgba(4,7,16," + alpha + ")");
  c.fillStyle = shade;
  c.fillRect(0, 0, w, h);
  return cv;
}
export async function render(card: Card, wide = false) {
  const { kind, people, sides, note, route = [], lines } = card;
  const champ = kind === "campeon",
    result = kind === "resultado";
  const key = champ || result ? sides[0].crest : people[0].crest;
  const cv = await scene(key, wide),
    c = cv.getContext("2d");
  const [main] = palettes[key],
    cx = wide ? 405 : 540,
    px = wide ? 1340 : 540;
  const imgs = new Map<string, Image>();
  const files = new Set([...people, ...sides, ...route].map((t) => t.crest));
  if (!people.length && champ) files.add("copa");
  people.forEach((_, i) =>
    files.add(champ && !i ? "lider" : "jugador" + (1 + ((i + 8) % 9))),
  );
  await Promise.all([...files].map(async (f) => imgs.set(f, await image(f))));
  function text(
    str: string,
    x: number,
    y: number,
    size: number,
    max: number,
    font = "Label",
    color = ivory,
    depth = 0,
  ) {
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    do {
      c.font = size + "px " + font;
      size--;
    } while (c.measureText(str).width > max && size > 10);
    if (depth) {
      c.lineJoin = "round";
      c.strokeStyle = ink;
      c.lineWidth = 6;
      c.strokeText(str, x, y + depth);
      c.fillStyle = "#667185";
      for (let k = depth; k > 0; k--) c.fillText(str, x, y + k);
      c.strokeStyle = "#ffffff";
      c.lineWidth = 1.4;
      c.strokeText(str, x, y);
    }
    c.fillStyle = color;
    c.fillText(str, x, y);
    c.restore();
  }
  function box(
    x: number,
    y: number,
    bw: number,
    bh: number,
    fill = "#090e1deb",
  ) {
    c.beginPath();
    c.roundRect(x - bw / 2, y - bh / 2, bw, bh, Math.min(22, bh * 0.16));
    c.fillStyle = fill;
    c.fill();
    c.strokeStyle = "#ffffff55";
    c.lineWidth = 2;
    c.stroke();
  }
  function logo(id: string, x: number, y: number, height: number) {
    const pic = imgs.get(id)!,
      k = height / Math.max(pic.height, pic.width);
    c.save();
    c.shadowColor = "#000a";
    c.shadowBlur = 12;
    c.shadowOffsetY = 5;
    c.drawImage(
      pic,
      x - (pic.width * k) / 2,
      y - (pic.height * k) / 2,
      pic.width * k,
      pic.height * k,
    );
    c.restore();
  }
  function score(x: number, y: number, bw: number) {
    const [a, b] = sides;
    box(x, y, bw, 168, card.accent ? main : "#080d1af5");
    if (card.accent) box(x, y, bw, 168, "#0006");
    [a, b].forEach((t, i) => {
      const dx = x + (i ? 1 : -1) * bw * 0.317;
      logo(t.crest, dx, y - 23, 90);
      text(t.name, dx, y + 48, 34, bw * 0.33, "Podium");
    });
    text(
      a.goals == null || b.goals == null
        ? "RESOLUCIÓN"
        : a.goals + " – " + b.goals,
      x,
      y - 5,
      114,
      bw * 0.27,
      "Podium",
    );
  }
  text("CFP  ×  WhiskyZC", cx, wide ? 63 : 94, 32, 680, "Club");
  text(
    champ ? card.period : card.edition + "   /   " + card.period,
    cx,
    wide ? 107 : 143,
    30,
    wide ? 710 : 920,
  );
  text(
    titles[kind],
    cx,
    wide ? 206 : 249,
    wide ? 140 : 180,
    wide ? 720 : 954,
    "Podium",
    ivory,
    7,
  );
  function figure(
    i: number,
    x: number,
    end: number,
    height: number,
    maxWidth: number,
  ) {
    const person = people[i],
      lead = champ && i === 0;
    const pic = kit(
      imgs.get(lead ? "lider" : "jugador" + (1 + ((i + 8) % 9)))!,
      palettes[person.crest],
    );
    const ww = Math.min(maxWidth, (height * pic.width) / pic.height),
      hh = (ww * pic.height) / pic.width;
    c.drawImage(pic, x - ww / 2, end - hh, ww, hh);
    logo(
      person.crest,
      x - ww * 0.081,
      end - hh * (lead ? 0.187 : 0.34),
      ww * 0.136,
    );
    box(x, end - 14, maxWidth * 0.96, 60);
    if (maxWidth < 220 && person.name.length > 12) {
      const at = Math.ceil(person.name.length / 2);
      text(
        person.name.slice(0, at),
        x,
        end - 29,
        27,
        maxWidth * 0.92,
        "Podium",
      );
      text(person.name.slice(at), x, end - 2, 27, maxWidth * 0.92, "Podium");
    } else text(person.name, x, end - 16, 36, maxWidth * 0.89, "Podium");
  }
  if (champ) {
    logo(key, cx, wide ? 426 : 433, wide ? 258 : 198);
    text(
      sides[0].name,
      cx,
      wide ? 617 : 583,
      wide ? 78 : 80,
      wide ? 705 : 944,
      "Club",
      ivory,
      4,
    );
    const many = people.length > 3,
      end = wide ? (many ? 647 : 864) : many ? 1170 : 1382;
    if (!people.length) logo("copa", px, wide ? 435 : 982, wide ? 795 : 755);
    else {
      const ww = many ? 290 : 342,
        mid = px - (people.length === 2 ? 160 : 0);
      if (people[1])
        figure(
          1,
          mid + (people.length === 2 ? 1 : -1) * (ww - 7),
          end - 24,
          420,
          ww,
        );
      if (people[2]) figure(2, mid + ww - 7, end - 24, 420, ww);
      figure(
        0,
        mid,
        end,
        wide ? (many ? 586 : 809) : end - 633,
        wide ? 406 : 380,
      );
      if (many) {
        const n = people.length - 3,
          step = Math.min(247, 1000 / n);
        for (let j = 0; j < n; j++)
          figure(j + 3, px + (j - (n - 1) / 2) * step, end + 218, 201, step);
      }
    }
    text(note, wide ? cx : px, wide ? 692 : 1438, 30, wide ? 714 : 950);
    score(cx, wide ? 830 : 1560, wide ? 721 : 950);
    if (route.length) {
      const y = wide ? 926 : 1692;
      text("RUTA AL TÍTULO", px, y, 34, 820, "Club");
      const step = 980 / route.length;
      route.forEach((r, i) => {
        const x = px + (i - (route.length - 1) / 2) * step;
        logo(r.crest, x, y + 59, 53);
        text(r.name, x, y + 108, 31, step - 12, "Podium");
      });
    }
  } else {
    if (result || kind === "mvp") score(cx, wide ? 425 : 465, wide ? 730 : 960);
    if (card.value)
      text(
        card.value,
        cx,
        wide ? 423 : 445,
        110,
        wide ? 710 : 940,
        "Podium",
        ivory,
        4,
      );
    if (people.length) {
      const columns = Math.min(people.length, people.length > 6 ? 5 : 3),
        rows = Math.ceil(people.length / columns);
      const top = wide ? 104 : 610,
        span = wide ? 840 : 876,
        step = Math.min(people.length === 1 ? 650 : 434, 980 / columns);
      people.forEach((p, i) => {
        const row = Math.floor(i / columns),
          count = Math.min(columns, people.length - row * columns);
        figure(
          i,
          px + ((i % columns) - (count - 1) / 2) * step,
          top + ((row + 1) * span) / rows - 15,
          span / rows - 32,
          step,
        );
      });
    }
    const sy = result ? (wide ? 155 : 642) : wide ? 598 : 1510,
      ly = result ? (wide ? 760 : 973) : wide ? 304 : 228;
    const x = result ? px : cx,
      bw = result ? 980 : wide ? 720 : 965;
    const wrapped = lines.flatMap((line) => {
      if (!result || line.length < 54) return [line];
      const parts: string[] = [];
      for (const term of line.split("   ·   ")) {
        if (!parts.length || parts.at(-1)!.length + term.length > 50)
          parts.push(term);
        else parts[parts.length - 1] += "   ·   " + term;
      }
      return parts;
    });
    if (wrapped.length) {
      box(x, sy + ly / 2, bw, ly);
      wrapped.forEach((line, i) =>
        text(
          line,
          x,
          sy + (ly * (i + 0.5)) / wrapped.length,
          Math.min(51, (ly / wrapped.length) * 0.77),
          bw - 54,
          "Podium",
        ),
      );
    }
    text(note, cx, wide ? 974 : 1810, 32, wide ? 725 : 960);
  }
  if (card.sample)
    text(
      "SIMULACIÓN   /   SIN VALIDEZ OFICIAL",
      cx,
      wide ? 1031 : 1868,
      25,
      714,
      "Club",
      "#ffc65c",
    );
  // The stadium covers every pixel. Keep alpha if a future template uses it.
  const { width, height } = cv;
  const pixels = c.getImageData(0, 0, width, height).data;
  const encoder = sharp(
    Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength),
    { raw: { width, height, channels: 4 } },
  );
  let opaque = true;
  for (let i = 3; i < pixels.length; i += 4)
    if (pixels[i] !== 255) {
      opaque = false;
      break;
    }
  return (opaque ? encoder.removeAlpha() : encoder)
    .png({ adaptiveFiltering: true, compressionLevel: 6 })
    .toBuffer();
}
const cache = new Map<string, Buffer>(),
  active = new Map<string, Promise<Buffer>>();
export function poster(data: Card, wide: boolean, scope: string) {
  const token = createHash("sha256")
    .update(JSON.stringify(["V04.9", scope, wide, data, palettes]))
    .digest("hex");
  const hit = cache.get(token);
  if (hit) return { status: "hit", bytes: Promise.resolve(hit) };
  const task = active.get(token);
  if (task) return { status: "joined", bytes: task };
  if (active.size >= 3) throw Error("Busy");
  const bytes = render(data, wide)
    .then((b) => {
      if (cache.size >= 12) cache.delete(cache.keys().next().value!);
      cache.set(token, b);
      return b;
    })
    .finally(() => active.delete(token));
  active.set(token, bytes);
  return { status: "new", bytes };
}
