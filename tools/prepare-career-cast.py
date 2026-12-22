"""Build the transparent career atlas from the four lossless paintings (offline: Pillow + NumPy)."""

from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "art-source" / "v22-careers"
ATLAS = ROOT / "public" / "assets" / "characters" / "careers.png"
WIDTH, HEIGHT = 152, 128
# Each painting has two rows of five, in CAST column order. Gaps differ between poses.
SHEETS = {
    "idle": ((373, 781, 1162, 1580), (369, 758, 1177, 1567)),
    "cast": ((401, 796, 1183, 1636), (395, 774, 1174, 1553)),
    "win": ((397, 795, 1168, 1588), (374, 783, 1202, 1566)),
    "loss": ((377, 785, 1168, 1589), (378, 768, 1194, 1561)),
}


def cutouts(pose, gaps):
    with Image.open(SOURCE / f"{pose}.webp") as image:
        if image.size != (1983, 793):
            raise ValueError(f"Check cut lines for {pose}: {image.size}")
        rgb = np.array(image.convert("RGB"), dtype=np.int16)
        if "A" in image.getbands():
            opaque = np.asarray(image.getchannel("A")) > 145
        else:
            red, green, blue = rgb.transpose(2, 0, 1)
            other = np.maximum(red, blue)
            opaque = (green - other < 55) & ((green < 150) | (other > 115))
            rgb[:, :, 1] = np.minimum(green, other + 15)
    sheet = Image.fromarray(rgb.astype("uint8"))
    alpha = Image.fromarray(opaque.astype("uint8") * 255).filter(ImageFilter.MedianFilter(3))
    sheet.putalpha(alpha)
    for row, (top, bottom) in enumerate(((0, 386), (386, sheet.height))):
        edges = (0, *gaps[row], sheet.width)
        for col, (left, right) in enumerate(zip(edges, edges[1:])):
            tile = sheet.crop((left, top, right, bottom))
            # The Twin's hand reaches above the Reader's shoulder, beyond a straight cut.
            if pose == "cast" and row == 0 and col == 3:
                tile.paste((0, 0, 0, 0), (1593 - left, 252, tile.width, tile.height))
            if pose == "cast" and row == 0 and col == 4:
                tile = sheet.crop((1593, top, right, bottom))
                tile.paste((0, 0, 0, 0), (0, 0, left - 1593, 252))
            yield tile.crop(tile.getbbox())


def build():
    atlas = Image.new("RGBA", (10 * WIDTH, len(SHEETS) * HEIGHT))
    for row, (pose, gaps) in enumerate(SHEETS.items()):
        for col, image in enumerate(cutouts(pose, gaps)):
            height = HEIGHT - (9 if pose == "loss" else 2)
            scale = min((WIDTH - 4) / image.width, height / image.height)
            size = round(scale * image.width), round(scale * image.height)
            tile = image.resize(size, Image.Resampling.LANCZOS)
            alpha = tile.getchannel("A").point(lambda a: 255 if a > 117 else 0)
            tile = tile.convert("RGB").filter(ImageFilter.UnsharpMask(radius=0.85, percent=80, threshold=5))
            tile.putalpha(alpha)
            atlas.alpha_composite(tile, (col * WIDTH + (WIDTH - tile.width) // 2, (row + 1) * HEIGHT - tile.height))

    alpha = atlas.getchannel("A")
    indexed = atlas.convert("RGB").quantize(colors=255, dither=Image.Dither.NONE)
    # The transparent index must have its own palette entry, or PNG readers draw black boxes.
    indexed.putpalette(indexed.getpalette() + [0, 0, 0])
    indexed.paste(255, mask=alpha.point(lambda a: 255 - a))
    indexed.save(ATLAS, transparency=255, optimize=True)
    with Image.open(ATLAS) as saved:
        if saved.convert("RGBA").getchannel("A").tobytes() != alpha.tobytes():
            raise ValueError("Atlas transparency lost on export")
    print(f"Saved {ATLAS.name}: {atlas.width} x {atlas.height}, {ATLAS.stat().st_size:,} bytes")


if __name__ == "__main__":
    build()
