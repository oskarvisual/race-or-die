/**
 * The arcade vehicle controller.
 *
 * This is the heart of the driving feel. It is deliberately *not* a
 * realistic simulation: it is a lightweight kinematic model on top of
 * Matter.js that gives a heavy, responsive, toy-like car.
 *
 * The controller owns the vehicle's physics body and applies forces
 * towards a target velocity derived from the player's input. It works
 * identically for the human player and for the AI, which means an AI
 * car is limited by exactly the same rules as a human one.
 */

import Phaser from 'phaser';
import { Matter, type MatterBody } from '../physics/matter';
import type { DriveInput, SurfaceProperties, SurfaceType } from '../../types';
import { VEHICLE } from '../config/gameplay';

/** The mass of the car. One keeps the force arithmetic simple. */
const MASS = 1;

/** The length of a physics step, in milliseconds. */
const DELTA_MS = 1000 / 60;

export interface VehicleOptions {
  /** Colour variant key, used to pick the sprite. */
  color: string;
  /** Initial position in world units. */
  x: number;
  y: number;
  /** Initial heading in radians. */
  angle: number;
  /** Display name. */
  name: string;
  /** True for the human player. */
  isPlayer: boolean;
  /** Unique id of the vehicle. */
  id: string;
}

export interface VehicleFrame {
  /** Forward speed in world units per second. */
  speed: number;
  /** Lateral (drift) speed in world units per second. */
  lateralSpeed: number;
  /** Heading in radians. */
  angle: number;
  /** Angular velocity in radians per second. */
  angularVelocity: number;
  /** True while the car is sliding. */
  drifting: boolean;
  /** Current surface. */
  surface: SurfaceType;
}

/**
 * The arcade handling model.
 *
 * It works in the car's local frame:
 *  - `forward` is the speed along the direction the car points.
 *  - `lateral` is the speed sideways; the tyres scrub it away, and
 *    while drifting it is deliberately kept so the car slides.
 */
export class VehicleController {
  readonly id: string;
  readonly name: string;
  readonly isPlayer: boolean;

  /** Forward speed, world units per second, as the game sees it. */
  speed = 0;
  /** The speed the driving model is aiming for. */
  private modelSpeed = 0;
  /** Lateral speed, world units per second. */
  lateralSpeed = 0;
  /** Heading in radians. */
  angle = 0;
  /** Angular velocity in radians per second. */
  angularVelocity = 0;
  /** True while the car is drifting. */
  drifting = false;
  /** The surface the car is currently on. */
  surface: SurfaceType = 'asphalt';

  /** True while the car is on the grid, before the lights turn green. */
  locked = true;

  /** Seconds the car has been stuck without moving. */
  stuckTimer = 0;
  /** Seconds remaining of the "recovering from a spin" state. */
  recoverTimer = 0;

  private body: MatterBody | null = null;
  private surfaceProps: SurfaceProperties;

  constructor(
    scene: Phaser.Scene,
    private readonly options: VehicleOptions,
    surfaceProps: SurfaceProperties,
  ) {
    void scene;
    this.id = options.id;
    this.name = options.name;
    this.isPlayer = options.isPlayer;
    this.angle = options.angle;
    this.surfaceProps = surfaceProps;
  }

  get x(): number {
    return this.body ? this.body.position.x : this.options.x;
  }

  get y(): number {
    return this.body ? this.body.position.y : this.options.y;
  }

  /** Attach a physics body to the controller. */
  setBody(body: MatterBody): void {
    this.body = body;
  }

  get physicsBody(): MatterBody | null {
    return this.body;
  }

  /** Update the surface the car is driving on. */
  setSurface(surface: SurfaceType, props: SurfaceProperties): void {
    this.surface = surface;
    this.surfaceProps = props;
  }

  /** Teleport the car (used by the reset key and by the countdown). */
  reset(x: number, y: number, angle: number): void {
    this.speed = 0;
    this.modelSpeed = 0;
    this.lateralSpeed = 0;
    this.angularVelocity = 0;
    this.drifting = false;
    this.angle = angle;
    this.stuckTimer = 0;
    this.recoverTimer = 0;
    if (this.body) {
      Matter.Body.setPosition(this.body, { x, y });
      Matter.Body.setAngle(this.body, angle);
      Matter.Body.setVelocity(this.body, { x: 0, y: 0 });
      Matter.Body.setAngularVelocity(this.body, 0);
    }
  }

  /**
   * Advance the vehicle by one fixed step.
   *
   * @param input the player's intent
   * @param dt the fixed timestep in seconds
   */
  update(input: DriveInput, dt: number): void {
    if (!this.body || this.locked) {
      return;
    }

    const props = this.surfaceProps;

    // ---- steering ----------------------------------------------------
    const speedAbs = Math.abs(this.speed);
    // Steering authority drops off with speed so the car feels planted
    // at high velocity.
    const blend = Math.min(1, speedAbs / VEHICLE.steerSpeedBlend);
    const steerRate =
      VEHICLE.steerRateLow +
      (VEHICLE.steerRateHigh - VEHICLE.steerRateLow) * blend;

    // The car only turns while it is rolling; a stationary car can be
    // turned on the spot when reversing.
    const moveAuthority = Math.min(1, speedAbs / 60);

    let steerInput = input.steer;
    if (this.drifting) {
      steerInput *= VEHICLE.driftSteerBoost;
    }
    // Surface grip scales how much steering actually turns the car.
    const gripFactor = 0.55 + 0.45 * props.grip;

    const targetAngular = steerInput * steerRate * moveAuthority * gripFactor;
    // Angular velocity is smoothed so the car does not snap between angles.
    const angularLerp = 1 - Math.exp(-14 * dt);
    this.angularVelocity += (targetAngular - this.angularVelocity) * angularLerp;
    this.angle += this.angularVelocity * dt;

    // ---- throttle / brake --------------------------------------------
    const maxSpeed = VEHICLE.maxSpeed * props.maxSpeed;
    if (input.throttle > 0) {
      const accel = VEHICLE.acceleration * props.accel * input.throttle;
      this.modelSpeed += accel * dt;
    }
    if (input.brake > 0) {
      if (this.modelSpeed > 0) {
        this.modelSpeed -= VEHICLE.braking * props.accel * input.brake * dt;
      } else {
        // Reverse.
        this.modelSpeed -= VEHICLE.acceleration * 0.55 * props.accel * input.brake * dt;
      }
    }
    if (input.handbrake && this.drifting) {
      // The handbrake scrubs speed while the car is sliding.
      this.modelSpeed -= VEHICLE.braking * 0.35 * dt;
    }

    // ---- drag ---------------------------------------------------------
    const drag = VEHICLE.engineDrag * props.drag;
    if (input.throttle <= 0 && input.brake <= 0) {
      this.modelSpeed -= Math.sign(this.modelSpeed) * drag * dt;
    }
    this.modelSpeed -=
      Math.sign(this.modelSpeed) * VEHICLE.rollingResistance * props.drag * dt;

    // ---- drifting ------------------------------------------------------
    const wantsDrift =
      input.handbrake && speedAbs > VEHICLE.driftMinSpeed && Math.abs(steerInput) > 0.12;
    if (wantsDrift) {
      this.drifting = true;
    } else if (this.drifting) {
      // The drift ends once the handbrake is released or the car slows.
      this.drifting = false;
    }

    if (this.drifting) {
      // Extra thrust keeps the car moving through the slide.
      this.modelSpeed += VEHICLE.driftThrust * dt * props.accel;
    }

    // ---- clamp ----------------------------------------------------------
    // The model speed is held inside the limit for the surface, so that
    // the traction force always pulls in the same direction.
    const ceiling = this.modelSpeed < 0 ? VEHICLE.reverseMaxSpeed : maxSpeed;
    if (this.modelSpeed > ceiling) {
      this.modelSpeed = Math.max(ceiling, this.modelSpeed - 4000 * dt);
    }
    if (this.modelSpeed < -VEHICLE.reverseMaxSpeed) {
      this.modelSpeed = -VEHICLE.reverseMaxSpeed;
    }

    // ---- lateral scrub ---------------------------------------------------
    // The sideways velocity is modelled here as well, so that the
    // handling and the HUD agree on what the car is doing. The physics
    // does the real work further down.
    const scrub = 1 - Math.exp(-VEHICLE.lateralGrip * props.grip * dt);
    this.lateralSpeed *= 1 - scrub;

    // ---- apply to the physics body ---------------------------------------
    // The forward vector of the car: the sprite points "up" the screen
    // when its angle is zero, so the forward vector is (-sin, -cos)
    // rather than (cos, sin). The physics has to agree with the picture,
    // otherwise the car drives off at a right angle to the way it is
    // pointing.
    const fx = -Math.sin(this.angle);
    const fy = -Math.cos(this.angle);
    // The car's left-hand side.
    const rx = -Math.cos(this.angle);
    const ry = Math.sin(this.angle);

    const body = this.body!;
    // A sleeping body ignores new forces, so it has to be woken up.
    Matter.Sleeping.set(body, false);
    // If the body has somehow ended up with an absurd velocity, it is
    // reset, so that one bad frame cannot ruin the race.
    if (
      !Number.isFinite(body.velocity.x) ||
      !Number.isFinite(body.velocity.y) ||
      Math.abs(body.velocity.x) > 200 ||
      Math.abs(body.velocity.y) > 200
    ) {
      Matter.Body.setVelocity(body as unknown as MatterBody, { x: 0, y: 0 });
    }

    // The car is driven by **forces**, not by having its velocity
    // overwritten. That matters: with the velocity forced, a car would
    // drive straight through another car and would never be pushed out
    // of the way, which is what made the cars float through each other
    // and made the handling feel wrong.
    //
    // The traction force pushes the car towards the speed the model
    // wants, and the grip force cancels the sideways velocity. Both are
    // real forces on the body, so the physics engine resolves the
    // collisions properly.
    const actualVx = body.velocity.x * 60;
    const actualVy = body.velocity.y * 60;
    const actualForward = actualVx * fx + actualVy * fy;
    const actualLateral = actualVx * rx + actualVy * ry;

    // The traction: the difference between the wanted speed and the
    // speed the car has, turned into an acceleration. The difference is
    // limited, so that a car which has been squeezed to a stop by
    // another car does not shoot off.
    const wanted = this.modelSpeed;
    const difference = Math.max(
      -VEHICLE.maxSpeed,
      Math.min(VEHICLE.maxSpeed, wanted - actualForward),
    );
    const traction = Math.max(
      -VEHICLE.braking,
      Math.min(VEHICLE.acceleration, difference * VEHICLE.tractionGain),
    );
    // The grip: the sideways velocity is scrubbed off at a fixed rate.
    // This is what makes the car hold the road instead of sliding.
    const gripRate = this.drifting
      ? VEHICLE.gripAcceleration * VEHICLE.driftGripFactor
      : VEHICLE.gripAcceleration * props.grip;
    const grip = Math.max(
      -VEHICLE.gripAcceleration * 4,
      Math.min(VEHICLE.gripAcceleration * 4, -actualLateral * gripRate),
    );

    // Matter applies a force as `force / mass * deltaTimeSquared`, with
    // the delta in milliseconds, and the result is a change of velocity
    // per step. An acceleration of `a` units per second squared is a
    // change of `a / 3600` units per step, so the force that produces it
    // is `a * mass / (3600 * deltaMsSquared)`.
    const scale = MASS / (3600 * DELTA_MS * DELTA_MS);
    Matter.Body.applyForce(
      body as unknown as MatterBody,
      body.position,
      { x: (fx * traction + rx * grip) * scale, y: (fy * traction + ry * grip) * scale },
    );

    // The controller is the authority on which way the car points: the
    // body's own angle is set from it, so that a collision can never
    // leave the picture and the simulation out of step.
    Matter.Body.setAngle(body as unknown as MatterBody, this.angle);

    // ---- the speed the car actually has ---------------------------------
    // The speed the rest of the game sees is measured from the body, so a
    // car that has been stopped by a barrier really has lost its speed.
    const measure = 1 - Math.exp(-14 * dt);
    const forward = Number.isFinite(actualForward) ? actualForward : 0;
    const lateral = Number.isFinite(actualLateral) ? actualLateral : 0;
    this.speed += (forward - this.speed) * measure;
    this.lateralSpeed += (lateral - this.lateralSpeed) * measure;
    // The model is not clipped down to the measured speed here: the
    // traction force already stops the car from pushing against
    // something that is holding it, and clipping here would stop the
    // car from ever getting up to speed.
    if (!Number.isFinite(this.modelSpeed)) {
      this.modelSpeed = 0;
    }

    // ---- stuck detection -------------------------------------------------
    if (Math.abs(this.speed) < VEHICLE.movingSpeed) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = 0;
    }
  }

  /**
   * Take the speed out of the car.
   *
   * Used when the car is off the racing surface, or when it has been
   * pushed by another car.
   */
  slowDown(factor: number): void {
    this.modelSpeed *= factor;
    this.speed *= factor;
  }

  /** Current frame of the vehicle, for the HUD and the AI. */
  frame(): VehicleFrame {
    return {
      speed: this.speed,
      lateralSpeed: this.lateralSpeed,
      angle: this.angle,
      angularVelocity: this.angularVelocity,
      drifting: this.drifting,
      surface: this.surface,
    };
  }
}
