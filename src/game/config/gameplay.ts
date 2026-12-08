/**
 * Central gameplay configuration for RACE OR DIE.
 *
 * Every tuning value the game uses lives here so that balance changes are
 * a single-file edit. Values are grouped by system; the vehicle section
 * holds the arcade handling model shared by the player and the AI.
 */

import type { GameModeId, SurfaceProperties, SurfaceType } from '../../types';

/** Fixed simulation timestep in seconds (60 Hz). */
export const FIXED_TIMESTEP = 1 / 60;

/** Maximum number of frames the simulation will catch up in one update. */
export const MAX_FRAME_DELTA = 0.25;

/** Physics engine configuration. */
export const PHYSICS = {
  /** Matter.js engine gravity. Arcade top-down driving uses no gravity. */
  gravity: { x: 0, y: 0, scale: 0 },
  /** Fixed physics step, in milliseconds. */
  step: 1000 / 60,
  /** How many physics steps Phaser may run per frame. */
  maxSubSteps: 3,
} as const;

/**
 * Arcade vehicle handling model.
 *
 * These are expressed in world units (the world is 9000 units across) and
 * seconds. The model is deliberately simple and heavily damped so that the
 * car feels weighty but remains controllable.
 */
export const VEHICLE = {
  /**
   * Collision body half-extents, in world units.
   *
   * The road on the main straight is about 88 units wide, so a car that
   * is 36 units wide takes up a bit over a third of it - the way a car
   * looks on a toy circuit.
   */
  halfWidth: 40,
  halfLength: 68,

  /** Top speed on asphalt, world units per second. */
  maxSpeed: 960,
  /** Speed the car falls back to from a maximum, in units/s^2. */
  reverseMaxSpeed: 440,

  /** Acceleration on asphalt, units/s^2. */
  acceleration: 1560,
  /** Braking deceleration, units/s^2. */
  braking: 2240,
  /** Deceleration when coasting, units/s^2. */
  engineDrag: 340,
  /** Extra rolling resistance. */
  rollingResistance: 50,

  /** Steering rate at low speed, radians per second. */
  steerRateLow: 3.0,
  /** Steering rate at high speed, radians per second. */
  steerRateHigh: 2.6,
  /** Speed at which steering transitions from low to high. */
  steerSpeedBlend: 960,

  /** How much of the lateral velocity is scrubbed per second on asphalt. */
  lateralGrip: 9.5,
  /** Lateral grip while drifting (much lower). */
  driftGrip: 1.5,
  /** Steering authority multiplier while drifting. */
  driftSteerBoost: 1.35,
  /** Extra forward thrust while drifting. */
  driftThrust: 540,
  /** Minimum speed required to start a drift. */
  driftMinSpeed: 270,

  /**
   * The grip of the tyres, as the sideways acceleration the car can
   * hold, in world units per second squared.
   *
   * This is what makes the car drive rather than slide: the sideways
   * velocity is scrubbed off at this rate, so a corner has to be taken
   * slowly enough for the tyres to hold.
   */
  gripAcceleration: 2400,
  /**
   * How much of the grip is left when the car is drifting. The handbrake
   * takes most of it away, which is what makes the car slide.
   */
  driftGripFactor: 0.12,
  /**
   * The sideways acceleration a car can hold at full speed. It is what
   * sets the fastest speed a corner can be taken at.
   */
  corneringGrip: 2100,

  /**
   * How hard the traction works towards the wanted speed, as a fraction
   * of the difference in speed. The bigger this is, the more the car
   * feels like it is on rails.
   */
  tractionGain: 2.4,

  /** Body restitution (bounciness) on collisions. */
  restitution: 0.28,
  /** Body friction against the world. */
  friction: 0.04,
  /**
   * The body's density. It is chosen so that the car weighs one unit,
   * which keeps the force arithmetic in the controller simple.
   */
  density: 0.0001,
  /** Extra impulse applied to other bodies when this vehicle hits them. */
  collisionPush: 0.42,

  /** Seconds of "stuck" detection before the vehicle is nudged free. */
  stuckTimeout: 4.0,
  /** Speed above which the vehicle is considered moving. */
  movingSpeed: 86,
} as const;

/** Default surface behaviour. Track configs may override these. */
export const DEFAULT_SURFACES: Record<SurfaceType, SurfaceProperties> = {
  asphalt: { maxSpeed: 1.0, accel: 1.0, grip: 1.0, drag: 1.0 },
  kerb: { maxSpeed: 0.93, accel: 0.92, grip: 0.82, drag: 1.05 },
  grass: { maxSpeed: 0.56, accel: 0.46, grip: 0.62, drag: 1.75 },
  sand: { maxSpeed: 0.44, accel: 0.34, grip: 0.46, drag: 2.5 },
  // Off the road entirely: treated like grass, but a little worse.
  void: { maxSpeed: 0.48, accel: 0.4, grip: 0.55, drag: 1.95 },
};

/** How the surface under a vehicle is sampled. */
export const SURFACE_SAMPLE = {
  /** Radius in world units around the vehicle used to classify the surface. */
  radius: 12,
} as const;

/**
 * Camera behaviour.
 *
 * The view is from a helicopter: high enough to see a good part of the
 * circuit at once, so that the player can read the corners ahead and
 * where the other cars are. The zoom is well below one, which means the
 * camera shows a large slice of the world.
 */
export const CAMERA = {
  /**
   * The default zoom. Below one, because the camera is looking down from
   * a height: at 0.4 the visible area is about 3200x1800 world units,
   * which is a good part of the circuit without the whole of it.
   */
  defaultZoom: 0.18,
  /** The lowest the player may zoom out. */
  minZoom: 0.12,
  /** The highest the player may zoom in. */
  maxZoom: 0.45,
  /** How quickly the camera catches up to the player, per second. */
  followLerp: 5.5,
  /**
   * How close to the edge of the picture the car may get, in world
   * units. The camera follows with a lag so that the view feels like a
   * helicopter, but the lag is capped so that the car is always on
   * screen.
   */
  carMargin: 700,
  /**
   * How far the camera looks ahead of the player, as a fraction of the
   * visible width. The helicopter view is high enough that the player can
   * see the corner, so this is small.
   */
  lookAhead: 0.07,
  /** Camera shake decay, per second. */
  shakeDecay: 3.4,
  /** Maximum camera shake offset, in world units. */
  maxShake: 26,
} as const;

/** Traffic light countdown timing, in seconds. */
export const COUNTDOWN = {
  /** Delay before the first red light appears. */
  lead: 0.6,
  /** Time between successive lights. */
  step: 0.85,
  /** How long the green light stays up. */
  green: 0.55,
  /** How long the "GO!" banner is displayed. */
  goBanner: 1.05,
  /** Total number of red lights. */
  lights: 3,
} as const;

/** Race mode rules. */
export const MODES: Record<
  GameModeId,
  {
    id: GameModeId;
    name: string;
    description: string;
    /** Whether the mode uses a lap counter. */
    usesLaps: boolean;
    /** Seconds between Knockout eliminations. */
    eliminationInterval?: number;
    /** How long before the first elimination happens. */
    firstEliminationDelay?: number;
  }
> = {
  classic: {
    id: 'classic',
    name: 'Classic Race',
    description: 'Race the clock over the full distance. First to finish wins.',
    usesLaps: true,
  },
  towrush: {
    id: 'towrush',
    name: 'Tow Rush',
    description: 'Everyone starts together. First car onto the tow truck wins.',
    usesLaps: false,
  },
  knockout: {
    id: 'knockout',
    name: 'Knockout',
    description: 'Last car standing wins. Every 20 seconds, last place is out.',
    usesLaps: false,
    eliminationInterval: 20,
    firstEliminationDelay: 20,
  },
};

/** AI behaviour tuning. */
export const AI: {
  lookAheadDistance: number;
  scanDistance: number;
  scanPoints: number;
  cornerGrip: number;
  lookAheadTime: number;
  rejoinDistance: number;
  steerGain: number;
  straightThrottle: number;
  cornerThrottle: number;
  cornerBrakeSpeed: number;
  driftSpeed: number;
  driftSteerThreshold: number;
  skillVariance: number;
  recoveryTime: number;
} = {
  /** How far ahead the AI looks for its next waypoint, in world units. */
  lookAheadDistance: 120,
  /** How far ahead the AI scans for a corner, in world units. */
  scanDistance: 260,
  /** Number of waypoints considered as "the corner". */
  scanPoints: 26,
  /**
   * The lateral acceleration the tyres can sustain, in world units per
   * second squared. It sets how fast a car can be driven through a
   * corner of a given radius.
   */
  cornerGrip: 340,
  /**
   * How far ahead the driver looks, in seconds of travel. The look-ahead
   * distance is this multiplied by the speed, so the driver always
   * prepares for the corner about the same time before it arrives.
   */
  lookAheadTime: 0.62,
  /**
   * How far the AI may stray from the racing line before it gives up
   * racing and starts driving back onto the track, in world units.
   */
  rejoinDistance: 120,
  /** Steering gain when following the line. */
  steerGain: 1.7,
  /** Throttle applied on a straight. */
  straightThrottle: 1.0,
  /** Throttle applied while braking for a corner. */
  cornerThrottle: 0.2,
  /** The slowest the AI will drive through a corner. */
  cornerBrakeSpeed: 195,
  /** Speed at which the AI starts drifting. */
  driftSpeed: 300,
  /** Steering amount that triggers a drift. */
  driftSteerThreshold: 0.5,
  /** Per-AI random multiplier applied to speed decisions. */
  skillVariance: 0.09,
  /** How long the AI keeps recovering after a spin, in seconds. */
  recoveryTime: 1.2,
};

/** Visual effect limits, protecting the frame rate. */
export const EFFECTS = {
  /** Maximum number of persistent skid marks kept on the track. */
  maxSkidMarks: 220,
  /** Maximum simultaneous particle emitters per vehicle. */
  maxParticles: 90,
  /** Maximum confetti particles in the victory burst. */
  maxConfetti: 140,
  /** Lifetime of a single skid mark, in milliseconds. */
  skidLifetime: 4200,
} as const;

/** Difficulty presets for the number of laps the player may choose. */
export const LAP_OPTIONS = [1, 2, 3, 4, 5] as const;
export const DEFAULT_LAPS = 3;
export const MAX_OPPONENTS = 7;
export const DEFAULT_OPPONENTS = 3;

/** Grid spacing, in world units. */
export const GRID = {
  rowSpacing: 52,
  columnSpacing: 46,
} as const;
