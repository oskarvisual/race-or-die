/**
 * The tow truck.
 *
 * In Tow Rush every car races for the flatbed truck. The first car that
 * gets properly onto the loading platform wins. The truck is built from
 * shapes because the downloaded assets do not include a tow truck model.
 *
 * The platform is a physics sensor, so the win is detected by the
 * simulation rather than by a distance check.
 */

import Phaser from 'phaser';
import { PALETTE } from '../config/theme';
import { Matter, type MatterBody } from '../physics/matter';

export interface TowTruck {
  /** The group that holds the truck's shapes. */
  container: Phaser.GameObjects.Container;
  /** The sensor that detects a car on the platform. */
  sensor: MatterBody;
  /** The position of the platform, in world units. */
  x: number;
  y: number;
  /** The width of the platform, in world units. */
  width: number;
  /** The depth of the platform, in world units. */
  depth: number;
  /** The heading the cars should have when they arrive, in radians. */
  angle: number;
}

export interface TowTruckOptions {
  x: number;
  y: number;
  /** The width of the platform, in world units. */
  platformWidth: number;
  /** The depth of the platform, in world units. */
  platformDepth: number;
  /** The heading of the truck, in radians. */
  angle: number;
}

/**
 * Build the tow truck and its loading platform.
 */
export function createTowTruck(
  scene: Phaser.Scene,
  options: TowTruckOptions,
): TowTruck {
  const container = scene.add.container(options.x, options.y).setDepth(15);
  // The truck is drawn in world units and has to match the scale of the
  // cars in the helicopter view.
  container.setScale(2.2);
  container.setRotation(options.angle);

  // The cab, at the front of the truck.
  const cab = scene.add
    .rectangle(0, -62, 92, 74, 0xd8541f)
    .setOrigin(0.5)
    .setStrokeStyle(5, 0x8f3413);
  const windscreen = scene.add
    .rectangle(0, -82, 66, 22, 0xbcd6e8)
    .setOrigin(0.5)
    .setStrokeStyle(3, 0x2b3038);
  const cabRoof = scene.add
    .rectangle(0, -40, 76, 12, 0xf07b1a)
    .setOrigin(0.5);

  // The flatbed, where the car is loaded.
  const bed = scene.add
    .rectangle(0, 22, 104, 132, 0x3b4252)
    .setOrigin(0.5)
    .setStrokeStyle(5, 0x252a35);
  const bedFloor = scene.add
    .rectangle(0, 24, 92, 118, 0x4b5468)
    .setOrigin(0.5);

  // The ramp at the back of the truck.
  const ramp = scene.add
    .triangle(0, 96, 0, 0, 46, 0, 0, 34, PALETTE.yellow, 0.85)
    .setOrigin(0.5, 0)
    .setStrokeStyle(3, PALETTE.ink, 0.6);

  // The warning stripes on the ramp.
  for (let i = 0; i < 3; i++) {
    const stripe = scene.add
      .rectangle(-18 + i * 18, 96, 7, 30, PALETTE.ink, 0.7)
      .setOrigin(0.5, 0);
    container.add(stripe);
  }

  // The loading platform, marked out in yellow.
  const platform = scene.add
    .rectangle(
      0,
      24,
      options.platformWidth,
      options.platformDepth,
      PALETTE.yellow,
      0.28,
    )
    .setOrigin(0.5)
    .setStrokeStyle(3, PALETTE.yellow, 0.85);

  container.add([bed, bedFloor, cab, cabRoof, windscreen, platform, ramp]);

  // The sensor that detects a car on the platform.
  const sensor = scene.matter.add.rectangle(
    options.x,
    options.y + 24,
    options.platformWidth,
    options.platformDepth,
    { isStatic: true, isSensor: true, label: 'tow-platform' },
  );
  Matter.Body.setPosition(sensor as unknown as MatterBody, {
    x: options.x,
    y: options.y + 24,
  });

  return {
    container,
    sensor: sensor as unknown as MatterBody,
    x: options.x,
    y: options.y,
    width: options.platformWidth,
    depth: options.platformDepth,
    angle: options.angle,
  };
}

/**
 * Check whether a vehicle is properly on the platform.
 *
 * The car has to be inside the platform *and* pointing the right way, so
 * that merely driving past the truck does not count.
 */
export function isOnPlatform(
  truck: TowTruck,
  x: number,
  y: number,
  angle: number,
): boolean {
  // The platform is offset from the truck's centre.
  const offset = 24;
  const px = truck.x + Math.sin(truck.angle) * offset;
  const py = truck.y - Math.cos(truck.angle) * offset;
  if (Math.abs(x - px) > truck.width / 2) return false;
  if (Math.abs(y - py) > truck.depth / 2) return false;
  // The car must be facing the same way as the truck.
  let diff = angle - truck.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return Math.abs(diff) < Math.PI * 0.55;
}
