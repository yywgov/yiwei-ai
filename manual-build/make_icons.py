#!/usr/bin/env python3
"""Regenerate all 一维AI app icons from the hand-drawn vector spec.

Direction (DESIGN.md §1, recommended ②): two staggered account cards.
  - canvas 1024x1024, opaque background 景泰蓝 #1C5A8C
  - back card: 月白 #D6ECF0, front card: 景泰蓝 #1C5A8C with 鎏金 #C99A3C outline
  - one hook: a gold "一" bar on the front card (the "一" of 一维 = switch)
  - no person, no text, no emoji, no bright-blue #1556E8 / #0047FF anywhere

Also renders the other two directions as 1024 options for the user to pick:
  ① seal: 釉蓝方章 + gold border + gold 一
  ③ ring: quota ring with a gap, gold 一 in the centre

Everything is drawn with Pillow at 4x supersampling (no AI image gen, no
recolour of the old icon). SVGs with identical geometry are written next to
the PNGs as the vector source of truth.
"""
import os
from PIL import Image, ImageDraw, ImageFilter

APP = os.path.expanduser("~/workspace/goals/ai/yiwei-ai-app")
OUT_OPTS = os.path.expanduser("~/workspace/goals/ai/files/icon-options")
os.makedirs(OUT_OPTS, exist_ok=True)

BLUE = (0x1C, 0x5A, 0x8C)      # 景泰蓝
BLUE_DEEP = (0x14, 0x45, 0x6E)  # 深景泰蓝 (shade, only for option 1 seal)
MOON = (0xD6, 0xEC, 0xF0)      # 月白
GOLD = (0xC9, 0x9A, 0x3C)      # 鎏金
INK = (0x0F, 0x2A, 0x44)       # 墨色 (DESIGN.md text colour)
SHADOW = (10, 31, 51, 110)

SS = 4  # supersample factor


def rr(draw, box, radius, **kw):
    draw.rounded_rectangle(box, radius=radius, **kw)


def draw_cards_1024(scale=1.0):
    """Master direction 2 at 1024*scale. Returns RGBA image."""
    S = 1024 * scale
    big = Image.new("RGBA", (int(S * SS), int(S * SS)), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    u = SS * scale  # unit: 1 design px in big pixels

    def B(x):  # design coords -> big pixels
        return x * u

    # opaque background
    d.rectangle([0, 0, big.width, big.height], fill=BLUE + (255,))
    # soft shadows behind the cards
    sh = Image.new("RGBA", big.size, (0, 0, 0, 0))
    ds = ImageDraw.Draw(sh)
    ds.rounded_rectangle([B(176), B(196), B(796), B(616)], radius=B(72), fill=SHADOW)
    ds.rounded_rectangle([B(228), B(448), B(848), B(868)], radius=B(72), fill=SHADOW)
    sh = sh.filter(ImageFilter.GaussianBlur(B(18)))
    big.alpha_composite(sh)
    d = ImageDraw.Draw(big)
    # back card: moon white
    rr(d, [B(176), B(176), B(796), B(596)], B(72), fill=MOON + (255,))
    # front card: cloisonne blue, gold outline (the outline is what separates
    # the front card from the same-colour background)
    rr(d, [B(228), B(428), B(848), B(848)], B(72), fill=BLUE + (255,),
       outline=GOLD + (255,), width=max(2, int(B(12))))
    # gold "一" bar, centred on the front card (centre 538, 638)
    rr(d, [B(406), B(620), B(670), B(656)], B(18), fill=GOLD + (255,))
    return big.resize((int(S), int(S)), Image.LANCZOS)


def draw_seal_1024():
    S = 1024
    big = Image.new("RGBA", (S * SS, S * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    u = SS
    d.rectangle([0, 0, big.width, big.height], fill=BLUE + (255,))
    sh = Image.new("RGBA", big.size, (0, 0, 0, 0))
    ds = ImageDraw.Draw(sh)
    ds.rounded_rectangle([232 * u, 252 * u, 792 * u, 812 * u], radius=72 * u, fill=SHADOW)
    sh = sh.filter(ImageFilter.GaussianBlur(18 * u))
    big.alpha_composite(sh)
    d = ImageDraw.Draw(big)
    rr(d, [232 * u, 232 * u, 792 * u, 792 * u], 72 * u, fill=BLUE_DEEP + (255,),
       outline=GOLD + (255,), width=14 * u)
    rr(d, [372 * u, 494 * u, 652 * u, 530 * u], 18 * u, fill=GOLD + (255,))
    return big.resize((S, S), Image.LANCZOS)


def draw_ring_1024():
    S = 1024
    big = Image.new("RGBA", (S * SS, S * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    u = SS
    d.rectangle([0, 0, big.width, big.height], fill=BLUE + (255,))
    cx, cy, r, w = 512 * u, 512 * u, 250 * u, 44 * u
    # track: moon-white full ring
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=MOON + (255,), width=w)
    # arc: gold 270 degrees, gap at top-right (from 45deg going clockwise 270deg)
    d.arc([cx - r, cy - r, cx + r, cy + r], start=45, end=45 + 270,
          fill=GOLD + (255,), width=w)
    # gold "一" in the centre
    rr(d, [382 * u, 494 * u, 642 * u, 530 * u], 18 * u, fill=GOLD + (255,))
    return big.resize((S, S), Image.LANCZOS)


def draw_foreground(size):
    """Adaptive-icon foreground, transparent bg, 108dp geometry scaled to `size` px."""
    S = size
    big = Image.new("RGBA", (S * SS, S * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(big)
    k = S * SS / 108.0  # px per dp in big image
    # back card (18.6, 18.6, 65.4 x 44.3 dp)
    rr(d, [18.6 * k, 18.6 * k, 84.0 * k, 62.9 * k], 7.6 * k, fill=MOON + (255,))
    # front card (24.0, 45.1, 65.4 x 44.3 dp) with gold outline
    rr(d, [24.0 * k, 45.1 * k, 89.4 * k, 89.4 * k], 7.6 * k, fill=BLUE + (255,),
       outline=GOLD + (255,), width=max(2, int(1.3 * k)))
    # gold "一" (42.8, 65.4, 27.8 x 3.8 dp)
    rr(d, [42.8 * k, 65.4 * k, 70.6 * k, 69.2 * k], 1.9 * k, fill=GOLD + (255,))
    return big.resize((S, S), Image.LANCZOS)


def circle_mask(im):
    m = Image.new("L", im.size, 0)
    d = ImageDraw.Draw(m)
    d.ellipse([0, 0, im.width, im.height], fill=255)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im, (0, 0), m)
    return out


SVG_MAIN = """<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" fill="#1C5A8C"/>
  <rect x="176" y="196" width="620" height="420" rx="72" fill="#0A1F33" opacity="0.35"/>
  <rect x="228" y="448" width="620" height="420" rx="72" fill="#0A1F33" opacity="0.35"/>
  <rect x="176" y="176" width="620" height="420" rx="72" fill="#D6ECF0"/>
  <rect x="228" y="428" width="620" height="420" rx="72" fill="#1C5A8C" stroke="#C99A3C" stroke-width="12"/>
  <rect x="406" y="620" width="264" height="36" rx="18" fill="#C99A3C"/>
</svg>
"""

SVG_FG = """<svg xmlns="http://www.w3.org/2000/svg" width="108" height="108" viewBox="0 0 108 108">
  <rect x="18.6" y="18.6" width="65.4" height="44.3" rx="7.6" fill="#D6ECF0"/>
  <rect x="24" y="45.1" width="65.4" height="44.3" rx="7.6" fill="#1C5A8C" stroke="#C99A3C" stroke-width="1.3"/>
  <rect x="42.8" y="65.4" width="27.8" height="3.8" rx="1.9" fill="#C99A3C"/>
</svg>
"""

SVG_SEAL = """<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" fill="#1C5A8C"/>
  <rect x="232" y="232" width="560" height="560" rx="72" fill="#14456E" stroke="#C99A3C" stroke-width="14"/>
  <rect x="372" y="494" width="280" height="36" rx="18" fill="#C99A3C"/>
</svg>
"""

SVG_RING = """<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect width="1024" height="1024" fill="#1C5A8C"/>
  <circle cx="512" cy="512" r="250" fill="none" stroke="#D6ECF0" stroke-width="44"/>
  <path d="M 688.8 335.2 A 250 250 0 1 1 335.2 688.8" fill="none" stroke="#C99A3C" stroke-width="44"/>
  <rect x="382" y="494" width="260" height="36" rx="18" fill="#C99A3C"/>
</svg>
"""


def save(im, path):
    im.save(path, "PNG")
    print("wrote", path, im.size)


def main():
    master = draw_cards_1024()
    # --- options (user picks; 2 is the default) ---
    save(master, os.path.join(OUT_OPTS, "option-2-cards-1024.png"))
    save(draw_seal_1024(), os.path.join(OUT_OPTS, "option-1-seal-1024.png"))
    save(draw_ring_1024(), os.path.join(OUT_OPTS, "option-3-ring-1024.png"))
    for name, svg in [("option-2-cards.svg", SVG_MAIN),
                      ("option-1-seal.svg", SVG_SEAL),
                      ("option-3-ring.svg", SVG_RING)]:
        p = os.path.join(OUT_OPTS, name)
        with open(p, "w") as f:
            f.write(svg)
        print("wrote", p)

    # --- app logo (favicon + tauri icon source) ---
    with open(os.path.join(APP, "public/logos/app-logo.svg"), "w") as f:
        f.write(SVG_MAIN)
    with open(os.path.join(APP, "src-tauri/icons/android-foreground.svg"), "w") as f:
        f.write(SVG_FG)

    # --- square icons from the 1024 master ---
    icons = os.path.join(APP, "src-tauri/icons")
    square = {
        "icon.png": 512,
        "128x128.png": 128,
        "128x128@2x.png": 256,
        "64x64.png": 64,
        "32x32.png": 32,
        "Square107x107Logo.png": 107,
        "Square142x142Logo.png": 142,
        "Square150x150Logo.png": 150,
        "Square284x284Logo.png": 284,
        "Square30x30Logo.png": 30,
        "Square310x310Logo.png": 310,
        "Square44x44Logo.png": 44,
        "Square71x71Logo.png": 71,
        "Square89x89Logo.png": 89,
        "StoreLogo.png": 50,
    }
    for name, size in square.items():
        save(master.resize((size, size), Image.LANCZOS),
             os.path.join(icons, name))

    # --- android mipmap (legacy + adaptive) ---
    densities = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
    fg_sizes = {"mdpi": 108, "hdpi": 162, "xhdpi": 216, "xxhdpi": 324, "xxxhdpi": 432}
    for dens, size in densities.items():
        base = os.path.join(icons, "android", f"mipmap-{dens}")
        gen = os.path.join(APP, "src-tauri/gen/android/app/src/main/res",
                           f"mipmap-{dens}")
        launcher = master.resize((size, size), Image.LANCZOS)
        rounded = circle_mask(launcher)
        fg = draw_foreground(fg_sizes[dens])
        for dest in (base, gen):
            save(launcher, os.path.join(dest, "ic_launcher.png"))
            save(rounded, os.path.join(dest, "ic_launcher_round.png"))
            save(fg, os.path.join(dest, "ic_launcher_foreground.png"))

    # --- background colour: cloisonne blue ---
    bg_xml = ('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n'
              '  <color name="ic_launcher_background">#1C5A8C</color>\n</resources>\n')
    for p in [os.path.join(icons, "android/values/ic_launcher_background.xml"),
              os.path.join(APP, "src-tauri/gen/android/app/src/main/res/values/ic_launcher_background.xml")]:
        with open(p, "w") as f:
            f.write(bg_xml)
        print("wrote", p)

    # --- icon.json ---
    with open(os.path.join(icons, "icon.json"), "w") as f:
        f.write('{\n  "default": "../../public/logos/app-logo.svg",\n'
                '  "bg_color": "#1C5A8C",\n  "android_fg": "android-foreground.svg"\n}\n')

    # --- verification: no old blue/teal/person colours anywhere ---
    bad = {(0x15, 0x56, 0xE8), (0x00, 0x47, 0xFF), (0x65, 0xDE, 0xD0)}
    px = set(master.convert("RGB").resize((64, 64)).getdata())
    assert not (px & bad), f"old colours still present: {px & bad}"
    assert master.convert("RGB").getpixel((5, 5)) == BLUE, "master corner must be opaque #1C5A8C"
    assert master.mode == "RGBA"
    gold = sum(1 for p in master.convert("RGB").getdata() if p == GOLD)
    assert gold > 1000, "gold 一 bar missing"
    print("verify OK: no #1556E8/#0047FF/#65DED0, corner=#1C5A8C opaque, gold pixels:", gold)


if __name__ == "__main__":
    main()
