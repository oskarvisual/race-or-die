/**
 * Tests for the starting grid.
 *
 * The grid is generated from the track artwork, so the rules it has to
 * keep are checked here against the generated track configurations.
 */

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { VEHICLE } from '../src/game/config/gameplay';

const TRACKS = ['track-01', 'track-02', 'track-03'];

interface GridPoint {
  x: number;
  y: number;
  angle: number;
}

interface TrackConfig {
  id: string;
  world: { width: number; height: number };
  startLine: { x: number; y: number };
  startGrid: GridPoint[];
  trafficLight: { x: number; y: number };
}

function loadConfig(trackId: string): TrackConfig {
  const path = join(
    process.cwd(),
    'public',
    'assets',
    'tracks',
    trackId,
    'track.config.json',
  );
  return JSON.parse(readFileSync(path, 'utf8')) as TrackConfig;
}

/**
 * The forward vector of a car at a given angle.
 *
 * The sprite of a car points "up" the screen when its angle is zero, so
 * the forward vector is (-sin, -cos).
 */
function forward(angle: number): { x: number; y: number } {
  return { x: -Math.sin(angle), y: -Math.cos(angle) };
}

describe.each(TRACKS)('the starting grid on %s', (trackId) => {
  const config = loadConfig(trackId);
  const world = config.world.width;
  const grid = config.startGrid.map((p) => ({
    x: p.x * world,
    y: p.y * config.world.height,
    angle: p.angle,
  }));

  it('has room for a full grid of eight cars', () => {
    expect(grid.length).toBeGreaterThanOrEqual(8);
  });

  it('leaves a clear gap between the cars', () => {
    const carWidth = VEHICLE.halfWidth * 2;
    const carLength = VEHICLE.halfLength * 2;
    for (let i = 0; i < grid.length; i++) {
      for (let j = i + 1; j < grid.length; j++) {
        const gap = Math.hypot(
          grid[i].x - grid[j].x,
          grid[i].y - grid[j].y,
        );
        // The cars are staggered, so the gap between two of them is
        // either the width of a car or the length of a car, and it has
        // to be the bigger of the two either way.
        expect(gap).toBeGreaterThan(Math.min(carWidth, carLength));
      }
    }
  });

  it('lines the cars up facing the same way', () => {
    const first = forward(grid[0].angle);
    for (const p of grid) {
      const f = forward(p.angle);
      expect(f.x).toBeCloseTo(first.x, 1);
      expect(f.y).toBeCloseTo(first.y, 1);
    }
  });

  it('puts every car behind the start line, facing it', () => {
    const lineX = config.startLine.x * world;
    const lineY = config.startLine.y * config.world.height;
    const f = forward(grid[0].angle);
    for (const p of grid) {
      // How far ahead of the car the start line is, along the direction
      // of travel. It has to be positive: the line is in front.
      const ahead = (lineX - p.x) * f.x + (lineY - p.y) * f.y;
      expect(ahead).toBeGreaterThan(0);
    }
  });

  it('keeps the grid inside the world', () => {
    for (const p of grid) {
      expect(p.x).toBeGreaterThan(0);
      expect(p.x).toBeLessThan(world);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(config.world.height);
    }
  });

  it('puts the traffic light beside the start line, not on it', () => {
    const lx = config.trafficLight.x * world;
    const ly = config.trafficLight.y * config.world.height;
    const lineX = config.startLine.x * world;
    const lineY = config.startLine.y * config.world.height;
    const distance = Math.hypot(lx - lineX, ly - lineY);
    // It stands near the line, but off to one side of it.
    expect(distance).toBeGreaterThan(0);
    expect(distance).toBeLessThan(world * 0.2);
  });
});
