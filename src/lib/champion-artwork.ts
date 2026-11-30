import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import palettes from "@/lib/champion-crest-colors.json";

const assets = path.join(process.cwd(), "public/champions-assets");

export function championPalette(crest: string | null) {
  return crest && Object.hasOwn(palettes, crest)
    ? palettes[crest as keyof typeof palettes]
    : ["#a7ceff", "#233854"];
}

export async function championArtwork(crest: string | null, vertical: boolean) {
  const stadium = readFile(path.join(assets, "stadium.jpg")).then(bytes =>
    "data:image/jpeg;base64," + bytes.toString("base64"),
  );
  const scene = vertical ? (async () => {
    let bytes: Buffer | undefined;
    if (crest && Object.hasOwn(palettes, crest)) {
      bytes = await readFile(path.join(assets, "celebrations", crest + ".png")).catch(() => undefined);
    }
    bytes ??= await readFile(path.join(assets, "celebrations", "default.png")).catch(() => undefined);
    return bytes ? "data:image/png;base64," + bytes.toString("base64") : null;
  })() : Promise.resolve(null);

  const [backdrop, celebration] = await Promise.all([stadium, scene]);
  return { backdrop, celebration, colors: championPalette(crest) };
}
