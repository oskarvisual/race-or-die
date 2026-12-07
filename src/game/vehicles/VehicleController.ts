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
    const ceiling = this.modelSpeed < 0 ? VEHICLE.reverseMaxSpeed : maxSpeed;
    if (this.modelSpeed > ceiling) {
      this.modelSpeed += (ceiling - this.modelSpeed) * (1 - Math.exp(-6 * dt));
    }
    if (this.modelSpeed < -VEHICLE.reverseMaxSpeed) {
      this.modelSpeed = -VEHICLE.reverseMaxSpeed;
    }

    // ---- lateral scrub ---------------------------------------------------
    // The tyres cancel sideways velocity. While drifting they barely do.
    const gripRate = this.drifting
      ? VEHICLE.driftGrip
      : VEHICLE.lateralGrip * props.grip;
    const scrub = 1 - Math.exp(-gripRate * dt);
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
    const vx = fx * this.modelSpeed + rx * this.lateralSpeed;
    const vy = fy * this.modelSpeed + ry * this.lateralSpeed;

    const body = this.body!;
    // A sleeping body ignores new velocities, so it has to be woken up
    // first.
    Matter.Sleeping.set(body, false);
    Matter.Body.setVelocity(body as unknown as MatterBody, { x: vx / 60, y: vy / 60 });
    // The controller is the authority on which way the car points: the
    // body's own angle is set from it, so that a collision can never
    // leave the picture and the simulation out of step.
    Matter.Body.setAngle(body as unknown as MatterBody, this.angle);
    Matter.Body.setAngularVelocity(body as unknown as MatterBody, 0);

    // ---- the speed the car actually has ---------------------------------
    // A car that is pressed against a barrier does not go as fast as it
    // would like to, so the speed that the rest of the game sees is
    // measured from the body rather than taken from the model. Without
    // this a wedged car would report a high speed forever.
    const actualVx = body.velocity.x * 60;
    const actualVy = body.velocity.y * 60;
    const actualForward = actualVx * fx + actualVy * fy;
    const actualLateral = actualVx * rx + actualVy * ry;
    // The model and the measurement are blended, so that the car does
    // not jump when it hits something but still reacts to a wall.
    const measure = 1 - Math.exp(-9 * dt);
    this.speed += (actualForward - this.speed) * measure;
    this.lateralSpeed += (actualLateral - this.lateralSpeed) * measure;
    // When the car is blocked - by a barrier or by another car - it has
    // not really gone as fast as the model thinks. The model is only
    // ever reduced, never raised, so that the car can still accelerate
    // normally.
    if (this.speed < this.modelSpeed) {
      this.modelSpeed = Math.max(this.speed, this.modelSpeed - 900 * dt);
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
