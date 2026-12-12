"""Hoard app icon generator — speckled Celtic stater (beaded rim + triskele) per Netting icon spec rev 2."""
import numpy as np, os, subprocess, json
from PIL import Image

GROUND = "#9A7420"   # antique gold
MARK = "#F3F2EF"
MONO = "#000000"
OUT = "/home/claude/Hoard"

def lum(h):
    c = [int(h[i:i+2], 16) / 255 for i in (1, 3, 5)]
    c = [x / 12.92 if x <= 0.03928 else ((x + .055) / 1.055) ** 2.4 for x in c]
    return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]

def contrast(a, b):
    la, lb = sorted([lum(a), lum(b)], reverse=True)
    return (la + .05) / (lb + .05)

def seg_dist(px, py, pts):
    """min distance from grid points to polyline pts (Kx2)."""
    d = np.full(px.shape, 1e9)
    for (ax, ay), (bx, by) in zip(pts[:-1], pts[1:]):
        vx, vy = bx - ax, by - ay
        t = np.clip(((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy + 1e-12), 0, 1)
        d = np.minimum(d, np.hypot(px - ax - t * vx, py - ay - t * vy))
    return d

def triskele(R, turns=0.75, reach=0.62):
    arms = []
    for k in range(3):
        t = np.linspace(0.0, 1.0, 60)
        th = np.pi / 2 + 2 * np.pi * k / 3 + t * turns * 2 * np.pi
        rr = R * (0.08 + reach * t)
        arms.append(np.stack([0.5 + rr * np.cos(th), 0.5 - rr * np.sin(th)], 1))
    return arms

PARAMS = {   # per-grid design (each grid drawn on its own, not downscaled)
    128: dict(R=0.38, rim=(0.90, 1.00), beads=22, bead_r=0.042, bead_at=0.82, bead_p=0.95, term=False,
              arm_w=0.055, field=0.10, spray=0.10, rim_p=0.93, arm_p=0.90, hub=0.07, seed=7, turns=0.75, arm_r=0.62, arm_lim=0.74, arm_k=1.6),
    48:  dict(R=0.38, rim=(0.88, 1.00), beads=14, bead_r=0.05, bead_at=0.80, bead_p=0.95, term=False,
              arm_w=0.07, field=0.06, spray=0.06, rim_p=0.97, arm_p=0.95, hub=0.09, seed=3, turns=0.75, arm_r=0.62, arm_lim=0.74, arm_k=1.6),
    32:  dict(R=0.40, rim=(0.85, 1.00), beads=0, bead_r=0, bead_at=0,
              arm_w=0.055, field=0.0, spray=0.04, rim_p=1.0, arm_p=1.0, hub=0.10, seed=5, turns=0.5, arm_r=0.54, bead_p=1.0, term=True, arm_lim=0.72, arm_k=1.8),
    16:  dict(R=0.40, rim=(0.80, 1.00), beads=0, bead_r=0, bead_at=0,
              arm_w=0.0, field=0.0, spray=0.0, rim_p=1.0, arm_p=1.0, hub=0.16, seed=1, bead_p=1.0, term=False),
}

def mask(N):
    P = PARAMS[N]
    rng = np.random.default_rng(P["seed"] * 1000 + N)
    ys, xs = np.mgrid[0:N, 0:N]
    u, v = (xs + .5) / N, (ys + .5) / N
    R = P["R"]
    r = np.hypot(u - .5, v - .5) / R
    p = np.zeros((N, N))
    # rim
    p = np.where((r >= P["rim"][0]) & (r <= P["rim"][1]), P["rim_p"], p)
    # inner field speckle (gold surface)
    p = np.maximum(p, np.where(r < P["rim"][0], P["field"], 0))
    # beaded border
    for i in range(P["beads"]):
        a = 2 * np.pi * i / P["beads"]
        bx, by = .5 + P["bead_at"] * R * np.cos(a), .5 + P["bead_at"] * R * np.sin(a)
        p = np.where(np.hypot(u - bx, v - by) < P["bead_r"] * R * 2.4, P["bead_p"], p)
    # triskele
    if P["arm_w"] > 0:
        arms = triskele(R, P["turns"], P["arm_r"])
        d = np.min([seg_dist(u, v, a) for a in arms], 0)
        core = np.clip(1 - d / (P["arm_w"] * R * 2), 0, 1)
        p = np.maximum(p, np.where(r < P["arm_lim"], P["arm_p"] * np.minimum(1, core * P["arm_k"]), 0))
        for a in (arms if P["term"] else []):  # pellet terminal at each arm end
            ex, ey = a[-1]
            p = np.where(np.hypot(u - ex, v - ey) < P["arm_w"] * R * 2.1, 1.0, p)
    # hub pellet
    p = np.where(np.hypot(u - .5, v - .5) < P["hub"] * R * 1.4, 1.0, p)
    if N == 16:  # 16px: hub ring gap so the coin reads as a coin, not a ball
        pass
    # outer spray/glint (sparse, fading out from the rim)
    outside = np.clip(1 - (r - 1) / 0.55, 0, 1) ** 2.5 * (r > 1)
    p = np.maximum(p, P["spray"] * outside)
    return rng.random((N, N)) < p

def runs_path(m):
    out = []
    for y, row in enumerate(m):
        x = 0
        N = len(row)
        while x < N:
            if row[x]:
                s = x
                while x < N and row[x]:
                    x += 1
                w = x - s
                out.append(f"M{s} {y}h{w}v1h-{w}z")
            else:
                x += 1
    return "".join(out)

def svg(m, N, px, ground, mark):
    rx = f"{0.225 * N:.2f}"
    tile = (f'<rect width="{N}" height="{N}" rx="{rx}" fill="{ground}" shape-rendering="geometricPrecision"/>'
            if ground else "")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" width="{px}" height="{px}" shape-rendering="crispEdges">'
            f'<defs><clipPath id="r"><rect width="{N}" height="{N}" rx="{rx}"/></clipPath></defs>'
            f'{tile}<path fill="{mark}" clip-path="url(#r)" d="{runs_path(m)}"/></svg>\n')

def raster(svgtext, size, path):
    tmp = path + ".tmp.svg"
    open(tmp, "w").write(svgtext)
    subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), tmp, "-o", path], check=True)
    os.remove(tmp)

def build(variant, ground, mark):
    d = os.path.join(OUT, variant); os.makedirs(d, exist_ok=True)
    masks = {N: mask(N) for N in PARAMS}
    open(f"{d}/hoard-icon-512.svg", "w").write(svg(masks[128], 128, 512, ground, mark))
    open(f"{d}/favicon.svg", "w").write(svg(masks[32], 32, 32, ground, mark))
    src = {16: 16, 32: 32, 48: 48, 180: 128, 192: 128, 512: 128}
    for s, N in src.items():
        raster(svg(masks[N], N, s, ground, mark), s, f"{d}/favicon-{s}.png")
    ims = [Image.open(f"{d}/favicon-{s}.png").convert("RGBA") for s in (48, 32, 16)]
    ims[0].save(f"{d}/favicon.ico", sizes=[(48, 48), (32, 32), (16, 16)], append_images=ims[1:])

if __name__ == "__main__":
    print("contrast", round(contrast(MARK, GROUND), 2))
    build("white-on-gold", GROUND, MARK)
    build("black-on-transparent", None, MONO)
