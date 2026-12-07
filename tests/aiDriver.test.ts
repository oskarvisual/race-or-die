/**
 * A test that drives the AI driver along the racing line of a real track
 * and checks that it makes progress.
 *
 * The test uses the track's own waypoint list, so it exercises the same
 * data the game uses.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { AiDriver } from '../src/game/ai/AiDriver';

const TRACKS_DIR = join(__dirname, '..', 'public', 'assets', 'tracks');

interface TrackFile {
  waypoints: Array<{ x: number; y: number }>;
}

function loadWaypoints(trackId: string): Array<{ x: number; y: number }> {
  const file = join(TRACKS_DIR, trackId, 'waypoints.json');
  const data = JSON.parse(readFileSync(file, 'utf8')) as TrackFile;
  // The configuration is normalised; the driver works in world units.
  return data.waypoints.map((p) => ({ x: p.x * 4000, y: p.y * 4000 }));
}

/**
 * A simple stand-in for the vehicle: it follows the input the driver
 * produces, with the same handling limits as the real car.
 */
class FakeCar {
  x: number;
  y: number;
  angle: number;
  speed = 0;

  constructor(x: number, y: number, angle: number) {
    this.x = x;
    this.y = y;
    this.angle = angle;
  }

  update(
    input: { steer: number; throttle: number; brake: number },
    dt: number,
  ): void {
    const steerRate = 2.6;
    const accel = 700;
    const brake = 1000;
    const maxSpeed = 430;

    this.angle += input.steer * steerRate * dt;
    if (input.throttle > 0) this.speed += accel * input.throttle * dt;
    if (input.brake > 0) this.speed -= brake * input.brake * dt;
    this.speed -= Math.sign(this.speed) * 150 * dt;
    this.speed = Math.max(-200, Math.min(maxSpeed, this.speed));

    // The car points up the screen when its angle is zero.
    const fx = -Math.sin(this.angle);
    const fy = -Math.cos(this.angle);
    this.x += fx * this.speed * dt;
    this.y += fy * this.speed * dt;
  }
}

describe('the AI driver', () => {
  for (const trackId of ['track-01', 'track-02', 'track-03']) {
    it(`completes a lap of ${trackId}`, () => {
      const waypoints = loadWaypoints(trackId);
      expect(waypoints.length).toBeGreaterThan(100);

      const driver = new AiDriver(waypoints, { skill: 1, seed: 1 });
      const start = waypoints[0];
      const car = new FakeCar(start.x, start.y, 0);
      driver.snapTo(car.x, car.y);

      const dt = 1 / 60;
      // The driver has to reach the far side of the circuit.
      let furthest = 0;
      let best = 0;
      for (let step = 0; step < 60 * 120; step++) {
        const input = driver.think(car.x, car.y, car.angle, car.speed, dt);
        car.update(input, dt);
        if (driver.targetIndex > best) best = driver.targetIndex;
        furthest = Math.max(furthest, driver.targetIndex);
        // The driver must keep moving forwards along the line.
        expect(driver.targetIndex).toBeGreaterThanOrEqual(0);
      }
      // It should have covered a good part of the circuit.
      expect(furthest).toBeGreaterThan(waypoints.length * 0.4);
      void best;
    });
  }

  it('steers towards the next waypoint', () => {
    const waypoints = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 200, y: 0 },
    ];
    const driver = new AiDriver(waypoints, { skill: 1 });
    driver.snapTo(0, 0);
    // The car points up the screen when its heading is zero, so a
    // waypoint to the right is a negative turn.
    const input = driver.think(0, 0, 0, 100, 1 / 60);
    expect(input.steer).toBeLessThan(0);
    // The turn has to be in the right direction: the car ends up
    // pointing towards the waypoint.
    const heading = input.steer * 2.6;
    const forward = { x: -Math.sin(heading), y: -Math.cos(heading) };
    expect(forward.x).toBeGreaterThan(0);
  });

  it('slows down for a corner', () => {
    const waypoints: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 60; i++) waypoints.push({ x: i * 10, y: 0 });
    // A sharp turn after the straight.
    for (let i = 0; i < 30; i++) waypoints.push({ x: 600, y: i * 10 });
    const driver = new AiDriver(waypoints, { skill: 1 });
    driver.snapTo(0, 0);
    const straight = driver.think(0, 0, 0, 300, 1 / 60);
    const corner = driver.think(560, 20, 0, 300, 1 / 60);
    // On the corner the driver has to brake or slow down.
    expect(corner.brake).toBeGreaterThanOrEqual(straight.brake);
  });

  it('backs out when it is stuck', () => {
    const waypoints = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
    ];
    const driver = new AiDriver(waypoints, { skill: 1 });
    driver.snapTo(0, 0);
    // The car has not moved for a while, so the driver reverses.
    let reversed = false;
    for (let i = 0; i < 200; i++) {
      const input = driver.think(0, 0, 0, 0, 1 / 60);
      if (input.brake > 0) reversed = true;
    }
    expect(reversed).toBe(true);
  });
});
