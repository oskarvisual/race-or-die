#!/usr/bin/env python3
"""Extract the RACE OR DIE racing line from the road mask.

The racing line is built from the road's **skeleton**, but the skeleton is
computed with a *morphological thinning of the distance transform ridge*,
which produces a clean, thin, connected curve for a wide road - unlike
Zhang-Suen thinning of the raw mask, which fragments.

The steps are:

1.  Compute the Euclidean distance transform of the drivable area.
2.  Take the local maxima ridge of that transform (the medial axis).
3.  Prune the ridge: keep only the pixels that are strict local maxima in
    at least two opposite directions, which removes the noise branches.
4.  Walk the resulting graph from the point nearest the start line,
    always taking the branch that leads furthest, until the loop closes.
5.  Smooth and resample the loop into the AI racing line.

Usage:
    python3 tools/trace_racing_line.py
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
from PIL import Image

PROJECT = Path(__file__).resolve().parents[1]
MASKS = PROJECT / "tools" / "track-masks"

import importlib.util  # noqa: E402

spec = importlib.util.spec_from_file_location(
    "gt", PROJECT / "tools" / "generate_tracks.py"
)
gt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gt)


def ridge_of_transform(dist: np.ndarray, mask: np.ndarray) -> np.ndarray:
    """Local maxima ridge of the distance transform."""
    p = np.pad(dist, 1, mode="constant", constant_values=0.0)
    h, w = dist.shape
    dirs = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]

    def at(dy, dx):
        return p[1 + dy: 1 + dy + h, 1 + dx: 1 + dx + w]

    # A pixel is on the ridge when it is >= its neighbours along at least
    # one axis (4-neighbourhood ridge, which is much cleaner than the
    # 8-neighbourhood version).
    up, down = at(-1, 0), at(1, 0)
    left, right = at(0, -1), at(0, 1)
    ridge = ((dist >= up) & (dist >= down)) | ((dist >= left) & (dist >= right))
    ridge &= mask & (dist > 0.5)
    return ridge


def prune_ridge(ridge: np.ndarray, dist: np.ndarray) -> np.ndarray:
    """Remove short spurs from the ridge.

    A ridge pixel is removed when a neighbouring ridge pixel has a clearly
    greater distance value, which means the pixel is a stub hanging off the
    main medial axis.
    """
    h, w = ridge.shape
    p = np.pad(ridge.astype(np.uint8), 1, mode="constant", constant_values=0)
    dp = np.pad(dist, 1, mode="constant", constant_values=0.0)

    def at(arr, dy, dx):
        return arr[1 + dy: 1 + dy + h, 1 + dx: 1 + dx + w]

    dirs = [(-1, 0), (1, 0), (0, -1), (0, 1), (-1, -1), (-1, 1), (1, -1), (1, 1)]
    out = ridge.copy()
    for _ in range(3):
        stronger = np.zeros_like(out)
        for dy, dx in dirs:
            nd = at(dp, dy, dx)
            nr = at(p, dy, dx).astype(bool)
            stronger |= nr & (nd > dist + 1.0)
        out = ridge & ~stronger
        ridge = out
    return out


def skeleton_graph(skel: np.ndarray):
    """Build a graph of the thinned skeleton.

    Returns the pixel list and an adjacency dict. Branch pixels are those
    with more than two neighbours.
    """
    pts = list(zip(*np.nonzero(skel)))
    index = {p: i for i, p in enumerate(pts)}
    h, w = skel.shape
    adj: dict[int, list[int]] = {i: [] for i in range(len(pts))}
    for (y, x) in pts:
        i = index[(y, x)]
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                q = (y + dy, x + dx)
                j = index.get(q)
                if j is not None:
                    adj[i].append(j)
    return pts, adj


def longest_cycle_through(pts, adj, start_node: int, budget: int = 250000):
    """Find the longest simple cycle through `start_node`.

    The road network of a circuit is a set of curves joined at branch
    points. A depth-first search enumerates the cycles through the start
    node; the longest one is the racing circuit. The search is bounded so
    that a pathological network cannot run forever.
    """
    n = len(pts)
    if n < 8:
        return None

    best: list[int] = []
    steps = [0]

    def dfs(u: int, path: list[int], on_path: set[int]) -> None:
        nonlocal best
        steps[0] += 1
        if steps[0] > budget:
            return
        if len(path) > len(best):
            best = list(path)
        for v in adj[u]:
            if v == start_node:
                if len(path) > 8 and len(path) > len(best):
                    best = list(path)
                continue
            if v in on_path:
                continue
            on_path.add(v)
            path.append(v)
            dfs(v, path, on_path)
            path.pop()
            on_path.discard(v)

    dfs(start_node, [start_node], {start_node})
    return best if len(best) > 8 else None


def order_cycle(nodes: list[int], adj, pts) -> list[tuple[int, int]]:
    """Order the nodes of a cycle into a continuous ring.

    A node may have more than two neighbours inside the cycle when the
    cycle passes through a branch point, so the continuation is chosen by
    heading: the neighbour that best continues the current direction.
    """
    if not nodes:
        return []
    node_set = set(nodes)
    # Prefer a node with exactly two in-cycle neighbours as the start.
    start = None
    for n in nodes:
        if len([v for v in adj[n] if v in node_set]) == 2:
            start = n
            break
    if start is None:
        start = nodes[0]

    ring = [start]
    used = {start}
    cur = start
    prev_pos = None
    while True:
        inside = [v for v in adj[cur] if v in node_set and v not in used]
        if not inside:
            break
        if prev_pos is not None:
            vx = pts[cur][0] - prev_pos[0]
            vy = pts[cur][1] - prev_pos[1]

            def score(v):
                dot = vx * (pts[v][0] - pts[cur][0]) + vy * (pts[v][1] - pts[cur][1])
                return -dot

            inside.sort(key=score)
        nxt = inside[0]
        ring.append(nxt)
        used.add(nxt)
        prev_pos = pts[cur]
        cur = nxt
        if len(ring) > len(nodes) + 2:
            break
    return [pts[n] for n in ring]


def walk_loop(ridge: np.ndarray, dist: np.ndarray, start: tuple[int, int]):
    """Walk the ridge from `start` (row, col), closing the loop.

    The ridge is a *band* rather than a single-pixel line, so at each step
    the walker prefers the neighbour that is deepest inside the road (the
    largest distance value) and that continues the current heading. That
    combination pulls the path onto the centre line of the road.
    """
    h, w = ridge.shape
    pts = set(zip(*np.nonzero(ridge)))

    def nbrs(p):
        y, x = p
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                if dy == 0 and dx == 0:
                    continue
                q = (y + dy, x + dx)
                if q in pts:
                    yield q

    cur = start
    path = [cur]
    prev = None
    seen_count: dict[tuple[int, int], int] = {}
    for _ in range(60000):
        cands = list(nbrs(cur))
        if not cands:
            break
        if prev is not None:
            vy, vx = cur[0] - prev[0], cur[1] - prev[1]
            vlen = math.hypot(vy, vx) or 1.0
            vy, vx = vy / vlen, vx / vlen

            def score(q):
                # Straightness dominates; depth into the road breaks ties.
                dot = vy * (q[0] - cur[0]) + vx * (q[1] - cur[1])
                return (-dot * 4.0 + dist[q[0], q[1]] * 1.5)

            cands.sort(key=score)
        else:
            cands.sort(key=lambda q: -dist[q[0], q[1]])
        nxt = cands[0]
        if nxt == start and len(path) > 8:
            break
        seen_count[nxt] = seen_count.get(nxt, 0) + 1
        if seen_count[nxt] > 3:
            break
        path.append(nxt)
        prev, cur = cur, nxt
    return path


def thin_band(band: np.ndarray) -> np.ndarray:
    """Thin a ridge band to a one-pixel-wide line (Zhang-Suen)."""
    img = band.astype(np.uint8).copy()
    h, w = img.shape
    p = np.pad(img, 1, mode='constant', constant_values=0)

    def nbr(offset):
        dy, dx = offset
        return p[1 + dy: 1 + dy + h, 1 + dx: 1 + dx + w]

    changed = True
    guard = 0
    while changed and guard < 100:
        guard += 1
        changed = False
        for step in (0, 1):
            P2, P3, P4, P5, P6, P7, P8, P9 = (
                nbr((-1, 0)), nbr((-1, 1)), nbr((0, 1)), nbr((1, 1)),
                nbr((1, 0)), nbr((1, -1)), nbr((0, -1)), nbr((-1, -1)),
            )
            B = P2 + P3 + P4 + P5 + P6 + P7 + P8 + P9
            seq = [P2, P3, P4, P5, P6, P7, P8, P9, P2]
            T = np.zeros((h, w), dtype=np.uint8)
            for i in range(8):
                T += ((seq[i] == 0) & (seq[i + 1] == 1)).astype(np.uint8)
            cond = (img == 1) & (B >= 2) & (B <= 6) & (T == 1)
            if step == 0:
                cond &= ((P2 * P4 * P6) == 0) & ((P4 * P6 * P8) == 0)
            else:
                cond &= ((P2 * P4 * P8) == 0) & ((P2 * P6 * P8) == 0)
            if cond.any():
                img[cond] = 0
                changed = True
            p = np.pad(img, 1, mode='constant', constant_values=0)
    return img.astype(bool)


def main() -> int:
    for n in (1, 2, 3):
        mask, meta = gt.load_mask(n)
        H, W = mask.shape
        driv = (mask == gt.ID["asphalt"]) | (mask == gt.ID["kerb"])
        driv = gt.close_mask(driv, 1)
        driv = gt.open_mask(driv, 1)
        comp = gt.largest_component(driv)
        dist = gt.distance_transform(comp)
        ridge = ridge_of_transform(dist, comp)
        print(f"track{n}: ridge {int(ridge.sum())} px")
        ridge = prune_ridge(ridge, dist)
        print(f"   after prune: {int(ridge.sum())} px")

        sx, sy = meta["startLineMask"]
        thin = thin_band(ridge)
        pts, adj = skeleton_graph(thin)
        ys, xs = np.nonzero(thin)
        if len(ys) == 0:
            print("   no skeleton")
            continue
        d = (ys - sy) ** 2 + (xs - sx) ** 2
        i = int(np.argmin(d))
        start_node = i
        cycle = longest_cycle_through(pts, adj, start_node)
        if cycle is None:
            print("   no cycle found")
            continue
        ring = order_cycle(cycle, adj, pts)
        path = ring
        print(f"   cycle {len(cycle)} nodes, ring {len(path)} points")

        vis = np.zeros((H, W, 3), dtype=np.uint8)
        vis[comp] = (55, 55, 55)
        for (y, x) in path:
            if 0 <= y < H and 0 <= x < W:
                vis[y, x] = (0, 220, 255)
        Image.fromarray(vis).resize((W * 2, H * 2), Image.NEAREST).save(
            PROJECT / "tools" / f"line-0{n}.png"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
