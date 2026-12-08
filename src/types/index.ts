/**
 * Shared types for RACE OR DIE.
 *
 * These types describe the *simulation* layer. Rendering and input are
 * deliberately kept separate so that the same simulation can later be
 * driven by a local player, an AI, or a networked remote player.
 */

/** Stable identifier for anything that participates in a race. */
export type EntityId = string;

/** The eight paint colours available for the vehicle. */
export type VehicleColorId =
  | 'red'
  | 'blue'
  | 'green'
  | 'yellow'
  | 'orange'
  | 'purple'
  | 'white'
  | 'black';

export const VEHICLE_COLORS: readonly VehicleColorId[] = [
  'red',
  'blue',
  'green',
  'yellow',
  'orange',
  'purple',
  'white',
  'black',
];

/** RGB hex used for the HUD, minimap markers and the car body colour. */
export const VEHICLE_COLOR_HEX: Record<VehicleColorId, number> = {
  red: 0xe23b3b,
  blue: 0x2f66d6,
  green: 0x2fb14a,
  yellow: 0xf2c314,
  orange: 0xf07b1a,
  purple: 0x8b3fc0,
  white: 0xf0f0ec,
  black: 0x1c1c20,
};

/**
 * The surface a vehicle is currently driving on.
 *
 * `void` covers the parts of the circuit that are not road at all, such
 * as the buildings and the trees; a car that ends up there is treated
 * as being on grass.
 */
export type SurfaceType = 'asphalt' | 'kerb' | 'grass' | 'sand' | 'void';

/** Per-surface driving characteristics. All values are multipliers. */
export interface SurfaceProperties {
  /** Multiplier on the vehicle's maximum speed. */
  maxSpeed: number;
  /** Multiplier on acceleration. */
  accel: number;
  /** Multiplier on tyre grip (how much lateral velocity is scrubbed). */
  grip: number;
  /** Multiplier on passive drag. */
  drag: number;
}

/** The three supported game modes. */
export type GameModeId = 'classic' | 'towrush' | 'knockout';

/** A single player's intent. Produced by input devices, consumed by controllers. */
export interface DriveInput {
  /** -1 (left) .. 1 (right). */
  steer: number;
  /** 0 .. 1 */
  throttle: number;
  /** 0 .. 1 */
  brake: number;
  /** True while the handbrake / drift button is held. */
  handbrake: boolean;
}

/** Neutral input used by AI and by vehicles that are not under control. */
export const NEUTRAL_INPUT: Readonly<DriveInput> = Object.freeze({
  steer: 0,
  throttle: 0,
  brake: 0,
  handbrake: false,
});

/** The serialisable state of a single vehicle. */
export interface VehicleState {
  id: EntityId;
  color: VehicleColorId;
  /** Position in world units. */
  x: number;
  y: number;
  /** Heading in radians, 0 = +X, increasing counter-clockwise. */
  angle: number;
  /** Forward speed in world units per second. */
  speed: number;
  /** Lateral (drift) speed in world units per second. */
  lateralSpeed: number;
  /** Angular velocity in radians per second. */
  angularVelocity: number;
  surface: SurfaceType;
  drifting: boolean;
  /** Distance travelled along the racing line, used for position ranking. */
  progress: number;
  lap: number;
  checkpointIndex: number;
  lapStartTime: number;
  bestLapTime: number;
  lastLapTime: number;
  finished: boolean;
  finishTime: number;
  eliminated: boolean;
  /** Player-facing name shown on the results screen. */
  name: string;
  isPlayer: boolean;
}

/** Immutable description of a track loaded from its JSON configuration. */
export interface TrackConfig {
  id: string;
  name: string;
  difficulty: string;
  world: { width: number; height: number; sourceImage: string; sourceSize: [number, number] };
  /**
   * The part of the world the circuit uses, in world fractions. The
   * camera is kept inside these bounds.
   */
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  camera: {
    zoom: number;
    minZoom: number;
    maxZoom: number;
    bounds: { minX: number; maxX: number; minY: number; maxY: number };
  };
  startLine: { x: number; y: number; angle: number; length: number };
  startGrid: Array<{ x: number; y: number; angle: number }>;
  gridAngle: number;
  /** Where the starting traffic light stands, in world fractions. */
  trafficLight: { x: number; y: number };
  towTruck: {
    x: number;
    y: number;
    angle: number;
    platform: { width: number; length: number };
  };
  surfaceDefaults: Record<SurfaceType, SurfaceProperties>;
}

/** A checkpoint the player must pass, in order, to validate a lap. */
export interface Checkpoint {
  x: number;
  y: number;
  r: number;
}

/** A point on the AI racing line. */
export interface Waypoint {
  x: number;
  y: number;
}

/** A closed polygon of solid barrier. */
export interface Barrier {
  type: string;
  points: Array<{ x: number; y: number }>;
}

/**
 * The surface map of a track: a square grid of cells, row major, that
 * records what the surface is in each part of the circuit.
 */
export interface SurfaceZone {
  type: 'grid';
  cells: number;
  grid: SurfaceType[][];
}

/** A dynamic prop placed on the track. */
export interface TrackProp {
  kind: 'tire' | 'cone';
  x: number;
  y: number;
  angle: number;
}

/** Everything the simulation needs to know about the current race. */
export interface RaceSetup {
  mode: GameModeId;
  trackId: string;
  laps: number;
  opponents: number;
  playerColor: VehicleColorId;
}

/** Result of a single racer once the race has finished. */
export interface RaceResultEntry {
  id: EntityId;
  name: string;
  color: VehicleColorId;
  position: number;
  totalTime: number;
  bestLap: number;
  laps: number;
  isPlayer: boolean;
  eliminated?: boolean;
}
