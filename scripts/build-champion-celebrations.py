"""Bake transparent CFP celebrations from a shared render. Requires Pillow and NumPy."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageColor, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / "public/champions-assets"
CRESTS = ROOT / "public/escudos"
SIZE = (948, 532)
POSE_HEIGHT = 518
# Coordinates are registered to players-v3.png. Right is the wearer's right.
CHESTS = [(0.186, 0.826, -11), (0.457, 0.820, 0), (0.729, 0.826, 9)]
TORSO_CENTERS = [0.228, 0.501, 0.780]
KIT_FAMILIES = {
    "bastones", "bandas", "diagonal", "rayo", "rombos", "trama",
    "bloque", "costados", "manga", "eje", "pulso", "circuito",
}


def kit_panels(u, y, pattern):
    """Return the amount of secondary fabric and fine trim in torso coordinates."""
    fold = np.tanh(u * 2) * 0.04
    chest = y + fold
    if pattern == "bastones":
        distance = abs((u + fold * chest + 0.25) % 0.51 - 0.255)
        return np.clip((0.105 - distance) * 35, 0, 1), np.clip((0.018 - abs(distance - 0.135)) * 42, 0, 1)
    if pattern == "bandas":
        distance = abs((chest + 0.04) % 0.19 - 0.095)
        return np.clip((0.038 - distance) * 120, 0, 1), np.clip((0.006 - abs(distance - 0.048)) * 130, 0, 1)
    if pattern == "diagonal":
        distance = abs(chest - 0.79 - u * 0.17)
        return np.clip((0.063 - distance) * 95, 0, 1), np.clip((0.009 - abs(distance - 0.076)) * 90, 0, 1)
    if pattern == "rayo":
        axis = chest - u * 0.26 + np.maximum(u - 0.05, 0) * 0.38
        return np.clip((0.072 - abs(axis - 0.81)) * 80, 0, 1), np.clip((0.009 - abs(axis - 0.70)) * 105, 0, 1)
    if pattern == "rombos":
        distance = abs((u + 0.21) % 0.42 - 0.21) / 0.21 + abs((chest % 0.22) - 0.11) / 0.11
        return np.clip((0.76 - distance) * 12, 0, 1) * 0.87, np.clip((0.07 - abs(distance - 0.89)) * 12, 0, 1) * 0.7
    if pattern == "trama":
        grain = (np.cos((u + chest * 2) * 34) * np.cos((u - chest * 2) * 34) + 1) / 2
        return grain ** 2 * (0.23 + 0.37 * np.clip((chest - 0.63) * 2.5, 0, 1)), grain ** 7 * 0.5
    if pattern == "bloque":
        distance = abs(chest - 0.77)
        return np.clip((0.072 - distance) * 95, 0, 1), np.clip((0.009 - abs(distance - 0.086)) * 95, 0, 1)
    if pattern == "costados":
        distance = abs(u) + (chest - 0.72) * 0.42
        return np.clip((distance - 0.62) * 40, 0, 1), np.clip((0.025 - abs(distance - 0.56)) * 35, 0, 1)
    if pattern == "manga":
        edge = abs(u) + (0.67 - chest) * 2
        return np.clip((edge - 0.76) * 28, 0, 1), np.clip((0.025 - abs(edge - 0.68)) * 38, 0, 1)
    if pattern == "eje":
        distance = abs(u + (chest - 0.71) * 0.24)
        return np.clip((0.22 - distance) * 40, 0, 1), np.clip((0.019 - abs(distance - 0.27)) * 46, 0, 1)
    if pattern == "pulso":
        axis = chest + abs(u) * 0.19
        outer = np.clip((0.046 - abs(axis - 0.79)) * 100, 0, 1)
        inner = np.clip((0.018 - abs(axis - 0.91)) * 105, 0, 1)
        return np.maximum(outer, inner), np.clip((0.008 - abs(axis - 0.86)) * 110, 0, 1)
    if pattern == "circuito":
        grid = abs((u + chest * 1.6) % 0.38 - 0.19)
        cross = abs((chest - u * 0.10) % 0.12 - 0.06)
        circuit = np.clip((0.035 - grid) * 22, 0, 1) * np.clip((cross - 0.018) * 40, 0, 1)
        return np.maximum(circuit, np.clip((chest - 0.83) * 3, 0, 0.65)), np.clip((0.009 - cross) * 70, 0, 1)
    raise ValueError(f"Unknown kit family: {pattern}")


def apply_kit(pixels, primary, secondary, pattern):
    rgb = pixels[:, :, :3].astype(np.float32)
    red, green, blue = np.moveaxis(rgb, -1, 0)
    chroma = green - np.maximum(red, blue)
    mask = np.clip((chroma - 5) / 25, 0, 1)[..., None]
    height, width = green.shape
    x, y = np.meshgrid(np.linspace(0, 1, width), np.linspace(0, 1, height))
    torso = np.take(TORSO_CENTERS, np.digitize(x, [0.364, 0.636]))
    u = (x - torso) / 0.17
    panel, pinstripe = kit_panels(u, y, pattern)
    main = np.array(ImageColor.getrgb(primary), dtype=np.float32)
    trim = np.maximum(ImageColor.getrgb(secondary), [20, 20, 24])
    fabric = main + (trim - main) * panel[..., None] * 0.94
    fabric += ((main + trim) / 2 + 18 - fabric) * pinstripe[..., None] * 0.57

    # Preserve the source's knit, seams and shadows in both color panels.
    detail = np.clip((green / 160) ** 0.83, 0.07, 1.48)[..., None]
    sheen = (np.exp(-(u * 2.6) ** 2) * 0.065 + 0.96)[..., None]
    cloth = fabric * detail * sheen + np.maximum(detail - 0.79, 0) * 31
    pixels[:, :, :3] = np.clip(rgb * (1 - mask) + cloth * mask, 0, 255).astype(np.uint8)


def stitch_badge(scene, badge, left, top, primary, width, height):
    """Give the small crest a thread edge and a contact shadow against the kit."""
    badge = badge.crop(badge.getbbox())
    badge.thumbnail((40, 43), Image.Resampling.LANCZOS)
    for x, y, angle in CHESTS:
        patch = badge.rotate(angle, resample=Image.Resampling.BICUBIC, expand=True)
        patch = Image.fromarray(np.pad(np.array(patch), ((5, 5), (5, 5), (0, 0))))
        alpha = patch.getchannel("A")
        point = (left + round(x * width) - patch.width // 2,
                 top + round(y * height) - patch.height // 2)
        shadow = Image.new("RGBA", patch.size, "#130e13")
        shadow.putalpha(alpha.filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1.5)).point(lambda a: a * 0.58))
        scene.alpha_composite(shadow, (point[0] + 1, point[1] + 2))
        edge = Image.new("RGBA", patch.size, ImageColor.getrgb(primary))
        edge.putalpha(alpha.filter(ImageFilter.MaxFilter(3)).point(lambda a: a * 0.76))
        scene.alpha_composite(edge, point)
        scene.alpha_composite(patch, point)


def render(base, trophy, badge, primary, secondary, pattern):
    pixels = np.array(base)
    apply_kit(pixels, primary, secondary, pattern)
    width = round(base.width * POSE_HEIGHT / base.height)
    figures = Image.fromarray(pixels).resize((width, POSE_HEIGHT), Image.Resampling.LANCZOS)
    scene = Image.new("RGBA", SIZE)
    offset = (SIZE[0] - figures.width) // 2
    top = SIZE[1] - figures.height
    # The transparent notch and both finger silhouettes were authored in the pose.
    # Register the original V03 beneath those fingers, at the base support height.
    trophy_position = ((SIZE[0] - trophy.width) // 2, top + 247 - trophy.height)
    scene.alpha_composite(trophy, trophy_position)
    # Keep the thumb silhouette above the gold. A small shadow from the fingers
    # falls onto the plinth and the lower cup where the silhouettes meet.
    local = (trophy_position[0] - offset, trophy_position[1] - top)
    held = figures.getchannel("A").crop((*local, local[0] + trophy.width, local[1] + trophy.height))
    shade = held.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(2.1))
    alpha = np.array(trophy.getchannel("A"), dtype=np.float32) / 255
    contact = Image.new("RGBA", trophy.size, "#261610")
    contact.putalpha(Image.fromarray((np.array(shade) * alpha * 0.58).astype(np.uint8)))
    scene.alpha_composite(contact, trophy_position)
    scene.alpha_composite(figures, (offset, top))
    if badge:
        stitch_badge(scene, badge, offset, top, primary, figures.width, figures.height)
    return scene


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ids", nargs="*", help="Crest IDs to regenerate. Omit to build all variants.")
    parser.add_argument("--output", type=Path, default=ART / "celebrations", help="Write a prototype outside the library.")
    args = parser.parse_args()
    root_colors = ROOT / "src/lib/champion-crest-colors.json"
    colors = json.loads(root_colors.read_text(encoding="utf-8"))
    designs = json.loads((ROOT / "src/lib/champion-kit-designs.json").read_text(encoding="utf-8-sig"))
    catalog = json.loads((CRESTS / "catalogo.json").read_text(encoding="utf-8"))["escudos"]
    ids = {entry["id"] for entry in catalog}
    if ids != set(colors) or len(ids) != len(catalog):
        parser.error("Catalog IDs and palettes must match exactly")
    if set(designs) != ids or not set(designs.values()) <= KIT_FAMILIES:
        parser.error("Assign every crest to a supported kit family")
    if set(args.ids) - (ids | {"default"}):
        parser.error("Unknown crest ID")
    with Image.open(ART / "players-v3.png") as source:
        base = source.convert("RGBA")
    with Image.open(ROOT / "public/graficas/trofeo-v03-celebracion.png") as source:
        trophy = source.convert("RGBA")
    trophy.thumbnail((145, 244), Image.Resampling.LANCZOS)

    dest = args.output
    dest.mkdir(parents=True, exist_ok=True)
    saved = 0
    if not args.ids or "default" in args.ids:
        render(base, trophy, None, "#a7ceff", "#233854", "costados").save(dest / "default.png", optimize=True)
        saved += 1
    for item in catalog:
        crest_id = item["id"]
        if args.ids and crest_id not in args.ids:
            continue
        with Image.open(CRESTS / item["file"]) as source:
            badge = source.convert("RGBA")
        color_main, color_trim = colors[crest_id]
        visual = render(base, trophy, badge, color_main, color_trim, designs[crest_id])
        visual.save(dest / (crest_id + ".png"), optimize=True)
        saved += 1
    print(f"Exported {saved} transparent 948 x 532 PNGs")


if __name__ == "__main__":
    main()
