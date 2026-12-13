// Original CFP block portraits. Build offline once per palette version.
import sharp from "sharp";
import fs from "node:fs";
const palettes = JSON.parse(
  fs.readFileSync("src/lib/champion-crest-colors.json", "utf8"),
);
const dir = "public/avatares/v1";
fs.mkdirSync(dir, { recursive: true });
const hair = [
  "M30 51 21 32 37 33 30 16 49 20 59 6 70 17 92 9 88 21 105 20 97 48 85 35 73 44 68 36 45 43 40 38Z",
  "M30 55 22 44 29 27Q33 11 58 11L83 10Q110 22 96 59L88 36 56 35 39 43Z",
  "M30 56Q17 44 24 29T42 20Q48 2 65 12Q85 2 90 21Q112 20 98 53L89 41Q80 49 73 38Q60 45 54 38Q41 48 38 39Z",
];
for (const [id, [a, b]] of Object.entries(palettes)) {
  for (const v of [0, 1, 2]) {
    const [skin, shade, ink] = [
      ["#ffd59a", "#ce803e", "#21243a"],
      ["#c48054", "#813f23", "#4b2b29"],
      ["#ffdfad", "#dd9460", "#543623"],
    ][v];
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 128 128">
 <defs><linearGradient id="s"><stop stop-color="${shade}"/><stop offset=".22" stop-color="${skin}"/><stop offset=".7" stop-color="${skin}"/><stop offset="1" stop-color="${shade}"/></linearGradient><linearGradient id="light" x2=".4" y2="1"><stop stop-color="white" stop-opacity=".32"/><stop offset=".65" stop-opacity="0"/><stop offset="1" stop-opacity=".21"/></linearGradient></defs>
 <rect width="128" height="128" fill="#eaf1ff"/><path d="M0 94 128 22V128H0" fill="${a}" opacity=".18"/>
 <path d="M4 128V98L36 84H92L124 98V128Z" fill="${a}"/>
 <path d="M12 95 35 85 30 128H6ZM116 95 93 85 98 128H122ZM51 88H77V128H51Z" fill="${b}"/>
 <path d="M39 86 64 105 89 86M10 99 34 88M118 99 94 88" fill="none" stroke="#fff" stroke-width="4"/>
 <path d="M79 104h13v10l-6 5-7-5Z" fill="white"/><rect x="33" y="24" width="62" height="67" rx="14" fill="url(#s)"/>
 <path d="${hair[v]}" fill="${ink}"/><path d="M49 53v6M79 53v6" stroke="#191827" stroke-linecap="round" stroke-width="6"/>
 <path d="M51 69Q64 82 77 69" fill="none" stroke="#281923" stroke-width="4" stroke-linecap="round"/>
 <rect width="128" height="128" fill="url(#light)"/></svg>`;
    for (const size of [64, 128])
      await sharp(Buffer.from(svg))
        .resize(size)
        .webp({ quality: 89 })
        .toFile(dir + "/" + id + "-" + v + "-" + size + ".webp");
  }
}
