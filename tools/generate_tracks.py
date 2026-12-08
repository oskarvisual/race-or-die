#!/usr/bin/env python3
"""Generate the RACE OR DIE track configuration files.

Takes the surface masks produced by tools/analyze_tracks.py and turns them
into the per-track JSON that the game loads:

    public/assets/tracks/track-0N/
        track.config.json   - world size, grid, camera bounds, surfaces
        collisions.json     - solid barriers (polygon) + drivable outline
        surfaces.json       - surface zones
        checkpoints.json    - ordered mandatory checkpoints
        waypoints.json      - AI racing line
        objects.json        - dynamic props and the tow truck spot

All coordinates are normalised to the range 0..1 against the background
image so the configuration is independent of the display resolution. The
game multiplies by the world size at load time.

The racing line is derived from the road mask itself. The medial axis of
the drivable area is found with an exact Euclidean distance transform; the
ridge of that transform is the centre of the road. The ridge pixels are
then ordered into a closed loop by walking the ridge graph, which yields
the real circuit without any hand-authored path.
"""
from __future__ import annotations

import json
import math
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
MASKS = PROJECT / "tools" / "track-masks"
TRACKS = PROJECT / "public" / "assets" / "tracks"

SURFACES = {0: "void", 1: "asphalt", 2: "kerb", 3: "grass", 4: "sand"}
ID = {name: idx for idx, name in SURFACES.items()}

# The resolution of the surface grid, in cells per axis.
SURFACE_GRID = 48

TRACK_META = {
    1: {"id": "track-01", "name": "Beginner Circuit", "difficulty": "Beginner", "worldSize": 9000},
    2: {"id": "track-02", "name": "Circular Speedway", "difficulty": "Intermediate", "worldSize": 9000},
    3: {"id": "track-03", "name": "Grand Circuit", "difficulty": "Advanced", "worldSize": 9000},
}


# --------------------------------------------------------------------------
# Binary mask helpers
# --------------------------------------------------------------------------
def dilate(m: np.ndarray) -> np.ndarray:
    out = m.copy()
    out[1:, :] |= m[:-1, :]
    out[:-1, :] |= m[1:, :]
    out[:, 1:] |= m[:, :-1]
    out[:, :-1] |= m[:, 1:]
    return out


def erode(m: np.ndarray) -> np.ndarray:
    out = m.copy()
    out[1:, :] &= m[:-1, :]
    out[:-1, :] &= m[1:, :]
    out[:, 1:] &= m[:, :-1]
    out[:, :-1] &= m[:, 1:]
    return out


def close_mask(m: np.ndarray, iterations: int = 1) -> np.ndarray:
    out = m.copy()
    for _ in range(iterations):
        out = erode(dilate(out))
    return out


def open_mask(m: np.ndarray, iterations: int = 1) -> np.ndarray:
    out = m.copy()
    for _ in range(iterations):
        out = dilate(erode(out))
    return out


def connected_components(mask: np.ndarray) -> list[np.ndarray]:
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    comps = []
    for sy in range(h):
        for sx in np.nonzero(mask[sy])[0]:
            if seen[sy, sx]:
                continue
            comp = np.zeros_like(mask, dtype=bool)
            q = deque([(sy, sx)])
            seen[sy, sx] = True
            while q:
                y, x = q.popleft()
                comp[y, x] = True
                for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                        seen[ny, nx] = True
                        q.append((ny, nx))
            comps.append(comp)
    return comps


def largest_component(mask: np.ndarray) -> np.ndarray | None:
    comps = connected_components(mask)
    if not comps:
        return None
    return max(comps, key=lambda c: int(c.sum()))


def distance_transform(mask: np.ndarray) -> np.ndarray:
    """Exact Euclidean distance transform (Felzenszwalb & Huttenlocher).

    Returns, for every pixel of `mask`, the distance to the nearest pixel
    *outside* the mask. Pixels outside the mask get 0.
    """
    h, w = mask.shape
    INF = 1e12
    grid = np.full((h, w), INF, dtype=np.float64)
    # Seeding with 0 on the background means the transform measures the
    # distance from every pixel to the nearest background pixel.
    grid[~mask] = 0.0

    def dt1d(f: np.ndarray) -> np.ndarray:
        n = len(f)
        d = np.empty(n)
        v = np.zeros(n, dtype=int)
        z = np.zeros(n + 1)
        k = 0
        v[0] = 0
        z[0] = -INF
        z[1] = INF
        for q in range(1, n):
            s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2.0 * q - 2.0 * v[k])
            while s <= z[k]:
                k -= 1
                s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2.0 * q - 2.0 * v[k])
            k += 1
            v[k] = q
            z[k] = s
            z[k + 1] = INF
        k = 0
        for q in range(n):
            while z[k + 1] < q:
                k += 1
            d[q] = (q - v[k]) ** 2 + f[v[k]]
        return np.sqrt(d)

    for x in range(w):
        grid[:, x] = dt1d(grid[:, x])
    for y in range(h):
        grid[y, :] = dt1d(grid[y, :])
    return grid


def skeletonize(mask: np.ndarray) -> np.ndarray:
    """Zhang-Suen thinning of a binary mask to a 1-pixel wide skeleton."""
    img = mask.astype(np.uint8).copy()
    h, w = img.shape
    # Pad so the neighbour lookups never wrap around the edges.
    p = np.pad(img, 1, mode='constant', constant_values=0)

    def nbr(offset):
        dy, dx = offset
        return p[1 + dy: 1 + dy + h, 1 + dx: 1 + dx + w]

    P2, P3, P4, P5, P6, P7, P8, P9 = (
        nbr((-1, 0)), nbr((-1, 1)), nbr((0, 1)), nbr((1, 1)),
        nbr((1, 0)), nbr((1, -1)), nbr((0, -1)), nbr((-1, -1)),
    )

    def transitions() -> np.ndarray:
        """Number of 0 -> 1 transitions in the ordered neighbourhood."""
        seq = [P2, P3, P4, P5, P6, P7, P8, P9, P2]
        t = np.zeros((h, w), dtype=np.uint8)
        for i in range(8):
            t += ((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8)
        return t

    changed = True
    guard = 0
    while changed and guard < 200:
        guard += 1
        changed = False
        for step in (0, 1):
            B = P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9
            T = transitions()
            cond = (img == 1) & (B >= 2) & (B <= 6) & (T == 1)
            if step == 0:
                cond &= ((P2 * P4 * P6) == 0) & ((P4 * P6 * P8) == 0)
            else:
                cond &= ((P2 * P4 * P8) == 0) & ((P2 * P6 * P8) == 0)
            if cond.any():
                img[cond] = 0
                changed = True
            # Recompute the padded neighbourhood after each pass.
            p = np.pad(img, 1, mode='constant', constant_values=0)
            P2, P3, P4, P5, P6, P7, P8, P9 = (
                nbr((-1, 0)), nbr((-1, 1)), nbr((0, 1)), nbr((1, 1)),
                nbr((1, 0)), nbr((1, -1)), nbr((0, -1)), nbr((-1, -1)),
            )
    return img.astype(bool)


def skeleton_curves(skel: np.ndarray) -> list[list[tuple[int, int]]]:
    """Split a skeleton into its individual curves.

    A skeleton pixel is a *branch* pixel when it has more than two
    neighbours; the curves run between branch points and from branch points
    to the ends. Each curve is traced by walking along the skeleton.
    """
    pts = list(zip(*np.nonzero(skel)))
    pset = set(pts)
    h, w = skel.shape

    def nbrs(p):
        y, x = p
        out = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                q = (y + dy, x + dx)
                if q in pset:
                    out.append(q)
        return out

    deg = {p: len(nbrs(p)) for p in pts}
    used_edges = set()

    def edge(a, b):
        return (a, b) if a < b else (b, a)

    curves = []
    # Start from every endpoint and branch point.
    starts = [p for p in pts if deg[p] != 2]
    for start in starts:
        for nxt in nbrs(start):
            e = edge(start, nxt)
            if e in used_edges:
                continue
            curve = [start]
            used_edges.add(e)
            prev, cur = start, nxt
            curve.append(cur)
            while deg[cur] == 2:
                candidates = [q for q in nbrs(cur) if q != prev]
                if not candidates:
                    break
                nx = candidates[0]
                e = edge(cur, nx)
                if e in used_edges:
                    break
                used_edges.add(e)
                curve.append(nx)
                prev, cur = cur, nx
                if cur in starts and cur != start:
                    break
            curves.append(curve)
    return curves


def order_skeleton_loop(skel: np.ndarray, start_point: tuple[int, int]) -> list[tuple[int, int]]:
    """Find the skeleton curve that passes through the start line.

    The circuit is the curve whose point is closest to the start line; if
    the start line sits on a branch, the two adjacent curves are joined
    through the branch point.
    """
    curves = skeleton_curves(skel)
    if not curves:
        return []

    best = None
    best_d = None
    for c in curves:
        for p in c:
            d = (p[0] - start_point[0]) ** 2 + (p[1] - start_point[1]) ** 2
            if best_d is None or d < best_d:
                best_d = d
                best = (c, p)
    if best is None:
        return []
    curve, anchor = best

    # If the anchor is a branch point, walk into the longest continuation.
    pset = set(curve)
    h, w = skel.shape
    seq = list(curve)
    try:
        i = seq.index(anchor)
    except ValueError:
        i = 0

    # Order the curve so it starts at the anchor and follows the road.
    ordered = seq[i:] + seq[:i]
    return ordered


def expand_loop(ordered: list[tuple[int, int]], skel: np.ndarray) -> list[tuple[int, int]]:
    """Walk the skeleton from the anchor, choosing the longest branch at
    every junction, to produce the full racing circuit."""
    if not ordered:
        return []
    pset = set(ordered)
    h, w = skel.shape

    def nbrs(p):
        y, x = p
        out = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                q = (y + dy, x + dx)
                if 0 <= q[0] < h and 0 <= q[1] < w and skel[q[0], q[1]]:
                    out.append(q)
        return out

    # Count how often each skeleton pixel is used, to detect revisits.
    usage: dict[tuple[int, int], int] = {}
    path = [ordered[0]]
    usage[ordered[0]] = 1
    cur = ordered[0]
    prev = None
    for _ in range(20000):
        cands = [q for q in nbrs(cur) if q != prev]
        if not cands:
            break
        # Prefer a direction that continues straight.
        if prev is not None:
            vx, vy = cur[0] - prev[0], cur[1] - prev[1]
            cands.sort(key=lambda q: -(vx * (q[0] - cur[0]) + vy * (q[1] - cur[1])))
        nxt = cands[0]
        if usage.get(nxt, 0) >= 2:
            # We have closed a loop.
            break
        path.append(nxt)
        usage[nxt] = usage.get(nxt, 0) + 1
        prev, cur = cur, nxt
        if nxt == ordered[0]:
            break
    return path


# --------------------------------------------------------------------------
# Ordering the medial axis into a loop
# --------------------------------------------------------------------------
def order_loop(points: np.ndarray, mask: np.ndarray) -> list[tuple[int, int]]:
    """Order medial axis pixels into a closed loop.

    The medial axis of a road network is a set of curves. The longest
    curve that passes near the start line is the racing circuit. Curves
    are extracted by following pixels that are not 8-connected to any other
    pixel with a greater distance value.
    """
    pts_set = set(map(tuple, points.tolist()))
    if not pts_set:
        return []

    dist = distance_transform(mask)

    def neighbours(p):
        y, x = p
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                q = (y + dy, x + dx)
                if q in pts_set:
                    yield q

    # A pixel is a "leaf" of the ridge graph when exactly one neighbour is
    # strictly further from the edge.
    def forward_neighbours(p):
        out = []
        for q in neighbours(p):
            if dist[q[0], q[1]] > dist[p[0], p[1]] + 1e-6:
                out.append(q)
            elif abs(dist[q[0], q[1]] - dist[p[0], p[1]]) <= 1e-6:
                out.append(q)
        return out

    # Trace from the medial axis pixel nearest the start line.
    h, w = mask.shape
    start = None
    best = None
    for p in pts_set:
        d = (p[0] - start_line[0]) ** 2 + (p[1] - start_line[1]) ** 2
        if best is None or d < best:
            best = d
            start = p
    if start is None:
        return []

    # Walk the ridge, always choosing the neighbour that keeps us on the
    # curve and has not been visited.
    visited = {start}
    order = [start]
    cur = start
    for _ in range(6000):
        cands = [q for q in forward_neighbours(cur) if q not in visited]
        if not cands:
            # Try to close the loop back to the start.
            near = [q for q in forward_neighbours(cur) if q == order[0]]
            if near and len(order) > 20:
                order.append(order[0])
            break
        # Prefer the candidate that is closest to the direction we came from.
        prev = order[-2] if len(order) > 1 else cur
        vx, vy = cur[0] - prev[0], cur[1] - prev[1]
        cands.sort(key=lambda q: -(vx * (q[1] - cur[1]) + vy * (q[0] - cur[0])))
        nxt = cands[0]
        order.append(nxt)
        visited.add(nxt)
        cur = nxt
    return order


# --------------------------------------------------------------------------
# Geometry helpers
# --------------------------------------------------------------------------
def simplify(points, tol: float):
    """Ramer-Douglas-Peucker simplification (iterative to avoid deep recursion)."""
    if len(points) < 3:
        return list(points)
    pts = np.array(points, dtype=float)

    keep = np.zeros(len(pts), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        first, last = stack.pop()
        if last <= first + 1:
            continue
        a, b = pts[first], pts[last]
        ab = b - a
        denom = math.hypot(*ab)
        seg = pts[first + 1:last]
        if denom < 1e-9:
            dist = np.hypot(*(seg - a).T)
        else:
            ap = seg - a
            t = np.clip((ap @ ab) / (denom * denom), 0, 1)
            proj = a + t[:, None] * ab
            dist = np.hypot(*(seg - proj).T)
        idx = int(np.argmax(dist))
        if dist[idx] > tol:
            i = first + 1 + idx
            keep[i] = True
            stack.append((first, i))
            stack.append((i, last))
    return [points[i] for i in range(len(pts)) if keep[i]]


def resample(points, spacing: float):
    if len(points) < 2:
        return []
    out = []
    carry = 0.0
    for i in range(len(points) - 1):
        x0, y0 = points[i]
        x1, y1 = points[i + 1]
        seg = math.hypot(x1 - x0, y1 - y0)
        if seg < 1e-9:
            continue
        ux, uy = (x1 - x0) / seg, (y1 - y0) / seg
        d = spacing - carry
        while d <= seg:
            out.append((x0 + ux * d, y0 + uy * d))
            d += spacing
        carry = seg - (d - spacing)
    return out


def smooth(points, passes: int = 3):
    if len(points) < 3:
        return list(points)
    p = list(points)
    for _ in range(passes):
        q = list(p)
        for i in range(1, len(p) - 1):
            q[i] = (
                p[i - 1][0] * 0.25 + p[i][0] * 0.5 + p[i + 1][0] * 0.25,
                p[i - 1][1] * 0.25 + p[i][1] * 0.5 + p[i + 1][1] * 0.25,
            )
        p = q
    return p


# --------------------------------------------------------------------------
# Track building
# --------------------------------------------------------------------------
start_line = (0, 0)


def load_mask(n: int):
    mask = np.array(Image.open(MASKS / f"track-0{n}.png").convert("P"))
    meta = json.loads((MASKS / f"track-0{n}.json").read_text())
    return mask, meta


def nearest_road_point(driv: np.ndarray, p) -> tuple[int, int]:
    ys, xs = np.nonzero(driv)
    if len(ys) == 0:
        return p
    d = (ys - p[1]) ** 2 + (xs - p[0]) ** 2
    i = int(np.argmin(d))
    return (int(xs[i]), int(ys[i]))


def nearest_skeleton_point(skel: np.ndarray, p) -> tuple[int, int]:
    """Skeleton pixel closest to p (p is given as (row, col))."""
    ys, xs = np.nonzero(skel)
    if len(ys) == 0:
        return p
    d = (ys - p[0]) ** 2 + (xs - p[1]) ** 2
    i = int(np.argmin(d))
    return (int(ys[i]), int(xs[i]))


def load_racing_line(n: int) -> list[tuple[float, float]]:
    """Load the racing line traced by tools/walk_racing_line.py.

    The file holds the centre line in source pixels; it is returned in
    mask pixels so the rest of the generator can work in mask space.
    """
    path = PROJECT / "tools" / "racing-lines" / f"track-0{n}.json"
    if not path.exists():
        return []
    data = json.loads(path.read_text())
    scale = data.get("maskScale", 4)
    return [(p[0] / scale, p[1] / scale) for p in data["points"]]


def build_track(n: int) -> None:
    global start_line, current_track
    current_track = n
    mask, meta = load_mask(n)
    info = dict(TRACK_META[n])
    H, W = mask.shape

    driv = (mask == ID["asphalt"]) | (mask == ID["kerb"])
    driv = close_mask(driv, 1)
    driv = open_mask(driv, 1)

    sx, sy = meta["startLineMask"]
    start_line = (sx, sy)
    start_road = nearest_road_point(driv, (sx, sy))
    # The straight's own row, used to find the paddock.
    straight_y = sy

    # --- racing line ----------------------------------------------------
    # The circuit is extracted from the road network by tools/walk_racing_line.py
    # and written to tools/racing-lines/track-0N.json; it is loaded here.
    route = load_racing_line(n)
    if not route:
        raise SystemExit(f"no racing line for track-0{n}; run tools/walk_racing_line.py")

    route = simplify(route, tol=1.4)
    line = resample(route, spacing=1.5)
    line = smooth(line, passes=3)
    if len(line) > 2:
        line.append(line[0])

    # Rotate the loop so that it starts at the start line: this keeps the
    # checkpoint order and the AI route in step with the finish line.
    if len(line) > 2:
        best_i, best_d = 0, None
        for i, p in enumerate(line):
            d = (p[0] - sx) ** 2 + (p[1] - sy) ** 2
            if best_d is None or d < best_d:
                best_d = d
                best_i = i
        line = line[best_i:] + line[:best_i]

    # --- checkpoints ----------------------------------------------------
    n_cp = 12
    step = max(1, len(line) // n_cp)
    checkpoints = []
    for i in range(0, len(line) - 1, step):
        p = line[i]
        checkpoints.append({"x": round(p[0] / W, 5), "y": round(p[1] / H, 5), "r": 0.055})
    checkpoints.insert(0, {"x": round(sx / W, 5), "y": round(sy / H, 5), "r": 0.06})

    # --- start grid -----------------------------------------------------
    grid = build_grid(sx, sy, line, W, H, driv, info["worldSize"])

    # --- surfaces -------------------------------------------------------
    surfaces = extract_surface_zones(mask, W, H)

    # --- collisions -----------------------------------------------------
    collisions = build_collisions(driv, mask, W, H, straight_y)

    # --- objects --------------------------------------------------------
    objects = build_objects(line, W, H, sx, sy)

    out_dir = TRACKS / info["id"]
    out_dir.mkdir(parents=True, exist_ok=True)

    world = info["worldSize"]
    config = {
        "id": info["id"],
        "name": info["name"],
        "difficulty": info["difficulty"],
        "world": {
            "width": world,
            "height": world,
            "sourceImage": f"assets/tracks/{info['id']}/background.webp",
            "sourceSize": meta["sourceSize"],
        },
        "bounds": {
            # The part of the world the circuit actually uses. The camera
            # is kept close to these bounds, so that it never wanders
            # far off the track and into the empty margins of the
            # artwork.
            "minX": round(min(p[0] for p in line) / W, 5),
            "minY": round(min(p[1] for p in line) / H, 5),
            "maxX": round(max(p[0] for p in line) / W, 5),
            "maxY": round(max(p[1] for p in line) / H, 5),
        },
        "camera": {
            "zoom": 0.18,
            "minZoom": 0.12,
            "maxZoom": 0.45,
            "bounds": {"minX": 0.015, "maxX": 0.985, "minY": 0.015, "maxY": 0.985},
        },
        "startLine": {
            "x": round(sx / W, 5),
            "y": round(sy / H, 5),
            "angle": grid["angle"],
            "length": 0.04,
        },
        "startGrid": grid["positions"],
        "gridAngle": grid["angle"],
        "trafficLight": grid["light"],
        "towTruck": objects["towTruck"],
        "surfaceDefaults": {
            "asphalt": {"maxSpeed": 1.0, "accel": 1.0, "grip": 1.0, "drag": 1.0},
            "kerb": {"maxSpeed": 0.93, "accel": 0.92, "grip": 0.82, "drag": 1.05},
            "grass": {"maxSpeed": 0.56, "accel": 0.46, "grip": 0.62, "drag": 1.75},
            "sand": {"maxSpeed": 0.44, "accel": 0.34, "grip": 0.46, "drag": 2.5},
        },
    }

    (out_dir / "track.config.json").write_text(json.dumps(config, indent=2))
    (out_dir / "checkpoints.json").write_text(json.dumps({"checkpoints": checkpoints}, indent=2))
    (out_dir / "waypoints.json").write_text(json.dumps(
        {"waypoints": [{"x": round(p[0] / W, 5), "y": round(p[1] / H, 5)} for p in line]}, indent=2))
    (out_dir / "surfaces.json").write_text(json.dumps({"zones": surfaces}, indent=2))
    (out_dir / "collisions.json").write_text(json.dumps(collisions, indent=2))
    (out_dir / "objects.json").write_text(json.dumps(objects, indent=2))
    print(f"track {info['id']}: {len(line)} waypoints, {len(checkpoints)} checkpoints, "
          f"{len(collisions['barriers'])} barriers, route pts {len(route)}")


def offset_inward(
    boundary: list[tuple[int, int]],
    dist: np.ndarray,
    fraction: float,
) -> list[tuple[float, float]]:
    """Offset a closed boundary inwards by a fraction of the local distance
    to the edge of the road.

    `boundary` is a closed polyline in (x, y) pixel coordinates and `dist`
    is the distance transform of the drivable area. For every boundary
    point the local road half-width is read from the distance transform
    and the point is moved inwards along the inward normal by that width
    times `fraction`. The result is the centre line of the road.
    """
    n = len(boundary)
    if n < 8:
        return list(boundary)

    h, w = dist.shape
    out: list[tuple[float, float]] = []
    for i in range(n):
        x, y = boundary[i]
        # Tangent from the neighbours.
        px, py = boundary[i - 1]
        nx, ny = boundary[(i + 1) % n]
        tx, ty = nx - px, ny - py
        tl = math.hypot(tx, ty)
        if tl < 1e-9:
            out.append((float(x), float(y)))
            continue
        tx, ty = tx / tl, ty / tl
        # Two candidate normals.
        n1 = (-ty, tx)
        n2 = (ty, -tx)
        # Pick the normal that points into the road (larger distance).
        def score(nvec):
            probe = (int(round(x + nvec[0] * 2)), int(round(y + nvec[1] * 2)))
            if 0 <= probe[1] < h and 0 <= probe[0] < w:
                return dist[probe[1], probe[0]]
            return -1.0
        nvec = n1 if score(n1) >= score(n2) else n2

        # Local half-width from the distance transform.
        px_i = int(np.clip(x, 0, w - 1))
        py_i = int(np.clip(y, 0, h - 1))
        local = float(dist[py_i, px_i])
        # Fall back to a small default when the boundary pixel is not
        # inside the road.
        if local <= 0.2:
            local = 3.0
        offset = local * fraction
        out.append((x + nvec[0] * offset, y + nvec[1] * offset))
    return out


def road_width_at(driv: np.ndarray, sx: int, sy: int, axis: str = "y") -> float:
    """How wide the road is at a point, in mask pixels.

    The grid has to fit on the tarmac, so the width is measured from the
    mask rather than guessed.

    `axis` is the direction the width is measured across: "y" walks a
    column and so measures a road that runs along x, and "x" walks a row
    and measures a road that runs along y.
    """
    if axis == "x":
        row = driv[int(np.clip(sy, 0, driv.shape[0] - 1)), :]
        start = sx
        while start > 0 and row[start - 1]:
            start -= 1
        end = sx
        while end < len(row) - 1 and row[end + 1]:
            end += 1
        return float(end - start + 1)
    column = driv[:, int(np.clip(sx, 0, driv.shape[1] - 1))]
    above = sy
    while above > 0 and column[above - 1]:
        above -= 1
    below = sy
    while below < len(column) - 1 and column[below + 1]:
        below += 1
    return float(below - above + 1)


def build_grid(sx: int, sy: int, line, W: int, H: int, driv=None, world: int = 9000) -> dict:
    """Starting grid positions.

    The cars line up on the main straight, just behind the start/finish
    line, in the painted grid boxes that the artwork shows. The direction
    of travel is taken from the racing line at the start line, so the
    grid always faces the way the cars will actually drive.

    The spacing is worked out in **world units**, not in mask pixels, so
    that the grid always matches the size of the car whatever the world
    happens to be scaled to. One mask pixel is `world / W` world units.
    """
    idx = min(range(len(line)), key=lambda i: abs(line[i][0] - sx) + abs(line[i][1] - sy))
    # The direction of travel is taken from the racing line a little way
    # along from the start line. The line is a closed loop, so the step
    # has to wrap around the end of the list.
    j = (idx + 8) % len(line)
    p0, p1 = line[idx], line[j]
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    norm = math.hypot(dx, dy) or 1.0
    ux, uy = dx / norm, dy / norm
    # The sprite of a car points "up" the screen when its angle is zero,
    # so the forward vector of a car at angle `a` is (-sin a, -cos a).
    # The angle that makes the car travel along (ux, uy) is therefore
    # atan2(-ux, -uy).
    angle = math.atan2(-ux, -uy)

    # The cars line up behind the start line, staggered across the width
    # of the road.
    #
    # The spacing is in world units. The car is 81 units wide and 137
    # long, and the road on the main straight is about 207 units across,
    # so two cars sit side by side with a little room between them and
    # the rows are far enough apart that a car can pull away without
    # being pushed into the one in front.
    #
    # The width of the road at the start line is measured from the mask,
    # so that the grid always fits on the tarmac whatever the circuit.
    unit = world / W  # world units per mask pixel
    # The width of the road is measured across the direction of travel,
    # so that the grid always fits on the tarmac whatever the circuit.
    if abs(ux) >= abs(uy):
        road = road_width_at(driv, sx, sy, "y") * unit
    else:
        road = road_width_at(driv, sx, sy, "x") * unit
    car_width = 81.0
    car_length = 137.0
    # The gap left between the two columns and between the rows.
    gap = 34.0
    column = car_width + gap
    row = car_length + 46.0
    # The whole grid has to fit on the road, so the lateral spread is
    # capped at the width of the tarmac.
    lateral = min(column, max(car_width, (road - gap) * 0.5))
    positions = []
    for r in range(4):
        for col in range(2):
            # The front row is set back from the start line, so that the
            # cars cross it only when the race begins.
            back = car_length * 0.5 + 140.0 + row * r
            side = (col - 0.5) * lateral
            # The offsets are in world units, but the grid is built in
            # mask pixels, so they are converted back before they are
            # added to the start line.
            b = back / unit
            s = side / unit
            x = sx - ux * b - uy * s
            y = sy - uy * b + ux * s
            positions.append({
                "x": round(x / W, 5),
                "y": round(y / H, 5),
                "angle": round(angle, 4),
            })

    # The traffic light stands on the inside of the start line, just off
    # the edge of the tarmac, where the drivers can see it. It is placed
    # relative to the racing line so that it always sits on the same
    # side of the road as the grid.
    light_side = -1.0
    light_back = 120.0
    light_out = road * 0.5 + 120.0
    lb = light_back / unit
    lo = light_out / unit
    light = {
        "x": round((sx - ux * lb + (-uy) * lo * light_side) / W, 5),
        "y": round((sy - uy * lb + ux * lo * light_side) / H, 5),
    }
    return {"positions": positions, "angle": round(angle, 4), "light": light}


def trace_ring(mask: np.ndarray) -> list[tuple[int, int]]:
    """Trace the outer boundary of a mask.

    The boundary is followed with the square tracing rule: from every
    pixel the walk moves to the next boundary pixel by looking at the
    two-pixel neighbourhood it came from. Unlike a Moore trace this
    handles thin sections and enclosed holes without losing the shape.
    """
    h, w = mask.shape
    padded = np.zeros((h + 2, w + 2), dtype=bool)
    padded[1:-1, 1:-1] = mask

    # Find a starting pixel: the topmost, leftmost one.
    start = None
    for y in range(h):
        row = np.nonzero(mask[y])[0]
        if len(row):
            start = (int(row[0]), y)
            break
    if start is None:
        return []

    # The eight directions, in the order the square tracing rule uses.
    dirs = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]

    def solid(x, y):
        return 0 <= x < w and 0 <= y < h and mask[y, x]

    contour = [start]
    cur = start
    # The direction we came from, so the walk knows where to turn.
    came = (0, -1)
    for _ in range(h * w * 4):
        idx = dirs.index(came)
        found = None
        for k in range(1, 9):
            j = (idx + k) % 8
            d = dirs[j]
            # The pixel diagonally ahead has to be solid for the walk to
            # turn that way.
            nx = cur[0] + d[0]
            ny = cur[1] + d[1]
            if solid(nx, ny):
                found = d
                break
        if found is None:
            break
        cur = (cur[0] + found[0], cur[1] + found[1])
        # The direction we came from becomes the opposite of the step.
        came = (-found[0], -found[1])
        if cur == start and len(contour) > 4:
            break
        contour.append(cur)
    return contour


def extract_surface_zones(mask, W: int, H: int) -> list[dict]:
    """The surface map of the track.

    The zones are stored as a grid of cells so that the game can look up
    the surface under a vehicle exactly. A bounding box would be wrong:
    the sand and grass areas are scattered all over the circuit, so a
    single box around them would cover the whole track.
    """
    cells = SURFACE_GRID
    grid = []
    for gy in range(cells):
        row = []
        y0 = int(gy * H / cells)
        y1 = max(y0 + 1, int((gy + 1) * H / cells))
        for gx in range(cells):
            x0 = int(gx * W / cells)
            x1 = max(x0 + 1, int((gx + 1) * W / cells))
            block = mask[y0:y1, x0:x1]
            counts = {
                name: int((block == idx).sum())
                for idx, name in SURFACES.items()
            }
            # The dominant surface wins.
            best = max(counts, key=lambda k: counts[k])
            row.append(best)
        grid.append(row)
    return [{"type": "grid", "cells": cells, "grid": grid}]


def remove_paddock_from_mask(mask: np.ndarray, straight_y: int) -> np.ndarray:
    """Remove the paddock access road from the road mask.

    The paddock hangs off the main straight below it. The road that is
    below the straight and that cannot be reached from the straight
    without leaving the road is the paddock.
    """
    from collections import deque

    h, w = mask.shape
    below = np.zeros_like(mask)
    below[straight_y + 4:, :] = True

    # Flood the scenery in from the edge of the image.
    outside = np.zeros_like(mask)
    queue = deque()
    for x in range(w):
        if not mask[0, x]:
            outside[0, x] = True
            queue.append((0, x))
        if not mask[h - 1, x]:
            outside[h - 1, x] = True
            queue.append((h - 1, x))
    for y in range(h):
        if not mask[y, 0]:
            outside[y, 0] = True
            queue.append((y, 0))
        if not mask[y, w - 1]:
            outside[y, w - 1] = True
            queue.append((y, w - 1))
    while queue:
        y, x = queue.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not mask[ny, nx] and not outside[ny, nx]:
                outside[ny, nx] = True
                queue.append((ny, nx))

    # The road below the straight that the flood did not reach is the
    # paddock.
    paddock = mask & below & ~outside
    out = mask.copy()
    out[paddock] = False
    return out


def build_collisions(driv: np.ndarray, mask: np.ndarray, W: int, H: int, straight_y: int = 0) -> dict:
    """The solid barriers that keep the cars on the track.

    The barrier marks the edge of the *racing surface*. The kerbs - the
    red and white rumble strips that line the circuit - are exactly that
    edge, so the barrier is built from them. The tarmac of the pit lane
    and of the service road is not part of the racing surface, and a
    barrier built from the tarmac alone would put a wall across the
    track where the two meet.

    The points are pushed a little way out from the kerb, so that a car
    can still put a wheel on the painted rumble strip, and they are given
    to the game as a cloud of points rather than as a polygon: Matter.js
    only supports convex bodies, and a cloud of small circles can never
    wedge a car the way the corner of a long box can.
    """
    kerb = mask == ID["kerb"]
    if not kerb.any():
        return {"barriers": [], "outline": []}

    # Every kerb pixel becomes a barrier point, pushed one step away from
    # the road so that a car can still put a wheel on the rumble strip.
    # The kerb is a line rather than a filled shape, so it marks the edge
    # of the racing surface exactly.
    comp = largest_component(driv)
    dist = distance_transform(comp)
    points = []
    ys, xs = np.nonzero(kerb)
    for y, x in zip(ys.tolist(), xs.tolist()):
        best = None
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            px, py = x + dx, y + dy
            if 0 <= py < comp.shape[0] and 0 <= px < comp.shape[1]:
                if not comp[py, px]:
                    best = (dx, dy)
                    break
        if best is None:
            continue
        dx, dy = best
        points.append((x + dx * 1.3, y + dy * 1.3))

    # The points are thinned out so that there are not thousands of
    # them: the barrier only has to be dense enough that a car cannot
    # squeeze through it.
    thinned = []
    for (x, y) in points:
        if thinned and math.hypot(x - thinned[-1][0], y - thinned[-1][1]) < 4.0:
            continue
        thinned.append((x, y))

    # The points are in the order the pixels were found in, which is row
    # by row. The game joins them into chains, so they have to be put in
    # the order they run along the track. A greedy nearest-neighbour walk
    # does that.
    ordered = order_along_track(thinned)

    poly = [
        {"x": round(p[0] / W, 5), "y": round(p[1] / H, 5)} for p in ordered
    ]
    return {"barriers": [{"type": "road-edge", "points": poly}], "outline": poly}


def order_along_track(points, max_gap: float = 22.0):
    """Put a cloud of points into the order they run along the track.

    The game joins the barrier points into short chains of boxes, so the
    points have to be in the order they run along the circuit. A greedy
    walk that always takes the nearest point that has not been used yet
    does that; a chain is broken whenever the next point is too far
    away.
    """
    if len(points) < 2:
        return list(points)
    remaining = set(points)
    start = min(points, key=lambda p: (p[0], p[1]))
    ordered = [start]
    remaining.discard(start)
    current = start
    while remaining:
        best = None
        best_d = max_gap * max_gap
        for p in remaining:
            d = (p[0] - current[0]) ** 2 + (p[1] - current[1]) ** 2
            if d < best_d:
                best_d = d
                best = p
        if best is None:
            # A new chain starts here.
            nxt = min(remaining, key=lambda p: (p[0], p[1]))
            ordered.append(nxt)
            remaining.discard(nxt)
            current = nxt
            continue
        ordered.append(best)
        remaining.discard(best)
        current = best
    return ordered


def project_to_skeleton(boundary, skel: np.ndarray):
    """Move every boundary point onto the nearest skeleton pixel."""
    ys, xs = np.nonzero(skel)
    if len(ys) == 0:
        return []
    out = []
    for (y, x) in boundary:
        d = (ys - y) ** 2 + (xs - x) ** 2
        i = int(np.argmin(d))
        out.append((float(xs[i]), float(ys[i])))
    return out


def smooth_closed(points, passes: int = 3):
    """Smooth a closed ring.

    Every point is moved towards the average of its two neighbours, which
    takes the small wobbles out of the shape.
    """
    n = len(points)
    if n < 5:
        return list(points)
    out = list(points)
    for _ in range(passes):
        new = list(out)
        for i in range(n):
            a = out[(i - 1) % n]
            b = out[i]
            c = out[(i + 1) % n]
            new[i] = (
                a[0] * 0.25 + b[0] * 0.5 + c[0] * 0.25,
                a[1] * 0.25 + b[1] * 0.5 + c[1] * 0.25,
            )
        out = new
    return out


def simplify_closed(points, tol: float):
    """Simplify a closed ring.

    The ring is cut at the point that is furthest from the start, so that
    it becomes an open curve that the usual simplification can handle.
    """
    n = len(points)
    if n < 8:
        return list(points)
    start = points[0]
    far = max(range(n), key=lambda i: (points[i][0] - start[0]) ** 2 + (points[i][1] - start[1]) ** 2)
    if far == 0:
        return list(points)
    opened = points[far:] + points[:far]
    simplified = simplify(opened, tol=tol)
    return simplified


def build_objects(line, W: int, H: int, sx: int, sy: int) -> dict:
    """Dynamic props and the tow truck position.

    The interactive tyres and cones are placed on the sand and gravel
    run-off areas and at the exit of a few corners. The artwork already
    contains painted tyre stacks in several places, so the interactive
    ones are deliberately kept away from those.
    """
    props = []

    # Tyres on the sand run-offs, where a car that runs wide will find
    # them. The sand areas are the light, warm patches of the artwork.
    sand_spots = find_sand_spots(line, W, H)
    for i, (x, y) in enumerate(sand_spots):
        props.append({
            "kind": "tire",
            "x": round(x / W, 5),
            "y": round(y / H, 5),
            "angle": 0,
        })
        if i % 2 == 0:
            props.append({
                "kind": "cone",
                "x": round((x + 34) / W, 5),
                "y": round((y + 18) / H, 5),
                "angle": 0,
            })

    # Cones marking the inside of the sharpest corners.
    for x, y in find_corner_apexes(line, W, H):
        props.append({
            "kind": "cone",
            "x": round(x / W, 5),
            "y": round(y / H, 5),
            "angle": 0,
        })

    # The tow truck waits on a straight that is well away from the start
    # line, so that the cars have to drive to it rather than setting off
    # already on top of it.
    tow_idx, tow_angle = find_tow_truck_spot(line, sx, sy)
    tow = line[tow_idx]
    tow_truck = {
        "x": round(tow[0] / W, 5),
        "y": round(tow[1] / H, 5),
        "angle": round(tow_angle, 4),
        "platform": {"width": 0.05, "length": 0.028},
    }
    return {"props": props, "towTruck": tow_truck}


def find_tow_truck_spot(line, sx: int, sy: int):
    """Find a straight section of the racing line for the tow truck.

    The truck goes on the straightest stretch of the circuit that is a
    good distance away from the start line, so that the race to reach it
    covers a good part of the track.
    """
    n = len(line)
    if n < 20:
        return 0, 0.0

    # Score every point by how straight the road is around it and how far
    # it is from the start line.
    best = None
    best_score = -1e18
    for i in range(n):
        # The straightness: the angle between the line 12 points either
        # side of this one.
        before = line[(i - 12) % n]
        after = line[(i + 12) % n]
        v1 = (before[0] - line[i][0], before[1] - line[i][1])
        v2 = (after[0] - line[i][0], after[1] - line[i][1])
        n1 = math.hypot(*v1)
        n2 = math.hypot(*v2)
        if n1 < 1e-6 or n2 < 1e-6:
            continue
        cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)
        straight = (cos + 1) / 2  # 1 is perfectly straight
        distance = math.hypot(line[i][0] - sx, line[i][1] - sy)
        if distance < 60:
            continue
        score = straight * 3.0 + min(distance, 220) / 220.0
        if score > best_score:
            best_score = score
            best = i

    if best is None:
        best = 0
    # The heading of the truck is the direction of the road there.
    p0 = line[(best - 3) % n]
    p1 = line[(best + 3) % n]
    angle = math.atan2(p1[1] - p0[1], p1[0] - p0[0])
    return best, angle


current_track = 1


def find_sand_spots(line, W: int, H: int) -> list[tuple[int, int]]:
    """Points on the racing line that sit on the sand run-off.

    The sand is the warm, bright area of the artwork; the racing line
    only passes close to it at the run-off of a corner. The spots are
    taken from the sand region of the mask metadata instead, which is
    exact.
    """
    mask, _meta = load_mask(current_track)
    sand = mask == ID["sand"]
    ys, xs = np.nonzero(sand)
    if len(ys) == 0:
        return []
    spots = []
    for i in range(0, len(ys), max(1, len(ys) // 6)):
        spots.append((int(xs[i]), int(ys[i])))
    return spots


def find_corner_apexes(line, W: int, H: int) -> list[tuple[int, int]]:
    """The inside of the sharpest corners of the racing line.

    These are the points where the line turns the most between two
    consecutive samples, which is where a cone would naturally sit.
    """
    if len(line) < 9:
        return []
    apexes = []
    n = len(line)
    for i in range(n):
        a = line[(i - 3) % n]
        b = line[i]
        c = line[(i + 3) % n]
        v1 = (b[0] - a[0], b[1] - a[1])
        v2 = (c[0] - b[0], c[1] - b[1])
        n1 = math.hypot(*v1)
        n2 = math.hypot(*v2)
        if n1 < 1e-6 or n2 < 1e-6:
            continue
        cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (n1 * n2)
        if cos < 0.2:  # a sharp turn
            apexes.append((int(b[0]), int(b[1])))
    # Keep only the sharpest few, spread around the circuit.
    if len(apexes) > 4:
        step = len(apexes) // 4
        apexes = apexes[::step][:4]
    return apexes


def main() -> int:
    for n in (1, 2, 3):
        build_track(n)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
