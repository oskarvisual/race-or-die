/**
 * Race rules for RACE OR DIE: checkpoints, laps and positions.
 *
 * This module is pure logic with no Phaser or Matter.js dependency, which
 * keeps it unit-testable and makes it directly reusable by a future
 * authoritative server.
 */

import type { Checkpoint, RaceResultEntry, VehicleState } from '../../types';

/** How a lap is validated. */
export interface LapTracker {
  /** Index of the next checkpoint that must be reached. */
  nextCheckpoint: number;
  /** Number of checkpoints passed in the current lap. */
  checkpointsPassed: number;
  /** Number of completed laps. */
  lap: number;
  /** Whether the vehicle is currently on a valid racing line. */
  onTrack: boolean;
}

/** Create a tracker for a vehicle about to start a race. */
export function createLapTracker(): LapTracker {
  return { nextCheckpoint: 0, checkpointsPassed: 0, lap: 0, onTrack: true };
}

/**
 * Test whether a point falls inside a checkpoint.
 *
 * Checkpoints are circles in normalised track coordinates; the radius is
 * generous so that a car cannot slip between two of them.
 */
export function isInsideCheckpoint(
  x: number,
  y: number,
  checkpoint: Checkpoint,
): boolean {
  const dx = x - checkpoint.x;
  const dy = y - checkpoint.y;
  return dx * dx + dy * dy <= checkpoint.r * checkpoint.r;
}

/**
 * Advance a lap tracker with a vehicle's new position.
 *
 * Checkpoints must be taken **in order**. Passing checkpoint N+1 before
 * checkpoint N does not count, so cutting the course cannot shorten a lap.
 *
 * @returns the number of laps completed by this update (0 or 1)
 */
export function updateLapTracker(
  tracker: LapTracker,
  x: number,
  y: number,
  checkpoints: readonly Checkpoint[],
): number {
  if (checkpoints.length === 0) {
    return 0;
  }

  const cp = checkpoints[tracker.nextCheckpoint];
  if (!isInsideCheckpoint(x, y, cp)) {
    return 0;
  }

  // Passed a checkpoint. The final checkpoint of the lap sequence closes
  // the lap.
  tracker.nextCheckpoint = (tracker.nextCheckpoint + 1) % checkpoints.length;
  tracker.checkpointsPassed += 1;

  if (tracker.nextCheckpoint === 0) {
    tracker.lap += 1;
    return 1;
  }
  return 0;
}

/** Index of the checkpoint the vehicle is aiming for next. */
export function currentCheckpointIndex(tracker: LapTracker): number {
  return tracker.nextCheckpoint;
}

/**
 * Total race progress of a vehicle, expressed as a comparable number.
 *
 * Progress combines completed laps with the distance covered towards the
 * next checkpoint. Vehicles are ranked by this value, which correctly
 * handles the case where a car has crossed the start line but has not yet
 * reached the following checkpoint.
 */
export function computeProgress(
  tracker: LapTracker,
  checkpoints: readonly Checkpoint[],
  x: number,
  y: number,
): number {
  if (checkpoints.length === 0) {
    return tracker.lap;
  }
  const cp = checkpoints[tracker.nextCheckpoint];
  // Distance remaining to the next checkpoint, normalised to 0..1.
  const d = Math.hypot(x - cp.x, y - cp.y);
  const legFraction = Math.max(0, Math.min(1, 1 - d / 0.45));
  return tracker.lap + tracker.checkpointsPassed / checkpoints.length + legFraction * 0.9;
}

/**
 * Rank the racers.
 *
 * Finished vehicles are ordered by finish time, then everyone else by
 * progress. Ties are broken by id so the order is stable and deterministic
 * across machines - important for a future networked game.
 */
export function computePositions(
  vehicles: readonly VehicleState[],
): Array<{ id: string; position: number }> {
  const sorted = [...vehicles].sort((a, b) => {
    if (a.finished && b.finished) {
      if (a.finishTime !== b.finishTime) return a.finishTime - b.finishTime;
      return a.id.localeCompare(b.id);
    }
    if (a.finished) return -1;
    if (b.finished) return 1;
    if (a.progress !== b.progress) return b.progress - a.progress;
    return a.id.localeCompare(b.id);
  });
  return sorted.map((v, i) => ({ id: v.id, position: i + 1 }));
}

/** Ordinal suffix for a position: 1st, 2nd, 3rd, 4th ... */
export function ordinal(n: number): string {
  if (!Number.isFinite(n)) return '-';
  const v = Math.abs(Math.trunc(n));
  const rem100 = v % 100;
  if (rem100 >= 11 && rem100 <= 13) return `${v}th`;
  switch (v % 10) {
    case 1:
      return `${v}st`;
    case 2:
      return `${v}nd`;
    case 3:
      return `${v}rd`;
    default:
      return `${v}th`;
  }
}

/** Build the final leaderboard for the results screen. */
export function buildResults(
  vehicles: readonly VehicleState[],
): RaceResultEntry[] {
  const positions = computePositions(vehicles);
  const byId = new Map(positions.map((p) => [p.id, p.position]));
  return vehicles
    .map((v) => ({
      id: v.id,
      name: v.name,
      color: v.color,
      position: byId.get(v.id) ?? vehicles.length,
      totalTime: v.finishTime,
      bestLap: v.bestLapTime,
      laps: v.lap,
      isPlayer: v.isPlayer,
      eliminated: v.eliminated,
    }))
    .sort((a, b) => a.position - b.position);
}

/** Format a duration in seconds as `M:SS.mmm`. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}
