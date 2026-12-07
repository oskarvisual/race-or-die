/**
 * Loading a track's configuration.
 *
 * A track is a set of JSON files in `public/assets/tracks/<id>/`. The
 * loader fetches them, converts the normalised coordinates into world
 * units and returns a single `TrackData` object.
 */

import type {
  Barrier,
  Checkpoint,
  SurfaceProperties,
  SurfaceType,
  SurfaceZone,
  TrackConfig,
  TrackProp,
  Waypoint,
} from '../../types';

export interface TrackData {
  config: TrackConfig;
  checkpoints: Checkpoint[];
  waypoints: Waypoint[];
  barriers: Barrier[];
  surfaces: SurfaceZone[];
  props: TrackProp[];
  /** The racing line, in world units. */
  line: Array<{ x: number; y: number }>;
}

const TRACK_BASE = 'assets/tracks';

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`could not load ${url} (${res.status})`);
  }
  return (await res.json()) as T;
}

/**
 * Load a track by id, e.g. `track-01`.
 */
export async function loadTrack(trackId: string): Promise<TrackData> {
  const base = `${TRACK_BASE}/${trackId}`;
  const [config, cpJson, wpJson, colJson, surfJson, objJson] = await Promise.all([
    fetchJson<TrackConfig>(`${base}/track.config.json`),
    fetchJson<{ checkpoints: Checkpoint[] }>(`${base}/checkpoints.json`),
    fetchJson<{ waypoints: Waypoint[] }>(`${base}/waypoints.json`),
    fetchJson<{ barriers: Barrier[] }>(`${base}/collisions.json`),
    fetchJson<{ zones: SurfaceZone[] }>(`${base}/surfaces.json`),
    fetchJson<{ props: TrackProp[]; towTruck: TrackConfig['towTruck'] }>(
      `${base}/objects.json`,
    ),
  ]);

  const world = config.world.width;
  const toWorld = (x: number, y: number) => ({ x: x * world, y: y * world });

  const checkpoints = cpJson.checkpoints.map((c) => {
    const p = toWorld(c.x, c.y);
    return { x: p.x, y: p.y, r: c.r * world };
  });

  const waypoints = wpJson.waypoints.map((w) => {
    const p = toWorld(w.x, w.y);
    return { x: p.x, y: p.y };
  });

  const barriers = colJson.barriers.map((b) => ({
    type: b.type,
    points: b.points.map((p) => {
      const w = toWorld(p.x, p.y);
      return { x: w.x, y: w.y };
    }),
  }));

  const surfaces = surfJson.zones.map((z) => ({
    type: z.type,
    cells: z.cells,
    grid: z.grid as SurfaceType[][],
  })) as SurfaceZone[];

  const props = (objJson.props ?? []).map((p) => {
    const w = toWorld(p.x, p.y);
    return { kind: p.kind, x: w.x, y: w.y, angle: p.angle };
  });

  return {
    config,
    checkpoints,
    waypoints,
    barriers,
    surfaces,
    props,
    line: waypoints,
  };
}

/** The surface properties configured for a track, with fall-back defaults. */
export function surfaceProperties(
  config: TrackConfig,
  surface: SurfaceType,
): SurfaceProperties {
  return (
    config.surfaceDefaults[surface] ?? {
      maxSpeed: 1,
      accel: 1,
      grip: 1,
      drag: 1,
    }
  );
}
