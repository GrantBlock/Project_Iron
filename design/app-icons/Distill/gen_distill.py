"""Distill icon generator — Netting ecosystem speckle spec (rev 3).

Motif: straight switch at the horizontal centerline. Top half is mark-colored
with ground-colored bubble holes; bottom half is ground with mark-colored
bubbles, speckle densest just under the line. Each grid is drawn on its own
pixel grid.
"""
import math, os, random, sys

GROUND = "#5C7474"   # Aura slate
MARK = "#F3F2EF"
MONO = "#000000"

# geometry, normalized 0-1
MEN = 0.5                             # straight switch line (horizontal centerline)
# bubbles: (x, y, radius) normalized
HOLES = [(0.30, 0.22, 0.040), (0.62, 0.16, 0.032), (0.47, 0.36, 0.026),
         (0.76, 0.33, 0.034), (0.18, 0.40, 0.024), (0.40, 0.08, 0.022),
         (0.86, 0.12, 0.024), (0.58, 0.44, 0.018)]
BUBBLES = [(0.36, 0.64, 0.048), (0.66, 0.70, 0.044), (0.18, 0.76, 0.028),
           (0.50, 0.80, 0.028), (0.82, 0.60, 0.024), (0.60, 0.90, 0.032),
           (0.30, 0.90, 0.020), (0.80, 0.84, 0.022), (0.48, 0.57, 0.018)]


def in_circles(x, y, lst, n):
    for bx, by, br in lst:
        rr = max(br, 0.6 / n)
        if (x - bx) ** 2 + (y - by) ** 2 <= rr * rr:
            return True
    return False


def grid(n, seed=7):
    rnd = random.Random(seed * 1000 + n)
    small = n <= 48
    holes = HOLES if n > 16 else [(0.34, 0.24, 0.07)]
    bubbles = BUBBLES if n > 16 else [(0.64, 0.72, 0.07)]
    lit = [[False] * n for _ in range(n)]
    for j in range(n):
        for i in range(n):
            x, y = (i + 0.5) / n, (j + 0.5) / n
            if y < MEN:
                # top: solid mark with ground-colored bubble holes
                p = 0.96
                if in_circles(x, y, holes, n):
                    p = 0.0
            else:
                # bottom: ground, speckle densest right at the line, mark bubbles
                t = (y - MEN) / (1 - MEN)
                p = (0.45 * (1 - t) ** 3 + 0.02) if n > 16 else 0.0
                if in_circles(x, y, bubbles, n):
                    p = 1.0
            if small:
                p = 1.0 if p > 0.6 else (0.0 if p < 0.15 else p)
            lit[j][i] = rnd.random() < p
    return lit


def runs(lit):
    out = []
    for j, row in enumerate(lit):
        i, n = 0, len(row)
        while i < n:
            if row[i]:
                k = i
                while k < n and row[k]:
                    k += 1
                out.append(f"M{i} {j}h{k-i}v1h-{k-i}z")
                i = k
            else:
                i += 1
    return "".join(out)


def svg(n, px, ground, mark):
    rx = f"{0.225 * n:.2f}"
    tile = (f'  <rect width="{n}" height="{n}" rx="{rx}" fill="{ground}" '
            f'shape-rendering="geometricPrecision"/>\n') if ground else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {n} {n}" width="{px}" height="{px}" '
            f'shape-rendering="crispEdges">\n'
            f'  <defs><clipPath id="r"><rect width="{n}" height="{n}" rx="{rx}"/></clipPath></defs>\n'
            f'{tile}  <path fill="{mark}" clip-path="url(#r)" d="{runs(grid(n))}"/>\n</svg>\n')


if __name__ == "__main__":
    root = sys.argv[1]
    for variant, ground, mark in (("white-on-slate", GROUND, MARK), ("black-on-transparent", None, MONO)):
        d = os.path.join(root, "Distill", variant)
        os.makedirs(d, exist_ok=True)
        open(f"{d}/distill-icon-512.svg", "w").write(svg(128, 512, ground, mark))
        open(f"{d}/favicon.svg", "w").write(svg(32, 32, ground, mark))
        for n in (16, 48):
            open(f"{d}/_grid{n}.svg", "w").write(svg(n, n, ground, mark))
