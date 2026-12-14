"""Burst app icon generator — Netting ecosystem icon spec (rev 3).
Three spindle streaks on the TL->BR diagonal: solid white core, speckled rim and halo, dotted tails, loose diagonal spray.
"""
import math, os, random, subprocess, sys
from PIL import Image

GROUND = "#8F8793"
MARK = "#F3F2EF"
MONO = "#000000"

# per-grid parameters (each grid drawn on its own, not downscaled)
# centers along diagonal (0-1), half-length / half-width in grid px, tail pixels, edge prob
GRIDS = {
    128: dict(centers=(0.22, 0.50, 0.78), L=15.5, W=6.8, tail=3, edge=0.55, p=1.7),
    48:  dict(centers=(0.22, 0.50, 0.78), L=6.0,  W=2.7, tail=1, edge=0.5,  p=1.6),
    32:  dict(centers=(0.22, 0.50, 0.78), L=4.2,  W=1.9, tail=1, edge=0.45, p=1.5),
    16:  dict(centers=(0.22, 0.50, 0.78), L=2.3,  W=1.1, tail=0, edge=0.0, p=1.3),
}

SPECKLE = {  # halo: speckle reach beyond spindle edge (px); spray: loose speckle along diagonal
    128: dict(halo=6.0, halo_p=0.8, spray=0.30, spray_w=30.0, tail=6, line=0.9, line_w=2.6, field=0.07),
    48:  dict(halo=2.0, halo_p=0.6, spray=0.18, spray_w=10.0, tail=2, line=0.85, line_w=1.0, field=0.04),
    32:  dict(halo=1.2, halo_p=0.5, spray=0.12, spray_w=6.0,  tail=1, line=0.8, line_w=0.75, field=0.02),
    16:  dict(halo=0.0, halo_p=0.0, spray=0.0,  spray_w=1.0,  tail=0, line=0.9, line_w=0.75, field=0.0),
}

def build(n, seed=7):
    g, sp = GRIDS[n], SPECKLE[n]
    rnd = random.Random(seed * 1000 + n)
    s = 1 / math.sqrt(2)
    px = set()
    for y in range(n):
        for x in range(n):
            p = 0.0
            for c in g["centers"]:
                dx, dy = x + 0.5 - c * n, y + 0.5 - c * n
                u, v = (dx + dy) * s, abs(dx - dy) * s
                au = abs(u)
                half = g["W"] * (1 - (au / g["L"]) ** g["p"]) if au < g["L"] else 0.0
                if half > 0:
                    if v <= half * 0.72:
                        p = 1.0                       # solid core
                    elif v <= half:
                        p = max(p, 0.85)              # speckled rim
                    elif sp["halo"] > 0 and v <= half + sp["halo"]:
                        t = 1 - (v - half) / sp["halo"]
                        p = max(p, sp["halo_p"] * t ** 1.6)
                # dotted tails off each tip, thinning out
                if sp["tail"] and g["L"] <= au < g["L"] + sp["tail"] and v < 1.0:
                    p = max(p, 0.8 * (1 - (au - g["L"]) / sp["tail"]))
            v0 = abs((x + 0.5) - (y + 0.5)) * s
            # burst line: dense band along the full diagonal
            if v0 < sp["line_w"]:
                p = max(p, sp["line"] * (1 - 0.5 * v0 / sp["line_w"]))
            # spray thickening toward the diagonal
            if sp["spray"]:
                p = max(p, sp["spray"] * max(0.0, 1 - v0 / sp["spray_w"]) ** 1.5)
            # light speckle field over the whole tile
            p = max(p, sp["field"])
            if p >= 1.0 or rnd.random() < p:
                px.add((x, y))
    return px

def runs(pixels, n):
    d = []
    for y in range(n):
        x = 0
        while x < n:
            if (x, y) in pixels:
                s = x
                while x < n and (x, y) in pixels:
                    x += 1
                d.append(f"M{s} {y}h{x - s}v1h-{x - s}z")
            else:
                x += 1
    return "".join(d)

def svg(n, px, mono, out_px):
    rx = 0.225 * n
    fill = MONO if mono else MARK
    parts = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" width="{out_px}" height="{out_px}" shape-rendering="crispEdges">',
             f'<defs><clipPath id="r"><rect width="{n}" height="{n}" rx="{rx:.2f}"/></clipPath></defs>']
    if not mono:
        parts.append(f'<rect width="{n}" height="{n}" rx="{rx:.2f}" fill="{GROUND}" shape-rendering="geometricPrecision"/>')
    parts.append(f'<path fill="{fill}" clip-path="url(#r)" d="{runs(px, n)}"/>')
    parts.append("</svg>")
    return "\n".join(parts) + "\n"

def render(svg_path, size, png_path):
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), "-o", png_path, svg_path], check=True)

def main(root):
    for variant, mono in (("white-on-mauve", False), ("black-on-transparent", True)):
        d = os.path.join(root, "Burst", variant)
        os.makedirs(d, exist_ok=True)
        tmp = {}
        for n in (16, 32, 48, 128):
            px = build(n)
            path = os.path.join(d, {128: "burst-icon-512.svg", 32: "favicon.svg"}.get(n, f"_grid{n}.svg"))
            out = {128: 512}.get(n, n)
            open(path, "w").write(svg(n, px, mono, out))
            tmp[n] = path
        render(tmp[16], 16, os.path.join(d, "favicon-16.png"))
        render(tmp[32], 32, os.path.join(d, "favicon-32.png"))
        render(tmp[48], 48, os.path.join(d, "favicon-48.png"))
        for s in (180, 192, 512):
            render(tmp[128], s, os.path.join(d, f"favicon-{s}.png"))
        ims = [Image.open(os.path.join(d, f"favicon-{s}.png")).convert("RGBA") for s in (16, 32, 48)]
        ims[2].save(os.path.join(d, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=ims[:2])
        for n in (16, 48):
            os.remove(tmp[n])

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "out")
