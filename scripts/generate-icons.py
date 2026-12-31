#!/usr/bin/env python3
"""Génère les icônes PNG PWA (standard, maskable, Apple Touch et badge) en haute résolution avec supersampling 4x."""

import os
from pathlib import Path
from PIL import Image, ImageDraw

OUT_DIR = Path(__file__).resolve().parent.parent / "assets" / "icons"
OUT_DIR.mkdir(parents=True, exist_ok=True)

NAVY_DARK = (11, 31, 58, 255)      # #0B1F3A
NAVY_LIGHT = (20, 51, 91, 255)     # #14335B
WHITE = (255, 255, 255, 255)
TURQUOISE = (20, 184, 166, 255)    # #14B8A6
TURQUOISE_LIGHT = (45, 212, 191, 255)  # #2DD4BF


def draw_gradient_bg(size: int, rounded: bool = True) -> Image.Image:
    """Crée un fond dégradé Navy diagonal."""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / max(1, 2 * (size - 1))
            r = int(NAVY_DARK[0] * (1 - t) + NAVY_LIGHT[0] * t)
            g = int(NAVY_DARK[1] * (1 - t) + NAVY_LIGHT[1] * t)
            b = int(NAVY_DARK[2] * (1 - t) + NAVY_LIGHT[2] * t)
            px[x, y] = (r, g, b, 255)

    if rounded:
        mask = Image.new("L", (size, size), 0)
        md = ImageDraw.Draw(mask)
        radius = int(size * 0.22)
        md.rounded_rectangle([0, 0, size - 1, size - 1], radius=radius, fill=255)
        out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        out.paste(img, (0, 0), mask)
        return out
    return img


def draw_emblem(size: int, maskable: bool = False) -> Image.Image:
    """Dessine l'emblème calendrier + coche turquoise avec supersampling 4x."""
    ss = 4
    canvas_size = size * ss
    img = draw_gradient_bg(canvas_size, rounded=not maskable)
    draw = ImageDraw.Draw(img)

    # Échelle adaptée à la zone de sécurité maskable (80%)
    scale = 0.72 if maskable else 0.88
    cx = canvas_size / 2
    cy = canvas_size / 2
    unit = (canvas_size / 64.0) * scale

    def pt(x, y):
        return (cx + (x - 32) * unit, cy + (y - 32) * unit)

    # Subtil halo turquoise en haut à droite
    halo_r = int(20 * unit)
    hx, hy = pt(50, 14)
    overlay = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    od.ellipse([hx - halo_r, hy - halo_r, hx + halo_r, hy + halo_r], fill=(45, 212, 191, 24))
    img = Image.alpha_composite(img, overlay)
    draw = ImageDraw.Draw(img)

    # Corps du calendrier
    cal_x0, cal_y0 = pt(13.5, 17.5)
    cal_x1, cal_y1 = pt(50.5, 50.5)
    stroke_w = max(2, int(3.4 * unit))
    cal_radius = max(4, int(6.2 * unit))
    draw.rounded_rectangle(
        [cal_x0, cal_y0, cal_x1, cal_y1],
        radius=cal_radius,
        outline=WHITE,
        width=stroke_w,
    )

    # Barre supérieure du calendrier
    line_y = pt(0, 27.5)[1]
    draw.line([cal_x0 + stroke_w * 0.4, line_y, cal_x1 - stroke_w * 0.4, line_y], fill=WHITE, width=stroke_w)

    # Deux anneaux turquoise
    for rx in (21.5, 38.5):
        p0 = pt(rx, 11.5)
        p1 = pt(rx + 4.4, 21.5)
        draw.rounded_rectangle([p0[0], p0[1], p1[0], p1[1]], radius=int(2.2 * unit), fill=TURQUOISE_LIGHT)

    # Coche turquoise épaisse arrondie
    check_w = max(2, int(4.4 * unit))
    p1 = pt(23.5, 38.5)
    p2 = pt(29.5, 44.2)
    p3 = pt(41.2, 32.5)
    draw.line([p1, p2], fill=TURQUOISE_LIGHT, width=check_w)
    draw.line([p2, p3], fill=TURQUOISE_LIGHT, width=check_w)
    for p in (p1, p2, p3):
        r = check_w / 2
        draw.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=TURQUOISE_LIGHT)

    # Si maskable, remplit tout le carré sans transparence de coin
    if maskable:
        bg = Image.new("RGBA", (canvas_size, canvas_size), NAVY_DARK)
        img = Image.alpha_composite(bg, img)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def draw_badge(size: int) -> Image.Image:
    """Badge monochrome blanc transparent pour les notifications push Android."""
    ss = 4
    canvas_size = size * ss
    img = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    unit = canvas_size / 64.0
    stroke_w = max(2, int(4.5 * unit))

    draw.rounded_rectangle(
        [10 * unit, 14 * unit, 54 * unit, 52 * unit],
        radius=int(8 * unit),
        outline=WHITE,
        width=stroke_w,
    )
    draw.line([10 * unit, 26 * unit, 54 * unit, 26 * unit], fill=WHITE, width=stroke_w)
    for rx in (20, 40):
        draw.rounded_rectangle([rx * unit, 8 * unit, (rx + 5) * unit, 20 * unit], radius=int(2.5 * unit), fill=WHITE)
    pts = [(22 * unit, 39 * unit), (29 * unit, 46 * unit), (43 * unit, 32 * unit)]
    cw = max(2, int(5 * unit))
    draw.line([pts[0], pts[1]], fill=WHITE, width=cw)
    draw.line([pts[1], pts[2]], fill=WHITE, width=cw)
    for p in pts:
        r = cw / 2
        draw.ellipse([p[0] - r, p[1] - r, p[0] + r, p[1] + r], fill=WHITE)

    return img.resize((size, size), Image.Resampling.LANCZOS)


def main():
    sizes = [72, 96, 128, 144, 152, 180, 192, 512]
    for s in sizes:
        img = draw_emblem(s, maskable=False)
        out = OUT_DIR / f"icon-{s}.png"
        # Apple Touch Icon prefers opaque RGB background
        if s == 180:
            bg = Image.new("RGB", (s, s), NAVY_DARK[:3])
            bg.paste(img, (0, 0), img)
            bg.save(out, "PNG", optimize=True)
        else:
            img.save(out, "PNG", optimize=True)
        print(f"Created {out.name}")

    for s in (192, 512):
        img = draw_emblem(s, maskable=True).convert("RGB")
        out = OUT_DIR / f"icon-maskable-{s}.png"
        img.save(out, "PNG", optimize=True)
        print(f"Created {out.name}")

    badge = draw_badge(72)
    badge_out = OUT_DIR / "badge-72.png"
    badge.save(badge_out, "PNG", optimize=True)
    print(f"Created {badge_out.name}")


if __name__ == "__main__":
    main()
