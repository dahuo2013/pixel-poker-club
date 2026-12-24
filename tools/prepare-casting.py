"""Prepare the rainy-night cast, review sheets and archived pickers (Pillow + NumPy)."""

import argparse
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "art-source" / "v28-casting"
ARCHIVE = ROOT / "public" / "archive"
OUTPUT = ARCHIVE / "v28"
REGULAR_CELL = (380, 320)


def cutouts(path, columns=4):
    with Image.open(path) as image:
        if image.mode != "RGBA" or image.size not in ((1774, 887), (1933, 814), (1536, 1024)):
            raise ValueError(f"Unexpected casting sheet: {path}")
        alpha = image.getchannel("A").filter(ImageFilter.MedianFilter(3)).point(lambda a: 255 if a > 145 else 0)
        image.putalpha(alpha)
        middle = image.height // 2
        for top, bottom in ((0, middle), (middle, image.height)):
            strip = image.crop((0, top, image.width, bottom))
            # The painters vary in spacing, notably at the watch and the boxing gloves.
            empty = np.flatnonzero(~np.asarray(strip.getchannel("A")).any(axis=0))
            edges = [0]
            for boundary in range(1, columns):
                gap = empty[abs(empty - image.width * boundary / columns) < 54]
                if not len(gap):
                    raise ValueError(f"No clear gap at {path.name}: {top}, {boundary}")
                edges.append(int(gap[len(gap) // 2]))
            edges.append(image.width)
            for left, right in zip(edges, edges[1:]):
                cut = strip.crop((left, 0, right, strip.height))
                box = cut.getbbox()
                if not box or box[1] == 0 or box[3] == strip.height:
                    raise ValueError(f"Check portrait boundaries in {path.name}: {left}, {top}")
                yield cut.crop(box)


def place(sheet, cut, index, cell):
    width, height = cell
    row, col = divmod(index, sheet.width // width)
    cut.thumbnail((width - 12, height - 6), Image.Resampling.LANCZOS)
    mask = cut.getchannel("A").point(lambda a: 255 if a > 115 else 0)
    portrait = cut.convert("RGB").filter(ImageFilter.UnsharpMask(radius=.85, percent=55, threshold=4))
    portrait.putalpha(mask)
    pos = col * width + (width - cut.width) // 2, (row + 1) * height - cut.height
    sheet.alpha_composite(portrait, pos)


def save_sheet(sheet, path):
    indexed = sheet.convert("RGB").quantize(colors=255, dither=Image.Dither.NONE)
    indexed.putpalette(indexed.getpalette() + [0, 0, 0])
    indexed.paste(255, mask=sheet.getchannel("A").point(lambda a: 255 - a))
    indexed.save(path, transparency=255, optimize=True)
    with Image.open(path) as saved:
        if saved.convert("RGBA").getchannel("A").tobytes() != sheet.getchannel("A").tobytes():
            raise ValueError(f"Lost transparency in {path.name}")
    print(f"{path.name}: {path.stat().st_size:,} bytes")


def regular_sheet(path, portraits, columns):
    width, height = REGULAR_CELL
    rows, extra = divmod(len(portraits), columns)
    if extra:
        raise ValueError(f"Incomplete row in {path.name}")
    sheet = Image.new("RGBA", (columns * width, rows * height))
    for index, cut in enumerate(portraits):
        place(sheet, cut, index, REGULAR_CELL)
    save_sheet(sheet, path)


def build_reactions(output, pair):
    source = ROOT / "art-source" / "v31-rain"
    middle = list(cutouts(source / "guests-3-6.webp"))
    last = list(cutouts(source / "guests-7-9.webp", 3))
    catalog = json.loads((ROOT / "shared" / "catalog.json").read_text(encoding="utf-8"))
    count = len(catalog["CHARACTERS"])
    if count != 9 or catalog["AVATAR_LIMITS"]["character"] != count + 1:
        raise ValueError("Expected nine rainy-night guests and one custom slot")
    w, h = REGULAR_CELL
    sheet = Image.new("RGBA", (w * count, h * 3))
    with Image.open(output / "rain.png") as rain:
        for i in range(count):
            x, y = i % 3 * w, i // 3 * h
            sheet.paste(rain.crop((x, y, x + w, y + h)).convert("RGBA"), (i * w, 0))
    for row in range(2):
        faces = pair[row:4:2] + middle[row*4:row*4+4] + last[row*3:row*3+3]
        for index, cut in enumerate(faces):
            place(sheet, cut, count * (row + 1) + index, REGULAR_CELL)
    for suffix, size in (("", (152, 128)), ("-small", (76, 64))):
        scaled = sheet.resize((size[0] * count, size[1] * 3), Image.Resampling.LANCZOS)
        alpha = scaled.getchannel("A").point(lambda a: 255 if a > 115 else 0)
        art = scaled.convert("RGB").filter(ImageFilter.UnsharpMask(radius=.85, percent=75, threshold=4))
        art.putalpha(alpha)
        art.save(output / f"reactions{suffix}.png", optimize=True)

    # Keep J/Q/K without making every player download the retired portrait atlas.
    base = output.parent
    meta = json.loads((base / "characters.json").read_text(encoding="utf-8"))
    courts = Image.new("RGBA", (59 * 3, 75))
    with Image.open(base / meta["image"]) as original:
        for i, rank in enumerate("JQK"):
            x, y, w, h = meta["courts"][rank][:4]
            courts.paste(original.crop((x, y, x+w, y+h)), (i * 59, 75-h))
    courts.save(base / "courts.png", optimize=True)


def build_regulars(archive=False):
    source = ROOT / "art-source" / "v29-regulars"
    output = ARCHIVE / "v29" if archive else ROOT / "public" / "assets" / "characters" / "regulars"
    output.mkdir(exist_ok=True)
    rows = []
    if not archive:
        # Each new row is one guest in A–D order, except the two win/loss pairs above GTO.
        new = ROOT / "art-source" / "v30-regulars"
        for pair in ("perfumer-cuber", "sugar-watch", "climbing-neon"):
            cuts = list(cutouts(new / f"{pair}.webp"))
            rows.extend((cuts[:4], cuts[4:]))
        poses = list(cutouts(new / "reactions-gto.webp"))
        rows.append(poses[4:])
    for i, name in enumerate(("rain", "bay", "jazz", "street")):
        cast = list(cutouts(source / f"{name}.webp"))
        if not archive:
            cast = cast[:2] + [row[i] for row in rows]
        regular_sheet(output / f"{name}.png", cast, 4 if archive else 3)
    if not archive:
        build_reactions(output, poses[:4])


def build():
    html = (ARCHIVE / "casting-v28.html").read_text(encoding="utf-8")
    data = json.loads(re.search(r'<script id="casting-skins" type="application/json">(.*?)</script>', html, re.S)[1])
    width, height = data["cell"]["width"], data["cell"]["height"]
    roles = [role["id"] for role in data["roles"]]
    sheets = {role: Image.new("RGBA", (4 * width, 2 * height)) for role in roles}
    series = data["series"]
    if len(sheets) != 8 or len({role["prefix"] for role in data["roles"]}) != 8:
        raise ValueError("Expected eight distinct roles and selection prefixes")
    if len({s["id"] for s in series}) != 8 or sorted(s["number"] for s in series) != list(range(1, 9)):
        raise ValueError("Expected eight distinct series numbered 1-8")
    for theme in series:
        if set(theme["skins"]) != set(roles):
            raise ValueError(f"Missing skin names for {theme['id']}")
        for role, cut in zip(roles, cutouts(SOURCE / f"{theme['id']}.webp"), strict=True):
            place(sheets[role], cut, theme["number"] - 1, (width, height))

    OUTPUT.mkdir(exist_ok=True)
    for role, sheet in sheets.items():
        save_sheet(sheet, OUTPUT / f"{role}.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--regulars", action="store_true", help="Build the nine regulars, review sets and live reactions")
    group.add_argument("--v29", action="store_true", help="Rebuild the archived eight-guest sets")
    args = parser.parse_args()
    if args.regulars or args.v29:
        build_regulars(archive=args.v29)
    else:
        build()
