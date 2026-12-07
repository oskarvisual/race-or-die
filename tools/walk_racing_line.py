#!/usr/bin/env python3
"""Derive the RACE OR DIE racing line from the road network.

The road area of the track background is reduced to a one-pixel-wide
centre line by thinning. That centre line is a set of curves joined at
junctions; the racing circuit is the one curve that goes right around
the track.

The circuit is found by a **planar face traversal** of the skeleton
graph: walking the graph and always taking the most clockwise turn traces
a single face of the planar embedding, and the face with the largest
enclosed area is the infield of the circuit. The boundary of that face
is then projected back onto the centre line, which puts the racing line
in the middle of the road and on the correct side of every corner.

The paddock - the access road that runs below the main straight - is
removed from the road mask first, because it is a branch that leaves the
main straight and comes back.

Usage:
    python3 tools/walk_racing_line.py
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

# Neighbour offsets in (dy, dx), clockwise from north.
NB = [(-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1)]


def build_road(mask: np.ndarray) -> np.ndarray:
    """The drivable area, cleaned up so the road is continuous."""
    road = (mask == gt.ID["asphalt"]) | (mask == gt.ID["kerb"])
    road = gt.close_mask(road, 3)
    road = gt.open_mask(road, 2)
    road = gt.close_mask(road, 2)
    return road


def remove_paddock(road: np.ndarray, straight_y: int) -> np.ndarray:
    """Cut the paddock access road out of the road area.

    The paddock hangs off the main straight below it. It is removed by
    flooding the region *below* the straight that is *not* reachable from
    the main straight, which is exactly the paddock.
    """
    h, w = road.shape
    below = np.zeros_like(road)
    below[straight_y + 4:, :] = True

    outside = np.zeros_like(road)
    stack = [(h - 1, 0)]
    outside[h - 1, 0] = True
    while stack:
        y, x = stack.pop()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and not outside[ny, nx] and not road[ny, nx]:
                outside[ny, nx] = True
                stack.append((ny, nx))

    candidate = road & below & ~outside

    attached = np.zeros_like(road)
    stack = []
    for x in range(w):
        for y in range(straight_y - 2, straight_y + 3):
            if 0 <= y < h and road[y, x] and not attached[y, x]:
                attached[y, x] = True
                stack.append((y, x))
    while stack:
        y, x = stack.pop()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < h and 0 <= nx < w and road[ny, nx] and not attached[ny, nx]:
                attached[ny, nx] = True
                stack.append((ny, nx))

    paddock = candidate & attached
    if not paddock.any():
        return road
    out = road.copy()
    out[paddock] = False
    return out


def skeleton_graph(skel: np.ndarray):
    """Graph of the skeleton: pixel -> list of 8-connected neighbours."""
    ys, xs = np.nonzero(skel)
    pixels = set(zip(ys.tolist(), xs.tolist()))

    def nbrs(p):
        y, x = p
        out = []
        for dy, dx in NB:
            q = (y + dy, x + dx)
            if q in pixels:
                out.append(q)
        return out

    return {p: nbrs(p) for p in pixels}


def prune_skeleton_branches(skel: np.ndarray, max_branch: int = 26) -> np.ndarray:
    """Delete the short branches that stick out of the centre line.

    The thinning of a wide road leaves little branches where the road
    widens or where a decoration sits on it. A branch is found by walking
    from every dead end until it reaches a junction; if it is short it is
    removed, because it is never part of the racing circuit.
    """
    out = skel.copy()
    for _ in range(6):
        ys, xs = np.nonzero(out)
        pixels = set(zip(ys.tolist(), xs.tolist()))
        degree = {
            p: sum(
                1
                for dy, dx in NB
                if (p[0] + dy, p[1] + dx) in pixels
            )
            for p in pixels
        }
        ends = [p for p in pixels if degree[p] == 1]
        removed = False
        for end in ends:
            branch = [end]
            prev = None
            cur = end
            while True:
                nxts = [
                    q
                    for q in (
                        (cur[0] + dy, cur[1] + dx)
                        for dy, dx in NB
                    )
                    if q in pixels and q != prev
                ]
                if not nxts:
                    break
                nxt = nxts[0]
                if degree[nxt] != 2:
                    # Reached a junction: this branch ends here.
                    break
                branch.append(nxt)
                prev, cur = cur, nxt
                if len(branch) > max_branch:
                    break
            if len(branch) <= max_branch and branch:
                for p in branch:
                    out[p[0], p[1]] = False
                removed = True
        if not removed:
            break
    return out


def dir_index(dy: int, dx: int) -> int:
    for i, (by, bx) in enumerate(NB):
        if by == dy and bx == dx:
            return i
    return 0


def face_walk(graph, start: tuple[int, int], first: tuple[int, int],
              clockwise: bool):
    """Trace one face of the planar graph starting with the edge
    `start -> first`."""
    path = [start, first]
    cur = first
    d_in = dir_index(start[0] - cur[0], start[1] - cur[1])
    d = (d_in + 1) % 8 if clockwise else (d_in - 1) % 8
    guard = 0
    while guard < 400000:
        guard += 1
        found = None
        for _ in range(8):
            dy, dx = NB[d]
            q = (cur[0] + dy, cur[1] + dx)
            if q in graph.get(cur, ()):
                found = q
                break
            d = (d + 1) % 8 if clockwise else (d - 1) % 8
        if found is None:
            break
        path.append(found)
        d_in = dir_index(cur[0] - found[0], cur[1] - found[1])
        d = (d_in + 1) % 8 if clockwise else (d_in - 1) % 8
        cur = found
        if cur == start and len(path) > 2:
            break
    return path


def polygon_area(points: list[tuple[int, int]]) -> float:
    """Signed area of a polygon given as (row, col) points."""
    if len(points) < 3:
        return 0.0
    area = 0.0
    n = len(points)
    for i in range(n):
        y0, x0 = points[i]
        y1, x1 = points[(i + 1) % n]
        area += x0 * y1 - x1 * y0
    return area / 2.0


def all_faces(graph):
    """Every face of the planar graph, each as a list of pixels."""
    faces = []
    seen: set[frozenset] = set()
    for p, nbrs in graph.items():
        for q in nbrs:
            for clockwise in (True, False):
                face = face_walk(graph, p, q, clockwise)
                if len(face) < 4:
                    continue
                edges = frozenset(
                    (min(face[i], face[i + 1]), max(face[i], face[i + 1]))
                    for i in range(len(face) - 1)
                )
                if edges in seen:
                    continue
                seen.add(edges)
                faces.append(face)
                break
    return faces


def project_to_skeleton(boundary: list[tuple[int, int]],
                        skel: np.ndarray) -> list[tuple[float, float]]:
    """Move every boundary point onto the nearest skeleton pixel."""
    ys, xs = np.nonzero(skel)
    if len(ys) == 0:
        return []
    out: list[tuple[float, float]] = []
    for (y, x) in boundary:
        d = (ys - y) ** 2 + (xs - x) ** 2
        i = int(np.argmin(d))
        out.append((float(xs[i]), float(ys[i])))
    return out


def remove_spurs(line, window: int = 12) -> list[tuple[float, float]]:
    """Remove short back-and-forth spurs from the traced line."""
    if len(line) < window * 3:
        return line
    out = list(line)
    changed = True
    guard = 0
    while changed and guard < 60:
        guard += 1
        changed = False
        for i in range(window, len(out) - window):
            a = out[i - window]
            b = out[i + window]
            if math.hypot(b[0] - a[0], b[1] - a[1]) < window * 2.6:
                del out[i]
                changed = True
                break
    return out


def main() -> int:
    for n in (1, 2,  3):
        mask, meta = gt.load_mask(n)
        H, W = mask.shape
        scale = meta.get("maskScale", 4)
        sx_src, sy_src = meta["startLineSource"]
        straight_y = int(round(sy_src / scale))

        road = build_road(mask)
        road = gt.largest_component(road)
        road = remove_paddock(road, straight_y)
        road = gt.largest_component(road)

        skel = gt.skeletonize(road)
        # The little branches that stick out of the centre line are
        # removed first, so that the circuit can be traced cleanly.
        skel = prune_skeleton_branches(skel)
        graph = skeleton_graph(skel)
        faces = all_faces(graph)
        if not faces:
            print(f"track{n}: no faces")
            continue

        # The circuit is the face with the largest enclosed area.
        best = max(faces, key=lambda f: abs(polygon_area(f)))
        print(f"track{n}: circuit face {len(best)} points, area {abs(polygon_area(best)):.0f}")

        # The boundary of the face runs along one side of the road; the
        # centre line is the skeleton, so the boundary is snapped onto it.
        line = project_to_skeleton(best, skel)
        line = gt.smooth(line, passes=5)
        line = gt.resample(line, spacing=1.6)
        line = remove_spurs(line, window=22)

        # Rotate the loop so it begins at the start line.
        sx = int(round(sx_src / scale))
        sy = straight_y
        if len(line) > 2:
            best_i, best_d = 0, None
            for i, p in enumerate(line):
                d = (p[0] - sx) ** 2 + (p[1] - sy) ** 2
                if best_d is None or d < best_d:
                    best_d = d
                    best_i = i
            line = line[best_i:] + line[:best_i]

        # The cars drive away from the pits, so the racing line has to run
        # from the start line towards the right hand side of the track.
        if len(line) > 2 and line[3][0] < line[0][0]:
            line = list(reversed(line))
        if len(line) > 2:
            line.append(line[0])

        vis = np.zeros((H, W, 3), dtype=np.uint8)
        vis[road] = (55, 55, 55)
        for (x, y) in line:
            xi, yi = int(round(x)), int(round(y))
            if 0 <= yi < H and 0 <= xi < W:
                vis[yi, xi] = (0, 220, 255)
        Image.fromarray(vis).resize((W * 2, H * 2), Image.NEAREST).save(
            PROJECT / "tools" / f"walk-0{n}.png"
        )

        out_dir = PROJECT / "tools" / "racing-lines"
        out_dir.mkdir(parents=True, exist_ok=True)
        payload = {
            "sourceSize": [W * scale, H * scale],
            "maskScale": scale,
            "startLine": [sx_src, sy_src],
            "points": [
                [int(round(x * scale)), int(round(y * scale))] for (x, y) in line
            ],
        }
        (out_dir / f"track-0{n}.json").write_text(json.dumps(payload, indent=1))
        print(f"   wrote tools/racing-lines/track-0{n}.json ({len(line)} points)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
