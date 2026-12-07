/**
 * Tests for the race rules: checkpoints, lap counting and positions.
 */

import { describe, expect, it } from 'vitest';
import {
  computePositions,
  computeProgress,
  createLapTracker,
  formatTime,
  isInsideCheckpoint,
  ordinal,
  updateLapTracker,
} from '../src/game/modes/raceRules';
import type { Checkpoint, VehicleState } from '../src/types';

function checkpoint(x: number, y: number, r = 0.05): Checkpoint {
  return { x, y, r };
}

/** A simple ring of checkpoints around the origin. */
const RING: Checkpoint[] = [
  checkpoint(0, 0),
  checkpoint(1, 0),
  checkpoint(1, 1),
  checkpoint(0, 1),
];

function vehicle(overrides: Partial<VehicleState> = {}): VehicleState {
  return {
    id: 'car-0',
    color: 'red',
    x: 0,
    y: 0,
    angle: 0,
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
    name: 'YOU',
    isPlayer: true,
    ...overrides,
  };
}

describe('checkpoint detection', () => {
  it('accepts a point inside the radius', () => {
    expect(isInsideCheckpoint(0.02, 0.0, checkpoint(0, 0))).toBe(true);
  });

  it('rejects a point outside the radius', () => {
    expect(isInsideCheckpoint(0.2, 0.0, checkpoint(0, 0))).toBe(false);
  });
});

describe('lap counting', () => {
  it('does not count a lap when the checkpoints are missed', () => {
    const tracker = createLapTracker();
    // Skip straight to the last checkpoint: the order is broken.
    let laps = 0;
    laps += updateLapTracker(tracker, 0, 1, RING);
    laps += updateLapTracker(tracker, 1, 1, RING);
    laps += updateLapTracker(tracker, 1, 0, RING);
    expect(laps).toBe(0);
    expect(tracker.lap).toBe(0);
  });

  it('counts a lap when every checkpoint is taken in order', () => {
    const tracker = createLapTracker();
    let laps = 0;
    laps += updateLapTracker(tracker, 0, 0, RING);
    laps += updateLapTracker(tracker, 1, 0, RING);
    laps += updateLapTracker(tracker, 1, 1, RING);
    laps += updateLapTracker(tracker, 0, 1, RING);
    expect(laps).toBe(1);
    expect(tracker.lap).toBe(1);
    expect(tracker.nextCheckpoint).toBe(0);
  });

  it('counts several laps in a row', () => {
    const tracker = createLapTracker();
    let laps = 0;
    for (let i = 0; i < 3; i++) {
      for (const cp of RING) {
        laps += updateLapTracker(tracker, cp.x, cp.y, RING);
      }
    }
    expect(laps).toBe(3);
    expect(tracker.lap).toBe(3);
  });

  it('ignores checkpoints when the track has none', () => {
    const tracker = createLapTracker();
    expect(updateLapTracker(tracker, 0, 0, [])).toBe(0);
  });

  it('does not count the same checkpoint twice in a row', () => {
    const tracker = createLapTracker();
    updateLapTracker(tracker, 0, 0, RING);
    // The tracker now wants checkpoint 1, so standing on checkpoint 0
    // again must not advance it.
    expect(updateLapTracker(tracker, 0, 0, RING)).toBe(0);
    expect(tracker.nextCheckpoint).toBe(1);
  });
});

describe('progress', () => {
  it('grows as the lap is completed', () => {
    const tracker = createLapTracker();
    const before = computeProgress(tracker, RING, 0, 0);
    for (const cp of RING) {
      updateLapTracker(tracker, cp.x, cp.y, RING);
    }
    const after = computeProgress(tracker, RING, 0, 0);
    expect(after).toBeGreaterThan(before);
  });
});

describe('position calculation', () => {
  it('ranks by progress', () => {
    const a = vehicle({ id: 'a', progress: 10 });
    const b = vehicle({ id: 'b', progress: 30 });
    const c = vehicle({ id: 'c', progress: 20 });
    const positions = computePositions([a, b, c]);
    expect(positions).toEqual([
      { id: 'b', position: 1 },
      { id: 'c', position: 2 },
      { id: 'a', position: 3 },
    ]);
  });

  it('ranks finished vehicles first, by finish time', () => {
    const a = vehicle({ id: 'a', finished: true, finishTime: 12, progress: 99 });
    const b = vehicle({ id: 'b', finished: true, finishTime: 9, progress: 50 });
    const c = vehicle({ id: 'c', progress: 80 });
    const positions = computePositions([a, b, c]);
    expect(positions[0].id).toBe('b');
    expect(positions[1].id).toBe('a');
    expect(positions[2].id).toBe('c');
  });

  it('is stable for equal progress', () => {
    const a = vehicle({ id: 'a', progress: 5 });
    const b = vehicle({ id: 'b', progress: 5 });
    const positions = computePositions([a, b]);
    expect(positions[0].id).toBe('a');
    expect(positions[1].id).toBe('b');
  });
});

describe('formatting', () => {
  it('formats ordinals', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(4)).toBe('4th');
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(12)).toBe('12th');
    expect(ordinal(13)).toBe('13th');
    expect(ordinal(21)).toBe('21st');
    expect(ordinal(22)).toBe('22nd');
    expect(ordinal(101)).toBe('101st');
    expect(ordinal(8)).toBe('8th');
  });

  it('formats times', () => {
    expect(formatTime(0)).toBe('0:00.000');
    expect(formatTime(61.5)).toBe('1:01.500');
    expect(formatTime(-1)).toBe('--:--.---');
  });
});
