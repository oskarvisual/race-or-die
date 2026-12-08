/**
 * The race scene.
 *
 * This is where the simulation lives: the track is loaded, the physics
 * world is built, the vehicles are created, the countdown runs, the
 * race rules are applied and the results are shown.
 *
 * The scene deliberately keeps the *simulation* separate from the
 * *rendering*: the vehicle controllers own the physics, the game mode
 * owns the rules, and the HUD only reads state. That separation is what
 * makes an authoritative server possible later.
 */

import Phaser from 'phaser';
import { Matter, type MatterBody } from '../physics/matter';
import type { DriveInput, GameModeId, VehicleColorId, VehicleState } from '../../types';
import { VEHICLE_COLORS } from '../../types';
import { CAMERA, COUNTDOWN, MODES, VEHICLE } from '../config/gameplay';
import { PALETTE } from '../config/theme';
import { loadTrack, surfaceProperties, type TrackData } from '../tracks/TrackLoader';
import { buildSurfaceMap, type SurfaceMap } from '../systems/SurfaceMap';
import { VehicleController, type VehicleOptions } from '../vehicles/VehicleController';
import { AiDriver } from '../ai/AiDriver';
import { CombinedInputSource } from '../controllers/InputSources';
import { TouchControls } from '../controllers/TouchControls';
import { TrafficLight } from '../systems/TrafficLight';
import { DynamicObjects } from '../entities/DynamicObjects';
import { createTowTruck, isOnPlatform, type TowTruck } from '../entities/TowTruck';
import { EffectsSystem, emitSurfaceEffect, SKID_WIDTH } from '../systems/EffectsSystem';
import { RaceHud, type MinimapGeometry } from '../systems/RaceHud';
import { AudioSystem } from '../systems/AudioSystem';
import { ClassicRaceMode } from '../modes/ClassicRaceMode';
import { TowRushMode } from '../modes/TowRushMode';
import { KnockoutMode } from '../modes/KnockoutMode';
import type { GameMode, ModeContext } from '../modes/GameMode';
import {
  computePositions,
  computeProgress,
  createLapTracker,
  updateLapTracker,
  type LapTracker,
} from '../modes/raceRules';
import { store } from '../systems/Storage';

export interface RaceSceneData {
  mode: GameModeId;
  trackId: string;
  laps: number;
  opponents: number;
  color: VehicleColorId;
}

/** The runtime state of one car in the scene. */
interface CarRuntime {
  id: string;
  name: string;
  color: VehicleColorId;
  isPlayer: boolean;
  controller: VehicleController;
  ai: AiDriver | null;
  shadow: Phaser.GameObjects.Image;
  sprite: Phaser.GameObjects.Image;
  tracker: LapTracker;
  state: VehicleState;
  eliminated: boolean;
  finished: boolean;
  finishTime: number;
  bestLap: number;
  lastLap: number;
  lapStart: number;
  /** Distance along the racing line, used for the position ranking. */
  progress: number;
}

const OPPONENT_NAMES = [
  'BLITZ',
  'NOVA',
  'ROOK',
  'PIP',
  'DASH',
  'VOLT',
  'ACE',
];

export class RaceScene extends Phaser.Scene {
  private track!: TrackData;
  private surfaces!: SurfaceMap;
  private cars: CarRuntime[] = [];
  private playerCar!: CarRuntime;
  private mode!: GameMode;
  private hud!: RaceHud;
  /** The camera the HUD is drawn on, square to the screen. */
  private uiCamera!: Phaser.Cameras.Scene2D.Camera;
  private effects!: EffectsSystem;
  private light!: TrafficLight;
  private keyboard!: CombinedInputSource;
  private touchControls!: TouchControls;
  private audio!: AudioSystem;

  /** True while the countdown is running. */
  private racing = false;
  private paused = false;
  private finished = false;
  private raceTime = 0;
  private accumulator = 0;
  private debug = false;
  private debugGraphics!: Phaser.GameObjects.Graphics;
  private towTruck: TowTruck | null = null;
  private dynamicObjects!: DynamicObjects;
  /** A coarse grid of the racing line, for the nearest-point searches. */
  private lineGrid = new Map<string, Array<{ x: number; y: number }>>();
  private minimapGeometry: MinimapGeometry = {
    minX: 0,
    minY: 0,
    maxX: 1,
    maxY: 1,
    line: [],
    startX: 0,
    startY: 0,
  };
  private finalLapShown = false;
  /** True once the track has loaded and the world has been built. */
  private ready = false;
  /**
   * True when the device has a touch screen.
   *
   * The check covers the two ways a browser reports touch: the
   * `ontouchstart` property and the number of simultaneous touch points.
   * The `?touch=1` query parameter forces the touch controls on, which
   * is useful for testing them on a desktop.
   */
  private readonly touchAvailable =
    new URLSearchParams(window.location.search).get('touch') === '1' ||
    (typeof window !== 'undefined' &&
      ('ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0));

  constructor() {
    super({ key: 'race' });
  }

  init(data: RaceSceneData): void {
    this.raceData = data;
    // The scene is reused, so anything the previous race left behind has
    // to be cleared before the new one is built.
    this.towTruck = null;
    this.finished = false;
    this.racing = false;
    this.paused = false;
    this.finished = false;
    this.raceTime = 0;
    this.accumulator = 0;
    this.finalLapShown = false;
    this.ready = false;
    this.cars = [];
  }

  private raceData!: RaceSceneData;

  preload(): void {
    const trackId = this.raceData.trackId;
    // The background image and the vehicle sprites have to be in the
    // loader before the scene can be built.
    this.load.image('track-bg', `assets/tracks/${trackId}/background.webp`);
    for (const color of VEHICLE_COLORS) {
      this.load.image(`car-${color}`, `assets/vehicles/car-${color}.webp`);
      this.load.image(`shadow-${color}`, `assets/vehicles/shadow-${color}.webp`);
    }
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(PALETTE.ink);

    void this.loadTrackAndBuild();
    void width;
    void height;
  }


  private async loadTrackAndBuild(): Promise<void> {
    try {
      this.track = await loadTrack(this.raceData.trackId);
    } catch (err) {
      console.error('failed to load track', err);
      this.scene.start('menu');
      return;
    }

    this.buildPhysics();
    // The mode is built first: the world may need to tell it where the
    // tow truck is.
    this.buildMode();
    this.buildWorld();
    this.buildVehicles();
    this.buildHud();

    this.keyboard = new CombinedInputSource(this, this.touchAvailable);
    this.touchControls = new TouchControls(this);
    this.touchControls.create();
    this.touchControls.bind();
    // The on-screen controls are shown on a touch device and hidden
    // everywhere else.
    this.touchControls.setVisible(this.touchAvailable);
    this.keyboard.attachTouch(this.touchControls);
    this.audio = AudioSystem.get(this);
    this.audio.applyVolumes();

    // Collision events drive the impact effects, the camera shake and
    // the AI's recovery behaviour.
    this.matter.world.on(
      'collisionstart',
      (event: { pairs: Array<{ bodyA: { label?: string }; bodyB: { label?: string } }> }) => {
        for (const pair of event.pairs) {
          const labels = [pair.bodyA?.label, pair.bodyB?.label];
          if (labels.includes('vehicle')) {
            this.onVehicleCollision(labels);
          }
        }
      },
    );

    // The barrier is a sensor, so it reports that the car has run out of
    // road without shoving it back.
    this.matter.world.on(
      'collisionstart',
      (event: { pairs: Array<{ bodyA: { label?: string }; bodyB: { label?: string } }> }) => {
        for (const pair of event.pairs) {
          const labels = [pair.bodyA?.label, pair.bodyB?.label];
          if (labels.includes('barrier') && labels.includes('vehicle')) {
            this.onBarrierHit();
          }
        }
      },
    );

    // Any screen that was still running - the results screen, most of
    // all - is stopped, so that a new race starts clean.
    this.scene.stop('results');
    this.scene.stop('pause');

    this.cameras.main.fadeIn(320, 8, 9, 13);
    this.startCountdown();
    this.ready = true;
  }

  // -----------------------------------------------------------------------
  // World construction
  // -----------------------------------------------------------------------
  private buildPhysics(): void {
    const world = this.track.config.world;
    // The scene's physics world matches the track world exactly.
    const matter = this.matter;
    matter.world.setBounds(0, 0, world.width, world.height);
    // The Matter engine's gravity is disabled: the game is top-down.
    const engine = matter.world.engine as unknown as {
      gravity: { x: number; y: number; scale: number };
    };
    engine.gravity.x = 0;
    engine.gravity.y = 0;
    engine.gravity.scale = 0;
    matter.world.engine.timing.timeScale = 1;
  }

  private buildWorld(): void {
    const world = this.track.config.world;
    const srcW = world.sourceSize[0];
    const srcH = world.sourceSize[1];
    // The track configuration is already in world units; the source
    // image size is only used for the background.
    void srcW;
    void srcH;

    // The background.
    this.add
      .image(0, 0, 'track-bg')
      .setOrigin(0, 0)
      .setDisplaySize(world.width, world.height)
      .setDepth(-100);

    // The camera is locked to the track: no rotation, no zoom changes
    // beyond the player's setting. The bounds are worked out in
    // `updateCamera`, because the camera has to stay on the circuit
    // rather than on the whole of the world, and Phaser's own bounds
    // do not know the difference.
    const cam = this.cameras.main;
    cam.setRotation(0);
    cam.setZoom(store().settings.cameraZoom);

    // Solid barriers along the road edge.
    for (const barrier of this.track.barriers) {
      if (barrier.points.length < 3) continue;
      const points = barrier.points.map((p) => ({ x: p.x, y: p.y }));
      this.addBarrierChain(points, world.height);
    }

    // Surface lookup.
    this.surfaces = buildSurfaceMap(this.track.surfaces, world.width, world.height);

    // Minimap geometry.
    const line = this.track.waypoints;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of line) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const start = this.track.config.startLine;
    this.minimapGeometry = {
      minX,
      minY,
      maxX,
      maxY,
      line,
      startX: start.x * world.width,
      startY: start.y * world.height,
    };

    // The traffic light, above the start line in world space.
    // The light stands on the inside of the start/finish line, clear of
    // the racing surface. Its place is worked out from the track itself,
    // so that it is always on the same side of the road as the grid.
    const lightPos = this.track.config.trafficLight;
    const lightX = lightPos ? lightPos.x * world.width : start.x * world.width - 680;
    const lightY = lightPos ? lightPos.y * world.height : start.y * world.height - 680;
    this.light = new TrafficLight(this, lightX, lightY);

    // The tow truck, for the Tow Rush mode.
    if (this.raceData.mode === 'towrush') {
      this.buildTowTruck(world.width, world.height);
    }
  }

  /**
   * Build the static bodies that make up the track edge.
   *
   * The track configuration gives the edge of the road as a cloud of
   * points. Matter.js only supports convex bodies, so the points are
   * grouped into short chains of overlapping boxes. A chain of boxes
   * slides a car along it, where the corner of a single long box can
   * wedge the car against the barrier.
   *
   * The chains are deliberately kept short: a thousand static bodies
   * would slow the physics engine down far too much.
   */
  private addBarrierChain(points: { x: number; y: number }[], worldHeight: number): void {
    const thickness = 22;
    const chainLength = 4;
    // The maximum length of one box. The points arrive in the order they
    // run along the track, but there are gaps where the chain breaks - at
    // a crossing or where the kerb is missing - and a box that spanned
    // such a gap would stretch across the track.
    const maxLength = 120;

    let group: Array<{ x: number; y: number }> = [];
    const flush = () => {
      if (group.length < 2) {
        group = [];
        return;
      }
      const a = group[0];
      const b = group[group.length - 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const length = Math.hypot(dx, dy);
      if (length >= 4) {
        const angle = Math.atan2(dy, dx);
        const cx = (a.x + b.x) / 2;
        const cy = (a.y + b.y) / 2;
        this.matter.add.rectangle(cx, cy, length + thickness, thickness, {
          isStatic: true,
          angle,
          friction: 0.02,
          frictionStatic: 0.01,
          frictionAir: 0,
          restitution: 0.1,
          // The barrier is a *sensor*: it tells the game that the car has
          // hit the edge of the track, but it does not push the car back.
          // A solid barrier would wedge a car against it, and a car that
          // is wedged cannot drive itself out. The car is kept on the
          // track by the containment in `containToTrack` instead, which
          // is a gentle nudge rather than a shove.
          isSensor: true,
          label: 'barrier',
        });
      }
      group = [];
    };

    for (const p of points) {
      if (group.length > 0) {
        const last = group[group.length - 1];
        const gap = Math.hypot(p.x - last.x, p.y - last.y);
        if (gap > maxLength || group.length >= chainLength) {
          flush();
        }
      }
      group.push(p);
    }
    flush();
    void worldHeight;
  }

  private buildVehicles(): void {
    const world = this.track.config.world;
    const grid = this.track.config.startGrid;
    const total = this.raceData.opponents + 1;

    const colors: VehicleColorId[] = [this.raceData.color];
    const palette: VehicleColorId[] = [
      'blue',
      'green',
      'yellow',
      'orange',
      'purple',
      'white',
      'black',
    ];
    // The player keeps their colour; the AI takes the rest in order.
    for (const c of palette) {
      if (colors.length >= total) break;
      if (c !== this.raceData.color || total > palette.length + 1) {
        colors.push(c);
      }
    }
    while (colors.length < total) {
      colors.push(palette[colors.length % palette.length]);
    }

    this.effects = new EffectsSystem(this, 40);

    for (let i = 0; i < total; i++) {
      const gridPos = grid[i % grid.length];
      const x = gridPos.x * world.width;
      const y = gridPos.y * world.height;
      const angle = gridPos.angle;

      const color = colors[i];
      const isPlayer = i === 0;
      const id = `car-${i}`;
      const name = isPlayer ? 'YOU' : OPPONENT_NAMES[(i - 1) % OPPONENT_NAMES.length];

      // The shadow sits under the car.
      const shadow = this.add
        .image(x, y + 4, `shadow-${color}`)
        .setOrigin(0.5)
        .setDisplaySize(194, 248)
        .setAlpha(0.42)
        .setDepth(10);

      const sprite = this.add
        .image(x, y, `car-${color}`)
        .setOrigin(0.5)
        .setDisplaySize(176, 226)
        .setDepth(20);

      const body = this.matter.add.rectangle(
        x,
        y,
        VEHICLE.halfWidth * 2,
        VEHICLE.halfLength * 2,
        {
          angle,
          density: VEHICLE.density,
          friction: VEHICLE.friction,
          frictionAir: 0,
          restitution: VEHICLE.restitution,
          label: 'vehicle',
        },
      );
      Matter.Body.setPosition(body as unknown as MatterBody, { x, y });

      const options: VehicleOptions = { color, x, y, angle, name, isPlayer, id };
      const controller = new VehicleController(
        this,
        options,
        surfaceProperties(this.track.config, 'asphalt'),
      );
      controller.setBody(body as unknown as MatterBody);

      // The AI driver aims at the racing line.
      const ai = isPlayer
        ? null
        : new AiDriver(this.track.waypoints, {
            skill: 0.92 + Math.random() * 0.18,
            seed: i,
            // In Tow Rush the cars head for the truck instead of round the
            // circuit.
            destination:
              this.raceData.mode === 'towrush'
                ? {
                    x: this.track.config.towTruck.x * this.track.config.world.width,
                    y: this.track.config.towTruck.y * this.track.config.world.height,
                  }
                : null,
          });

      const tracker = createLapTracker();
      const state: VehicleState = {
        id,
        color,
        x,
        y,
        angle,
        speed: 0,
        lateralSpeed: 0,
        angularVelocity: 0,
        surface: 'asphalt',
        drifting: false,
        progress: 0,
        lap: 0,
        checkpointIndex: 0,
        lapStartTime: 0,
        bestLapTime: 0,
        lastLapTime: 0,
        finished: false,
        finishTime: 0,
        eliminated: false,
        name,
        isPlayer,
      };

      this.cars.push({
        id,
        name,
        color,
        isPlayer,
        controller,
        ai,
        shadow,
        sprite,
        tracker,
        state,
        eliminated: false,
        finished: false,
        finishTime: 0,
        bestLap: 0,
        lastLap: 0,
        lapStart: 0,
        progress: 0,
      });
    }

    this.playerCar = this.cars[0];

    // The interactive tyres and cones.
    this.dynamicObjects = new DynamicObjects(this);
    this.dynamicObjects.create(this.track.props);
  }

  private buildHud(): void {
    // The HUD is drawn on its own camera. The main camera is zoomed
    // out to give the helicopter view of the circuit, and that zoom is
    // applied to everything on it, so the HUD needs a camera of its own
    // to stay square to the screen.
    this.uiCamera = this.cameras.add(0, 0, this.scale.width, this.scale.height, false, 'ui');
    this.hud = new RaceHud(this, () => this.togglePause(), this.uiCamera);
    this.debugGraphics = this.add.graphics().setDepth(500).setVisible(false);
  }

  private buildMode(): void {
    switch (this.raceData.mode) {
      case 'classic':
        this.mode = new ClassicRaceMode();
        break;
      case 'towrush':
        this.mode = new TowRushMode();
        break;
      case 'knockout':
        this.mode = new KnockoutMode();
        break;
    }
    this.mode.init(this.modeContext());
  }

  private buildTowTruck(worldWidth: number, worldHeight: number): void {
    const tow = this.track.config.towTruck;
    const x = tow.x * worldWidth;
    const y = tow.y * worldHeight;
    this.towTruck = createTowTruck(this, {
      x,
      y,
      platformWidth: tow.platform.width * worldWidth,
      platformDepth: tow.platform.length * worldHeight,
      angle: tow.angle,
    });
    (this.mode as TowRushMode).setDestination(x, y);
  }

  // -----------------------------------------------------------------------
  // Countdown
  // -----------------------------------------------------------------------
  private startCountdown(): void {
    this.light.start();
    for (const car of this.cars) {
      car.controller.locked = true;
    }
  }

  // -----------------------------------------------------------------------
  // Frame update
  // -----------------------------------------------------------------------
  override update(_time: number, delta: number): void {
    // The track is loaded asynchronously, so nothing may run until the
    // world has been built.
    if (!this.ready) {
      return;
    }
    const dt = Math.min(delta / 1000, 0.1);

    // The results screen comes up a moment after the race ends. This is
    // run before the race is stopped, so that the transition happens
    // even though the race itself is over.
    if (this.resultsDelay > 0) {
      this.resultsDelay -= dt;
      if (this.resultsDelay <= 0) {
        this.resultsDelay = 0;
        this.showResults(this.mode.isWinner(this.playerCar.state));
      }
      return;
    }

    if (this.paused || this.finished) {
      return;
    }

    // --- the countdown ---------------------------------------------------
    if (!this.racing) {
      const done = this.light.update(dt);
      if (this.light.green && !this.racing) {
        this.racing = true;
        // The light has gone green, so it comes down: the scene stops
        // updating it from here on, and the road ahead is clear.
        this.light.dismiss();
        this.goBannerTimer = COUNTDOWN.goBanner;
        for (const car of this.cars) {
          car.controller.locked = false;
          car.lapStart = 0;
        }
        this.audio.play('start');
      }
      if (done) {
        this.light.destroy();
      }
      // Cars stay on the grid, but the camera still follows the player.
      this.updateCamera(dt, true);
      this.updateHud(dt);
      return;
    }

    // --- fixed timestep simulation ---------------------------------------
    // The "GO!" banner is shown when the light turns green, and fades
    // away on its own a moment later.
    if (this.goBannerTimer > 0) {
      this.goBannerTimer -= dt;
      if (this.goBannerTimer <= 0) {
        this.goBannerTimer = 0;
        this.light.dismissGo();
      }
    }

    this.accumulator += dt;
    const step = 1 / 60;
    let iterations = 0;
    while (this.accumulator >= step && iterations < 5) {
      this.accumulator -= step;
      this.simulate(step);
      iterations++;
    }

    this.updateCamera(dt, false);
    this.updateHud(dt);
    this.effects.update(dt);
    this.dynamicObjects.update(dt);
    this.checkTowPlatform();


    // --- input that is not part of the simulation --------------------------
    this.keyboard.update(dt);
    if (this.keyboard.isKeyDown('KeyR')) {
      this.resetPlayer();
    }
    if (this.keyboard.isKeyDown('F2')) {
      this.debug = !this.debug;
      this.debugGraphics.setVisible(this.debug);
      if (this.debug) this.drawDebug();
    }
    if (this.keyboard.isKeyDown('Escape')) {
      this.togglePause();
    }
  }

  /**
   * One simulation step.
   *
   * Every car - the player's and the AI's - produces a `DriveInput` and
   * then goes through exactly the same controller.
   */
  private simulate(dt: number): void {
    this.raceTime += dt;

    for (const car of this.cars) {
      if (car.eliminated) {
        this.moveCarToVoid(car);
        continue;
      }

      const input = this.inputFor(car, dt);
      car.controller.update(input, dt);

      // Surface detection.
      const surface = this.surfaces.at(car.controller.x, car.controller.y);
      if (surface !== car.controller.surface) {
        car.controller.setSurface(
          surface,
          surfaceProperties(this.track.config, surface),
        );
      }

      // Update the visual position of the car.
      const x = car.controller.x;
      const y = car.controller.y;
      car.sprite.setPosition(x, y);
      car.sprite.setRotation(car.controller.angle);
      car.shadow.setPosition(x + 5, y + 6);
      car.shadow.setRotation(car.controller.angle);

      // Lap validation.
      if (!car.finished && this.raceData.mode === 'classic') {
        const completed = updateLapTracker(car.tracker, x, y, this.track.checkpoints);
        if (completed > 0) {
          this.onLapCompleted(car);
        }
      } else {
        // The other modes still need checkpoints so the AI and the
        // position ranking work.
        updateLapTracker(car.tracker, x, y, this.track.checkpoints);
      }

      // Progress along the racing line.
      car.progress = computeProgress(
        car.tracker,
        this.track.checkpoints,
        x,
        y,
      );
      car.state.progress = car.progress;
      car.state.x = x;
      car.state.y = y;
      car.state.angle = car.controller.angle;
      car.state.speed = car.controller.speed;
      car.state.lateralSpeed = car.controller.lateralSpeed;
      car.state.angularVelocity = car.controller.angularVelocity;
      car.state.drifting = car.controller.drifting;
      car.state.surface = car.controller.surface;
      car.state.lap = car.tracker.lap;
      car.state.checkpointIndex = car.tracker.nextCheckpoint;

      // Keep the car on the track.
      this.containToTrack(car, dt);

      // Effects.
      if (car.controller.drifting) {
        const rear = this.rearWheelPosition(car);
        this.effects.addSkidMark(rear.x, rear.y, car.controller.angle, SKID_WIDTH, 0.34);
        emitSurfaceEffect(
          this.effects,
          car.controller.surface,
          rear.x,
          rear.y,
          true,
          Math.abs(car.controller.speed),
        );
      } else if (car.controller.speed < -60) {
        emitSurfaceEffect(
          this.effects,
          car.controller.surface,
          car.controller.x,
          car.controller.y,
          true,
          60,
        );
      }
    }

    // The mode rules.
    const over = this.mode.update(this.modeContext(), dt);
    this.drainNotifications();

    if (over || this.raceOver()) {
      this.finishRace();
    }
  }

  /** Produce the input for a car. */
  private inputFor(car: CarRuntime, dt: number): DriveInput {
    if (car.isPlayer) {
      return this.keyboard.read();
    }
    if (!car.ai) {
      return { steer: 0, throttle: 0, brake: 0, handbrake: false };
    }
    // The AI looks at the racing line and at the other cars.
    const input = car.ai.think(
      car.controller.x,
      car.controller.y,
      car.controller.angle,
      car.controller.speed,
      dt,
    );
    return input;
  }

  private modeContext(): ModeContext {
    return {
      time: this.raceTime,
      vehicles: this.cars.map((c) => {
        c.state.eliminated = c.eliminated;
        c.state.finished = c.finished;
        c.state.finishTime = c.finishTime;
        c.state.bestLapTime = c.bestLap;
        c.state.lastLapTime = c.lastLap;
        c.state.lap = c.tracker.lap;
        return c.state;
      }),
      playerId: this.playerCar?.id ?? null,
      laps: this.raceData.laps,
      checkpointCount: this.track.checkpoints.length,
    };
  }

  private onLapCompleted(car: CarRuntime): void {
    const lapTime = this.raceTime - car.lapStart;
    car.lapStart = this.raceTime;
    car.lastLap = lapTime;
    if (car.bestLap === 0 || lapTime < car.bestLap) {
      car.bestLap = lapTime;
    }

    if (car.isPlayer) {
      if (this.raceData.laps > 0 && car.tracker.lap >= this.raceData.laps) {
        car.finished = true;
        car.finishTime = this.raceTime;
        this.hud.showNotification('FINISH!', 2600, '#2fb14a');
      } else if (
        this.raceData.laps > 0 &&
        car.tracker.lap === this.raceData.laps - 1 &&
        !this.finalLapShown
      ) {
        this.finalLapShown = true;
        this.hud.showNotification('FINAL LAP!', 2600, '#e23b3b');
        this.audio.play('final-lap');
      }
    }
  }

  private raceOver(): boolean {
    if (this.raceData.mode !== 'classic') return false;
    return this.cars.some((c) => c.isPlayer && c.finished);
  }

  private drainNotifications(): void {
    for (const n of this.mode.consumeNotifications()) {
      const color =
        n.kind === 'good'
          ? '#2fb14a'
          : n.kind === 'bad'
          ? '#e23b3b'
          : n.kind === 'warning'
            ? '#f2c314'
            : '#f4f4f0';
      this.hud.showNotification(n.text, n.duration, color);
      if (n.kind === 'bad') {
        this.audio.play('collision', { volume: 0.7 });
      }
    }
  }

  // -----------------------------------------------------------------------
  // Camera
  // -----------------------------------------------------------------------
  private updateCamera(dt: number, locked: boolean): void {
    // The camera and the track may not exist yet: the scene can be
    // restarted while the previous frame is still being stepped.
    const cam = this.cameras?.main;
    const player = this.playerCar;
    if (!cam || !player || !this.track) return;

    const world = this.track.config.world;
    const zoom = store().settings.cameraZoom;

    // The camera looks slightly ahead of the car so the player can see
    // into the next corner. The forward vector of the car is
    // (-sin, -cos), because the sprite points "up" the screen when its
    // angle is zero.
    const ahead = CAMERA.lookAhead * world.width * 0.12;
    const fx = -Math.sin(player.controller.angle);
    const fy = -Math.cos(player.controller.angle);
    const targetX = player.controller.x + fx * ahead;
    const targetY = player.controller.y + fy * ahead;

    // In Phaser 3.90 `scrollX` and `scrollY` are the **centre** of the
    // viewport, not the top left of it, so the target is followed
    // directly.
    const viewW = this.scale.width / zoom;
    const viewH = this.scale.height / zoom;
    const lerp = 1 - Math.exp(-CAMERA.followLerp * dt);
    cam.scrollX += (targetX - cam.scrollX) * lerp;
    cam.scrollY += (targetY - cam.scrollY) * lerp;

    // The car must never leave the picture. The camera follows with a
    // lag so that the view feels like a helicopter rather than something
    // glued to the car, but the lag is capped so that a fast car on a
    // tight corner stays on screen. This is applied after the limits
    // below, so that the car has the last word over where the camera
    // sits: the car is always on screen, even when that means the
    // picture reaches a little past the edge of the circuit.
    const marginX = viewW * 0.5 - CAMERA.carMargin;
    const marginY = viewH * 0.5 - CAMERA.carMargin;

    // The camera is also kept over the circuit, so that it never
    // wanders off into the empty margins of the artwork. The circuit
    // does not fill the whole world - there are margins of empty
    // artwork around it - so the bounds of the track itself are used
    // rather than the bounds of the world. Where the two rules pull
    // against each other the car wins, because a player who cannot see
    // their car cannot drive.
    const bounds = this.track.config.bounds;
    const minX = bounds ? bounds.minX * world.width : 0;
    const minY = bounds ? bounds.minY * world.height : 0;
    const maxX = bounds ? bounds.maxX * world.width : world.width;
    const maxY = bounds ? bounds.maxY * world.height : world.height;
    // The camera centre has to be far enough inside the track that the
    // whole of the picture stays on it.
    const lowX = Math.min(minX + viewW / 2, maxX);
    const highX = Math.max(maxX - viewW / 2, minX);
    const lowY = Math.min(minY + viewH / 2, maxY);
    const highY = Math.max(maxY - viewH / 2, minY);
    cam.scrollX = Phaser.Math.Clamp(cam.scrollX, lowX, highX);
    cam.scrollY = Phaser.Math.Clamp(cam.scrollY, lowY, highY);

    // The car has the last word.
    cam.scrollX = Phaser.Math.Clamp(
      cam.scrollX,
      player.controller.x - marginX,
      player.controller.x + marginX,
    );
    cam.scrollY = Phaser.Math.Clamp(
      cam.scrollY,
      player.controller.y - marginY,
      player.controller.y + marginY,
    );

    if (!locked) {
      // Camera shake.
      const shake = this.shakeAmount;
      if (shake > 0) {
        this.shakeAmount = Math.max(0, shake - CAMERA.shakeDecay * dt * 60);
        cam.setScroll(
          cam.scrollX + (Math.random() - 0.5) * this.shakeAmount,
          cam.scrollY + (Math.random() - 0.5) * this.shakeAmount,
        );
      }
    }
  }

  private shakeAmount = 0;

  /** Seconds the player has been driving the wrong way for. */
  private wrongWayTimer = 0;

  /** Seconds left on the "GO!" banner. */
  private goBannerTimer = 0;

  /** Shake the camera, e.g. after a heavy collision. */
  addShake(amount: number): void {
    if (!store().settings.screenShake) return;
    this.shakeAmount = Math.min(
      CAMERA.maxShake,
      this.shakeAmount + amount,
    );
  }

  // -----------------------------------------------------------------------
  // HUD
  // -----------------------------------------------------------------------
  private updateHud(dt: number): void {
    const positions = computePositions(this.cars.map((c) => c.state));
    const playerPos = positions.find((p) => p.id === this.playerCar.id);
    const playerState = this.playerCar.state;

    const modeHud = this.mode.hud(this.modeContext());

    this.hud.update(
      {
        player: playerState,
        vehicles: this.cars.map((c) => c.state),
        position: playerPos?.position ?? 1,
        totalRacers: this.cars.length,
        lap: this.playerCar.tracker.lap + (this.racing ? 1 : 0),
        totalLaps: MODES[this.raceData.mode].usesLaps ? this.raceData.laps : 0,
        raceTime: this.raceTime,
        bestLap: this.playerCar.bestLap,
        lastLap: this.playerCar.lastLap,
        speed: Math.abs(this.playerCar.controller.speed) * 0.36,
        wrongWay: this.isWrongWay(),
        minimap: this.minimapGeometry,
        controlStyle: this.keyboard.style,
        minimapMarker:
          this.raceData.mode === 'towrush' && this.towTruck
            ? {
                x: this.towTruck.x,
                y: this.towTruck.y,
                color: 0xf2c314,
              }
            : null,
      },
      dt,
      modeHud,
    );

    // The engine sound follows the player's speed.
    this.audio.updateEngine(
      this.playerCar.controller.speed,
      VEHICLE.maxSpeed,
      this.playerCar.controller.drifting,
    );
  }

  /** True when the player is driving against the direction of the race. */
  private isWrongWay(): boolean {
    if (!this.racing) {
      this.wrongWayTimer = 0;
      return false;
    }
    const car = this.playerCar;
    if (Math.abs(car.controller.speed) < 60) return false;
    // The direction of travel on the racing line at the closest point.
    const line = this.track.waypoints;
    if (line.length < 4) return false;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < line.length; i++) {
      const d = (line[i].x - car.controller.x) ** 2 + (line[i].y - car.controller.y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    // The direction is taken from the waypoint just ahead of the car on
    // the line. A short distance is used, because a long one picks up
    // the corner the car is about to reach and would read as driving
    // the wrong way on a straight.
    const next = line[(best + 1) % line.length];
    // The car's heading is measured on the screen, so the direction to a
    // point has to be converted the same way the AI does it.
    const target = Math.atan2(
      -(next.x - car.controller.x),
      -(next.y - car.controller.y),
    );
    let diff = car.controller.angle - target;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    // The warning has to hold for a moment before it is shown, so that
    // a car that is merely taking a corner does not flash it up.
    if (Math.abs(diff) > Math.PI * 0.75) {
      this.wrongWayTimer += 0.05;
    } else {
      this.wrongWayTimer = 0;
    }
    return this.wrongWayTimer > 0.6;
  }

  private rearWheelPosition(car: CarRuntime): { x: number; y: number } {
    // The car points up the screen when its angle is zero, so "back" is
    // opposite to the forward vector.
    const back = VEHICLE.halfLength * 0.78;
    const side = VEHICLE.halfWidth * 0.82;
    const fx = -Math.sin(car.controller.angle);
    const fy = -Math.cos(car.controller.angle);
    const rx = -Math.cos(car.controller.angle);
    const ry = Math.sin(car.controller.angle);
    return {
      x: car.controller.x - fx * back + rx * side,
      y: car.controller.y - fy * back + ry * side,
    };
  }

  // -----------------------------------------------------------------------
  // Debug
  // -----------------------------------------------------------------------
  private drawDebug(): void {
    const g = this.debugGraphics;
    g.clear();
    const world = this.track.config.world;

    // Barriers.
    g.lineStyle(3, 0xff00ff, 0.8);
    for (const barrier of this.track.barriers) {
      const pts = barrier.points;
      if (pts.length < 2) continue;
      g.beginPath();
      g.moveTo(pts[0].x * world.width, pts[0].y * world.height);
      for (let i = 1; i < pts.length; i++) {
        g.lineTo(pts[i].x * world.width, pts[i].y * world.height);
      }
      g.strokePath();
    }

    // Checkpoints.
    g.lineStyle(2, 0xffee00, 0.9);
    for (const cp of this.track.checkpoints) {
      g.strokeCircle(cp.x, cp.y, cp.r);
    }

    // The racing line.
    g.lineStyle(2, 0x00e5ff, 0.7);
    const line = this.track.waypoints;
    if (line.length > 1) {
      g.beginPath();
      g.moveTo(line[0].x, line[0].y);
      for (let i = 1; i < line.length; i++) {
        g.lineTo(line[i].x, line[i].y);
      }
      g.strokePath();
    }

    // Spawn positions.
    g.fillStyle(0x50ff78, 0.9);
    for (const p of this.track.config.startGrid) {
      g.fillRect(p.x * world.width - 16, p.y * world.height - 16, 32, 32);
    }

    // The finish line sensor.
    const start = this.track.config.startLine;
    const fx = start.x * world.width;
    const fy = start.y * world.height;
    g.lineStyle(4, 0xff5040, 1);
    g.strokeRect(fx - 20, fy - start.length * world.height, 40, start.length * world.height * 2);

    // Surface zones: the grid of cells, coloured by surface.
    for (const zone of this.track.surfaces) {
      if (zone.type !== 'grid' || !zone.grid) continue;
      const cell = world.width / zone.cells;
      for (let gy = 0; gy < zone.grid.length; gy++) {
        for (let gx = 0; gx < zone.grid[gy].length; gx++) {
          const value = zone.grid[gy][gx];
          if (value === 'asphalt' || value === 'kerb') continue;
          const color =
            value === 'sand' ? 0xd8b681 : value === 'grass' ? 0x63a83c : 0xff00ff;
          g.fillStyle(color, 0.35);
          g.fillRect(gx * cell, gy * cell, cell, cell);
        }
      }
    }

    // Dynamic objects.
    for (const prop of this.track.props) {
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(prop.x, prop.y, 18);
    }
  }

  // -----------------------------------------------------------------------
  // Player actions
  // -----------------------------------------------------------------------
  private resetPlayer(): void {
    const car = this.playerCar;
    const grid = this.track.config.startGrid[0];
    const world = this.track.config.world;
    car.controller.reset(grid.x * world.width, grid.y * world.height, grid.angle);
    car.tracker = createLapTracker();
    car.progress = 0;
  }

  private togglePause(): void {
    if (this.finished) return;
    this.paused = !this.paused;
    if (this.paused) {
      this.scene.launch('pause', { race: this.scene.key });
      this.scene.pause();
    } else {
      this.scene.stop('pause');
      this.scene.resume();
    }
  }

  /** Called when the race ends. */
  private finishRace(): void {
    if (this.finished) return;
    this.finished = true;
    this.audio.play('victory');
    const playerWon = this.mode.isWinner(this.playerCar.state);
    if (playerWon) {
      const { width, height } = this.scale;
      this.effects.emitConfetti(width / 2, height / 3);
    }
    // The results screen comes up after a moment, so that the last thing
    // the player sees is the finish. The wait is run by the scene's own
    // clock rather than by a timer event, so that it cannot be lost if
    // the scene is paused in between.
    this.resultsDelay = 0.9;
  }

  /** The delay before the results screen appears, in seconds. */
  private resultsDelay = 0;

  /** Show the results screen. */
  private showResults(playerWon: boolean): void {
    this.scene.start('results', {
      mode: this.raceData.mode,
      results: this.buildResults(),
      playerWon,
    });
  }

  private buildResults(): {
    id: string;
    name: string;
    color: VehicleColorId;
    position: number;
    totalTime: number;
    bestLap: number;
    laps: number;
    isPlayer: boolean;
    eliminated: boolean;
    finished: boolean;
  }[] {
    const positions = computePositions(this.cars.map((c) => c.state));
    const byId = new Map(positions.map((p) => [p.id, p.position]));
    return this.cars
      .map((c) => ({
        id: c.id,
        name: c.name,
        color: c.color,
        position: byId.get(c.id) ?? this.cars.length,
        totalTime: c.finishTime || this.raceTime,
        bestLap: c.bestLap,
        laps: c.tracker.lap,
        isPlayer: c.isPlayer,
        eliminated: c.eliminated,
        finished: c.finished,
      }))
      .sort((a, b) => a.position - b.position);
  }

  /**
   * React to the car running into the edge of the track.
   *
   * The barrier is a sensor, so it does not stop the car; it only tells
   * the game that the car has left the racing surface. The sound and
   * the camera shake make the moment feel like an impact.
   */
  private onBarrierHit(): void {
    const car = this.playerCar;
    const speed = Math.abs(car.controller.speed);
    if (speed < 120) {
      return;
    }
    this.audio.play('tire-impact', { volume: Math.min(0.8, speed / 600) });
    this.addShake(Math.min(10, speed / 90));
    this.effects.emitImpact(car.controller.x, car.controller.y, speed / 500);
  }

  /**
   * React to a collision between two vehicles.
   *
   * The impact shakes the camera, plays a sound and knocks the AI out
   * of its rhythm so that it recovers instead of ploughing on.
   */
  private onVehicleCollision(labels: Array<string | undefined>): void {
    const playerInvolved = labels.includes('vehicle') && this.cars.some(
      (c) => !c.isPlayer && c.controller.physicsBody?.label === 'vehicle',
    );
    void playerInvolved;

    // The severity is derived from how fast the cars were travelling.
    let severity = 0;
    for (const car of this.cars) {
      const body = car.controller.physicsBody;
      if (!body) continue;
      const speed = Math.hypot(body.velocity.x, body.velocity.y) * 60;
      severity = Math.max(severity, speed / 900);
    }
    if (severity < 0.18) {
      return;
    }

    this.addShake(severity * 16);
    this.audio.play('collision', { volume: Math.min(1, severity) });

    // The AI that was hit needs a moment to recover.
    for (const car of this.cars) {
      if (car.ai) {
        car.ai.onCollision(severity);
      }
    }
  }

  /**
   * Keep a car on the track.
   *
   * The barrier is a cloud of small static bodies, which stops a car
   * from leaving the road but can still be squeezed through where the
   * track folds back on itself. This is the backstop: a car that has
   * ended up off the racing surface is slowed down hard and pushed back
   * towards the road, so that it always finds its way back on.
   */
  private containToTrack(car: CarRuntime, dt: number): void {
    const body = car.controller.physicsBody;
    if (!body) return;
    const x = car.controller.x;
    const y = car.controller.y;
    // Find the nearest point of the racing line and pull the car towards
    // it. The search is done against a coarse grid of the line so that
    // it does not have to walk the whole list every frame.
    const line = this.track.waypoints;
    if (line.length === 0) return;
    const best = this.nearestLinePoint(x, y);
    if (!best) return;
    const distance = Math.hypot(best.x - x, best.y - y);
    // The car is on the racing line when it is within about a car's
    // width of it.
    if (distance < 70) {
      return;
    }
    // Push the car back onto the road. The push is gentle when the car
    // is only a little off, and firm when it has left the circuit
    // altogether, so that a car which has been squeezed off the road
    // finds its way back instead of being stuck there.
    const nx = (best.x - x) / distance;
    const ny = (best.y - y) / distance;
    const firm = distance > 340;
    const push = (firm ? 3200 : 950) * dt;
    Matter.Body.setPosition(body as unknown as MatterBody, {
      x: x + nx * push,
      y: y + ny * push,
    });
    // The car's speed is taken out of it as well, so that it does not
    // plough straight back into the scenery.
    car.controller.slowDown(firm ? 0.2 : 0.6);
  }

  /**
   * The nearest point of the racing line.
   *
   * The line is bucketed into a coarse grid so that the search only has
   * to look at the points nearby.
   */
  private nearestLinePoint(x: number, y: number): { x: number; y: number } | null {
    if (this.lineGrid.size === 0) {
      this.buildLineGrid();
    }
    const cell = 200;
    const gx = Math.floor(x / cell);
    const gy = Math.floor(y / cell);
    let best: { x: number; y: number } | null = null;
    let bestD = Infinity;
    for (let ring = 0; ring < 6; ring++) {
      for (let iy = gy - ring; iy <= gy + ring; iy++) {
        for (let ix = gx - ring; ix <= gx + ring; ix++) {
          if (ring > 0 && Math.abs(ix - gx) !== ring && Math.abs(iy - gy) !== ring) {
            continue;
          }
          const bucket = this.lineGrid.get(`${ix},${iy}`);
          if (!bucket) continue;
          for (const p of bucket) {
            const d = (p.x - x) ** 2 + (p.y - y) ** 2;
            if (d < bestD) {
              bestD = d;
              best = p;
            }
          }
        }
      }
      // Once something has been found, one more ring is enough.
      if (best && ring >= 1) break;
    }
    if (best) return best;
    // Fall back to a full search, which only happens once.
    const line = this.track.waypoints;
    for (const p of line) {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    return best;
  }

  private buildLineGrid(): void {
    this.lineGrid.clear();
    const cell = 200;
    for (const p of this.track.waypoints) {
      const key = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`;
      const bucket = this.lineGrid.get(key);
      if (bucket) bucket.push(p);
      else this.lineGrid.set(key, [p]);
    }
  }

  /** Move an eliminated car out of the way. */
  private moveCarToVoid(car: CarRuntime): void {
    car.sprite.setAlpha(0.25);
    car.shadow.setAlpha(0.12);
    const body = car.controller.physicsBody;
    if (body) {
      Matter.Body.setPosition(body, { x: -500, y: -500 });
    }
  }

  /**
   * Check whether any car has been loaded onto the tow truck.
   *
   * The first car that is properly on the platform wins the race.
   */
  checkTowPlatform(): void {
    if (this.raceData.mode !== 'towrush' || !this.towTruck) return;
    const mode = this.mode as TowRushMode;
    for (const car of this.cars) {
      if (car.eliminated || car.finished) continue;
      if (
        isOnPlatform(
          this.towTruck,
          car.controller.x,
          car.controller.y,
          car.controller.angle,
        )
      ) {
        if (mode.reportVehicleLoaded(car.id, this.raceTime)) {
          car.finished = true;
          car.finishTime = this.raceTime;
          this.finishRace();
        }
        return;
      }
    }
  }

  /** Remove the tow truck and its sensor from the world. */
  private clearTowTruck(): void {
    if (!this.towTruck) {
      return;
    }
    // The truck's sensor is a physics body, so it has to be removed from
    // the world by hand.
    if (this.matter?.world?.localWorld) {
      Matter.Composite.remove(
        this.matter.world.localWorld as unknown as Matter.Composite,
        this.towTruck.sensor,
      );
    }
    this.towTruck.container.destroy();
    this.towTruck = null;
  }

  shutdown(): void {
    this.clearTowTruck();
    this.touchControls?.destroy();
    this.dynamicObjects?.destroy();
    this.keyboard?.destroy();
    this.audio?.stopLoops();
    this.effects?.destroy();
    this.hud?.destroy();
    this.light?.destroy();
  }
}
