"""Scramble app icon generator — Netting ecosystem icon spec (rev 4).

Motif: one white sine wave (one full period across the tile) with nodes at its peak and trough, after Grant's
sketch. The line enters at the left edge on the centerline, rises to a peak node, falls through
the center to a trough node and returns to the right edge (point-symmetric
about the center). Line weight is Burst's; each node is a Burst spindle laid
along the curve: the line swells smoothly into it and tapers back out. Speckle is random and denser the closer it is to the geometry
(halo + spray), over a light field. No outlines. Each grid is drawn on its own.
"""
import math, os, random, subprocess, sys
import numpy as np
from PIL import Image

GROUND = "#748464"   # Aura moss
MARK = "#F3F2EF"
MONO = "#000000"

# Wave (normalized 0-1, y down): y = 0.5 + AMP * sin(pi * (x - 0.5) / HALF).
# Peak at x = 0.5 - HALF/2, trough at x = 0.5 + HALF/2. The curve runs past both
# tile edges and is clipped by the tile.
AMP, HALF = 0.21, 0.50

# per grid, in px: line_w = half thickness (Burst's line); L, W, sp = Burst's
# spindle half-length (measured along the curve), half-width (25 % wider than
# Burst's, Grant 2026-12-13) and taper; rim =
# speckled edge band inside the line/spindle; halo = speckle halo around the
# geometry; spray = loose speckle within spray_w px; field = background speckle
GRIDS = {
    128: dict(line_w=2.6,  L=15.5, W=8.5, sp=1.7, rim_p=0.85, halo=7.0, halo_p=0.85, spray=0.50, spray_w=26.0, spray_g=2.0, field=0.06),
    48:  dict(line_w=1.1,  L=6.0,  W=3.4, sp=1.6, rim_p=0.85, halo=2.6, halo_p=0.65, spray=0.30, spray_w=10.0, spray_g=2.0, field=0.03),
    32:  dict(line_w=0.85, L=4.2,  W=2.4, sp=1.5, rim_p=1.0,  halo=1.6, halo_p=0.5,  spray=0.20, spray_w=6.0,  spray_g=2.0, field=0.015),
    16:  dict(line_w=0.75, L=2.3,  W=1.4, sp=1.3, rim_p=1.0,  halo=0.0, halo_p=0.0,  spray=0.0,  spray_w=1.0,  spray_g=2.0, field=0.0),
}


def wave(x):
    return 0.5 + AMP * np.sin(np.pi * (x - 0.5) / HALF)


def build(n, seed=7):
    g = GRIDS[n]
    rnd = random.Random(seed * 1000 + n)
    # pixel centers, in px
    ys, xs = np.mgrid[0:n, 0:n] + 0.5
    # nearest point on the wave (densely sampled, extended past the edges)
    t = np.linspace(-0.15, 1.15, 3000)
    cx, cy = t * n, wave(t) * n
    arc = np.concatenate([[0.0], np.cumsum(np.hypot(np.diff(cx), np.diff(cy)))])
    d = np.full((n, n), 1e9)
    idx = np.zeros((n, n), dtype=int)
    for k in range(0, len(t), 250):
        dd = np.sqrt((xs[None] - cx[k:k + 250][:, None, None]) ** 2 + (ys[None] - cy[k:k + 250][:, None, None]) ** 2)
        m = dd.argmin(axis=0)
        dm = np.take_along_axis(dd, m[None], 0)[0]
        better = dm < d
        d = np.where(better, dm, d)
        idx = np.where(better, m + k, idx)
    s_px = arc[idx]                               # arc position of the nearest curve point
    # spindles at the peak (x = 0.5 - HALF/2) and trough (x = 0.5 + HALF/2), measured along the curve
    s_nodes = [np.interp(v, t, arc) for v in (0.5 - HALF / 2, 0.5 + HALF / 2)]
    du = np.min([np.abs(s_px - sn) for sn in s_nodes], axis=0)
    spind = np.where(du < g["L"], g["W"] * (1 - np.clip(du / g["L"], 0, 1) ** g["sp"]), 0.0)
    half = np.maximum(g["line_w"], spind)         # line swells smoothly into each spindle
    edge = d - half                               # px outside the geometry (negative inside)
    out = np.maximum(edge, 0.0)
    inside = edge <= (0.3 if n <= 48 else 0.0)
    core = d <= np.where(spind > g["line_w"], 0.72 * half, 0.5 * half)
    p_in = np.where(core | (n <= 48), 1.0, np.where(spind > g["line_w"], g["rim_p"], 0.9 * (1 - 0.5 * d / half)))
    q = np.full((n, n), g["field"])
    if g["spray"]:
        q = np.maximum(q, g["spray"] * np.clip(1 - out / g["spray_w"], 0, 1) ** g["spray_g"])
    if g["halo"]:
        q = np.maximum(q, g["halo_p"] * np.clip(1 - out / g["halo"], 0, 1) ** 1.6)
    p = np.where(inside, p_in, q)
    pts = set()
    for j in range(n):
        for i in range(n):
            if p[j, i] >= 1.0 or rnd.random() < p[j, i]:
                pts.add((i, j))
    return pts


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


def main(root, keep_grids=False):
    for variant, mono in (("white-on-moss", False), ("black-on-transparent", True)):
        d = os.path.join(root, "Scramble", variant)
        os.makedirs(d, exist_ok=True)
        tmp = {}
        for n in (16, 32, 48, 128):
            px = build(n)
            path = os.path.join(d, {128: "scramble-icon-512.svg", 32: "favicon.svg"}.get(n, f"_grid{n}.svg"))
            open(path, "w").write(svg(n, px, mono, {128: 512}.get(n, n)))
            tmp[n] = path
        render(tmp[16], 16, os.path.join(d, "favicon-16.png"))
        render(tmp[32], 32, os.path.join(d, "favicon-32.png"))
        render(tmp[48], 48, os.path.join(d, "favicon-48.png"))
        for s in (180, 192, 512):
            render(tmp[128], s, os.path.join(d, f"favicon-{s}.png"))
        ims = [Image.open(os.path.join(d, f"favicon-{s}.png")).convert("RGBA") for s in (16, 32, 48)]
        ims[2].save(os.path.join(d, "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=ims[:2])
        if not keep_grids:
            for n in (16, 48):
                os.remove(tmp[n])


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "out", keep_grids="--keep-grids" in sys.argv)
