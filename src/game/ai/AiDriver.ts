/**
 * The AI driver.
 *
 * The AI is *not* a scripted animation: it produces a `DriveInput` every
 * step, exactly like a human player, and is therefore subject to the
 * same physics and the same limits. It only ever sees the track through
 * the same public information the player has - the waypoint list and the
 * state of the other cars.
 */

import type { DriveInput } from '../../types';
import { AI } from '../config/gameplay';

export interface AiWaypoint {
  x: number;
  y: number;
}

export interface AiTarget {
  /** The point the AI is currently heading towards. */
  x: number;
  y: number;
  /** Index of that point in the waypoint list. */
  index: number;
  /** How far the AI is from it. */
  distance: number;
}

export interface AiOptions {
  /** Per-driver multiplier on speed decisions. 1 = average. */
  skill?: number;
  /** Random seed offset so the drivers behave slightly differently. */
  seed?: number;
  /**
   * When set, the driver heads for this point instead of following the
   * racing line. This is how Tow Rush works: the cars drive to the tow
   * truck.
   */
  destination?: { x: number; y: number } | null;
}

/**
 * A waypoint follower with corner awareness.
 */
export class AiDriver {
  /** Index of the waypoint the driver is aiming at. */
  targetIndex = 0;
  /** How long the driver has been driving, in seconds. */
  elapsed = 0;
  /** True while the driver is recovering from a spin or a collision. */
  recovering = false;

  private readonly skill: number;
  private readonly jitterPhase: number;
  /** The point the driver is heading for, when there is one. */
  private destination: { x: number; y: number } | null;
  private recoverTimer = 0;

  constructor(
    private readonly waypoints: readonly AiWaypoint[],
    options: AiOptions = {},
  ) {
    this.skill = options.skill ?? 1;
    this.jitterPhase = (options.seed ?? 0) * 1.618;
    this.destination = options.destination ?? null;
  }

  /** The waypoint the driver is currently aiming at. */
  target(): AiTarget {
    if (this.waypoints.length === 0) {
      return { x: 0, y: 0, index: 0, distance: Infinity };
    }
    const wp = this.waypoints[this.targetIndex % this.waypoints.length];
    return { x: wp.x, y: wp.y, index: this.targetIndex, distance: 0 };
  }

  /** Advance the target to the next waypoint. */
  advance(): void {
    this.targetIndex = (this.targetIndex + 1) % Math.max(1, this.waypoints.length);
  }

  /** Send the driver to a point instead of following the racing line. */
  setDestination(destination: { x: number; y: number } | null): void {
    this.destination = destination;
  }

  /**
   * Find the driver's place on the racing line.
   *
   * The search is limited to the neighbourhood of the current target, so
   * that a section of the track where the line doubles back cannot make
   * the driver jump to a completely different part of the circuit.
   *
   * The point that is chosen is the nearest one *ahead* of the driver
   * rather than the nearest one full stop: a car that is standing behind
   * the start line has to look forward, not back at the line it is
   * waiting to cross.
   */
  snapTo(x: number, y: number): void {
    const n = this.waypoints.length;
    if (n === 0) return;
    const window = Math.min(n, 120);
    let best = this.targetIndex;
    let bestD = Infinity;
    for (let i = 0; i < window; i++) {
      const idx = (this.targetIndex + i) % n;
      const wp = this.waypoints[idx];
      const d = (wp.x - x) ** 2 + (wp.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = idx;
      }
    }
    // If the driver is nowhere near its own neighbourhood - it has been
    // pushed right off the line - then the whole list is searched.
    if (Math.sqrt(bestD) > AI.rejoinDistance * 2) {
      let globalBest = this.targetIndex;
      let globalD = Infinity;
      for (let i = 0; i < n; i++) {
        const wp = this.waypoints[i];
        const d = (wp.x - x) ** 2 + (wp.y - y) ** 2;
        if (d < globalD) {
          globalD = d;
          globalBest = i;
        }
      }
      best = globalBest;
    }
    this.targetIndex = best;
  }

  /**
   * Produce the input for this step.
   *
   * @param x the car's world position
   * @param y the car's world position
   * @param angle the car's heading
   * @param speed the car's forward speed
   */
  think(x: number, y: number, angle: number, speed: number, dt: number): DriveInput {
    this.elapsed += dt;

    if (this.waypoints.length === 0) {
      return { steer: 0, throttle: 0, brake: 0, handbrake: false };
    }

    // --- pick the waypoint to aim at ------------------------------------
    // The driver keeps track of where it is on the racing line and aims
    // at a point some distance further along it, so that it can
    // anticipate a corner rather than reacting to it.
    //
    // The current position on the line is found by searching the whole
    // list for the nearest point, which is robust even if the driver has
    // been pushed off the line.
    // The index is advanced when the driver has reached the point it was
    // on. It only ever moves forwards, which means the driver always
    // heads the way the race goes, even when it has been pushed off the
    // line or has spun round.
    //
    // The index is only allowed to advance when the driver is close to
    // the point, so that it cannot run away while the car is standing
    // still on the grid.
    const n = this.waypoints.length;
    const here = this.waypoints[this.targetIndex % n];
    const after = this.waypoints[(this.targetIndex + 1) % n];
    const hereDistance = Math.hypot(here.x - x, here.y - y);
    const afterDistance = Math.hypot(after.x - x, after.y - y);
    // The point has been passed when the driver is close to it, or when
    // the point after it is closer than the point itself - which is what
    // happens on a tight corner, where the car cuts across.
    if (hereDistance < 45 || afterDistance < hereDistance) {
      this.targetIndex = (this.targetIndex + 1) % n;
    }

    // Walk forward along the line until the look-ahead distance is
    // reached; that point is what the driver aims at. The distance
    // depends on the speed, so that the driver always looks about the
    // same amount of time ahead.
    const lookahead = Math.max(
      AI.lookAheadDistance,
      Math.abs(speed) * AI.lookAheadTime,
    );
    // The point the driver aims at. The search starts at the point the
    // driver is on and walks forwards along the line until it is out of
    // reach; that point is the one to aim at. Aiming at the point the car
    // is standing on would make it turn towards the line rather than
    // along it.
    let bestIndex = this.targetIndex;
    for (let i = 0; i < this.waypoints.length; i++) {
      const idx = (this.targetIndex + i) % this.waypoints.length;
      const wp = this.waypoints[idx];
      const d = Math.hypot(wp.x - x, wp.y - y);
      bestIndex = idx;
      if (d > lookahead) break;
    }

    // In Tow Rush the truck is parked on the racing line, so the cars
    // follow the line as usual and arrive at the truck by themselves.
    // The destination is only used to aim at the truck once the car is
    // close enough to see it.
    const aim = this.destination ?? this.waypoints[bestIndex];

    // --- steering ---------------------------------------------------------
    // Once the truck is within sight, the car makes straight for it.
    let aimPoint = aim;
    if (this.destination) {
      const toTruck = Math.hypot(this.destination.x - x, this.destination.y - y);
      if (toTruck < 220) {
        aimPoint = this.destination;
      }
    }
    // The car's heading is measured on the screen: an angle of zero
    // points up the screen. The direction to a point is a plain vector,
    // so it has to be converted: the forward vector of a car with the
    // heading `a` is (-sin a, -cos a).
    const desired = Math.atan2(-(aimPoint.x - x), -(aimPoint.y - y));
    let diff = desired - angle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    let steer = Math.max(-1, Math.min(1, diff * AI.steerGain));
    // A little personality: the drivers do not all steer identically.
    steer += Math.sin(this.elapsed * 1.7 + this.jitterPhase) * 0.05;
    // When the car is well off the racing line it steers at full lock so
    // that it gets back onto it quickly.
    const offLine = Math.hypot(aimPoint.x - x, aimPoint.y - y);
    if (offLine > 90) {
      steer = Math.sign(steer || 1) * Math.min(1, Math.abs(steer) + 0.5);
    }

    // --- corner detection --------------------------------------------------
    // The speed the driver is allowed to carry is set by how tight the
    // road is a little way ahead. The line is sampled at a fixed
    // distance and the turn between two samples gives the curvature;
    // the radius of the corner follows from it, and the speed limit is
    // the speed at which the car could still hold that radius.
    const scanStep = 14;
    const scanEnd = Math.min(this.waypoints.length, scanStep * 8);
    let tightest = 0;
    let previousAngle = 0;
    for (let i = 1; i <= scanEnd; i++) {
        const prev = this.waypoints[(bestIndex + i - 1) % this.waypoints.length];
        const cur = this.waypoints[(bestIndex + i) % this.waypoints.length];
        const a = Math.atan2(-(cur.x - prev.x), -(cur.y - prev.y));
        let turn = a - previousAngle;
        while (turn > Math.PI) turn -= Math.PI * 2;
        while (turn < -Math.PI) turn += Math.PI * 2;
        previousAngle = a;
        tightest = Math.max(tightest, Math.abs(turn));
    }

    // The radius of the tightest corner ahead, in world units.
    const step = AI.scanDistance / scanEnd;
    const radius = tightest > 0.01 ? step / tightest : 1e5;
    // The speed at which the car can hold that radius, given the grip
    // the tyres provide.
    const speedLimit = Math.min(
        AI.cornerBrakeSpeed * this.skill,
        Math.sqrt(AI.cornerGrip * Math.max(50, radius)),
    );

    // --- throttle and braking ---------------------------------------------
    let throttle = AI.straightThrottle;
    let brake = 0;
    if (speed > speedLimit) {
      brake = Math.min(1, (speed - speedLimit) / 70);
    }

    // --- drift -------------------------------------------------------------
    const drifting = speed > AI.driftSpeed && Math.abs(steer) > AI.driftSteerThreshold;

    // --- stuck -------------------------------------------------------------
    // The car is stuck when it is not going the way it wants to. That
    // covers a car wedged against a barrier and a car that has been
    // pushed into reverse by a collision. It backs out and tries again
    // rather than grinding against the barrier for ever.
    //
    // This is checked before the recovery, so that a car which is stuck
    // always gets free.
    const goingForwards = speed > 30;
    if (!goingForwards) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = 0;
    }
    if (this.stuckTimer > 1.6) {
      // Reverse away from the obstacle, and keep doing so for a moment
      // so that the car really comes free. The driver also re-finds its
      // place on the line, because a car that is wedged against a wall
      // has usually been pushed off the racing line as well.
      this.stuckTimer = 0;
      this.reversing = true;
      this.snapTo(x, y);
      return { steer: -steer, throttle: 0, brake: 1, handbrake: false };
    }
    if (this.reversing) {
      // The car is still reversing; keep at it until it has had time to
      // come free.
      this.stuckTimer += dt;
      this.snapTo(x, y);
      if (this.stuckTimer > 1.4) {
        this.stuckTimer = 0;
        this.reversing = false;
        // Once it has backed off, it drives forwards again.
        return { steer, throttle: 0.6, brake: 0, handbrake: false };
      }
      return { steer: -steer, throttle: 0, brake: 1, handbrake: false };
    }

    // --- recovery ----------------------------------------------------------
    // If the car has been pushed well off the racing line it first has
    // to get back on it; aiming at the nearest point of the line and
    // slowing down is what does that.
    const lineDistance = Math.hypot(
      this.waypoints[bestIndex].x - x,
      this.waypoints[bestIndex].y - y,
    );
    if (lineDistance > AI.rejoinDistance) {
      this.recovering = true;
      this.recoverTimer = AI.recoveryTime;
    }

    if (this.recovering) {
      this.recoverTimer -= dt;
      if (this.recoverTimer <= 0 && lineDistance < AI.rejoinDistance * 0.5) {
        this.recovering = false;
      }
      // While recovering, point back at the road and back off the power.
      return { steer: steer * 0.6, throttle: 0.4, brake: 0, handbrake: false };
    }
    // The car is facing the wrong way (spun around).
    const wrongWay = Math.abs(diff) > Math.PI * 0.62;
    if (wrongWay && Math.abs(speed) > 40) {
      this.recovering = true;
      this.recoverTimer = AI.recoveryTime;
    }


    return {
      steer: Math.max(-1, Math.min(1, steer)),
      throttle: Math.max(0, Math.min(1, throttle)),
      brake: Math.max(0, Math.min(1, brake)),
      handbrake: drifting,
    };
  }

  private stuckTimer = 0;
  /** True while the driver is reversing away from an obstacle. */
  private reversing = false;

  /** Called when the AI car collides hard with something. */
  onCollision(severity: number): void {
    if (severity > 0.5) {
      this.recovering = true;
      this.recoverTimer = AI.recoveryTime;
    }
  }
}
