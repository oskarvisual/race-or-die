/**
 * Surface detection.
 *
 * The surface a vehicle is driving on is read from the track's surface
 * grid: a coarse map of the circuit where each cell records whether the
 * cell is road, kerb, grass or sand. The grid is generated from the
 * artwork by tools/generate_tracks.py.
 */

import type { SurfaceType } from '../../types';

/** One surface grid: a square of cells, row major. */
export interface SurfaceGrid {
  type: 'grid';
  cells: number;
  grid: SurfaceType[][];
}

export interface SurfaceMap {
  /** Which surface is at a given world position. */
  at(x: number, y: number): SurfaceType;
}

/**
 * Build a surface lookup from the track's surface grid.
 *
 * `worldWidth` and `worldHeight` are the size of the world in world
 * units; the grid covers the whole of it.
 */
export function buildSurfaceMap(
  zones: readonly { type: string; cells?: number; grid?: SurfaceType[][] }[],
  worldWidth: number,
  worldHeight: number,
): SurfaceMap {
  const gridZone = zones.find((z) => z.type === 'grid' && z.grid);
  if (!gridZone || !gridZone.grid || !gridZone.cells) {
    return { at: () => 'asphalt' };
  }

  const cells = gridZone.cells;
  const grid = gridZone.grid;
  const cellW = worldWidth / cells;
  const cellH = worldHeight / cells;

  return {
    at(x: number, y: number): SurfaceType {
      const gx = Math.floor(x / cellW);
      const gy = Math.floor(y / cellH);
      if (gx < 0 || gy < 0 || gx >= cells || gy >= cells) {
        return 'asphalt';
      }
      const value = grid[gy][gx];
      // Buildings and other non-drivable areas are treated as grass:
      // they slow a car down rather than letting it drive on.
      if (value === 'void') {
        return 'grass';
      }
      return value;
    },
  };
}
