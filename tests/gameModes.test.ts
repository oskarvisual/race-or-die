/**
 * Tests for the game modes: the countdown state machine, the elimination
 * rules and the tow truck victory.
 */

import { describe, expect, it } from 'vitest';
import { ClassicRaceMode } from '../src/game/modes/ClassicRaceMode';
import { TowRushMode } from '../src/game/modes/TowRushMode';
import { KnockoutMode } from '../src/game/modes/KnockoutMode';
import type { ModeContext } from '../src/game/modes/GameMode';
import type { VehicleState } from '../src/types';

function vehicle(id: string, overrides: Partial<VehicleState> = {}): VehicleState {
  return {
    id,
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
    name: id.toUpperCase(),
    isPlayer: false,
    ...overrides,
  };
}

function context(vehicles: VehicleState[], laps = 3): ModeContext {
  return {
    time: 0,
    vehicles,
    playerId: vehicles[0]?.id ?? null,
    laps,
    checkpointCount: 12,
  };
}

describe('Classic Race', () => {
  it('does not finish before the player completes the laps', () => {
    const mode = new ClassicRaceMode();
    const cars = [vehicle('p', { isPlayer: true })];
    mode.init(context(cars));
    expect(mode.update(context(cars), 0.016)).toBe(false);
    expect(mode.isWinner(cars[0])).toBe(false);
  });

  it('declares the winner once the laps are done', () => {
    const mode = new ClassicRaceMode();
    const cars = [vehicle('p', { isPlayer: true, lap: 3, finished: true })];
    mode.init(context(cars));
    mode.update(context(cars), 0.016);
    expect(mode.isWinner(cars[0])).toBe(true);
    expect(mode.resultTitle(context(cars))).toBe('YOU WIN!');
  });

  it('shows "RACE COMPLETE!" when the player is not the winner', () => {
    const mode = new ClassicRaceMode();
    const cars = [
      vehicle('p', { isPlayer: true, lap: 1, progress: 2 }),
      vehicle('a', { lap: 3, finished: true, progress: 30 }),
    ];
    mode.init(context(cars));
    mode.update(context(cars), 0.016);
    expect(mode.isWinner(cars[1])).toBe(true);
    expect(mode.resultTitle(context(cars))).toBe('RACE COMPLETE!');
  });
});

describe('Tow Rush', () => {
  it('starts with nobody having won', () => {
    const mode = new TowRushMode();
    const cars = [vehicle('p', { isPlayer: true })];
    mode.init(context(cars));
    expect(mode.update(context(cars), 0.016)).toBe(false);
    expect(mode.isWinner(cars[0])).toBe(false);
  });

  it('declares the winner when a vehicle is loaded', () => {
    const mode = new TowRushMode();
    const cars = [vehicle('p', { isPlayer: true }), vehicle('a')];
    mode.init(context(cars));
    const won = mode.reportVehicleLoaded('p', 12.5);
    expect(won).toBe(true);
    expect(mode.isWinner(cars[0])).toBe(true);
    expect(mode.isWinner(cars[1])).toBe(false);
    expect(mode.resultTitle(context(cars))).toBe('YOU WIN!');
  });

  it('only accepts the first vehicle', () => {
    const mode = new TowRushMode();
    const cars = [vehicle('p', { isPlayer: true }), vehicle('a')];
    mode.init(context(cars));
    expect(mode.reportVehicleLoaded('p', 1)).toBe(true);
    expect(mode.reportVehicleLoaded('a', 2)).toBe(false);
  });

  it('shows the destination in the HUD', () => {
    const mode = new TowRushMode();
    const cars = [vehicle('p', { isPlayer: true })];
    mode.init(context(cars));
    mode.setDestination(100, 200);
    const hud = mode.hud(context(cars));
    expect(hud.headline).toBe('REACH THE TOW TRUCK!');
    expect(hud.destination).toEqual({ x: 100, y: 200 });
  });
});

describe('Knockout', () => {
  it('eliminates the last car after the interval', () => {
    const mode = new KnockoutMode({ interval: 20, firstDelay: 20 });
    const cars = [
      vehicle('p', { isPlayer: true, progress: 100 }),
      vehicle('a', { progress: 80 }),
      vehicle('b', { progress: 10 }),
    ];
    mode.init(context(cars));
    mode.update(context(cars), 19);
    expect(cars[2].eliminated).toBe(false);
    mode.update(context(cars), 2);
    expect(cars[2].eliminated).toBe(true);
    expect(cars[0].eliminated).toBe(false);
  });

  it('keeps eliminating until one car is left', () => {
    const mode = new KnockoutMode({ interval: 5, firstDelay: 5 });
    const cars = [
      vehicle('p', { isPlayer: true, progress: 100 }),
      vehicle('a', { progress: 80 }),
      vehicle('b', { progress: 10 }),
    ];
    mode.init(context(cars));
    mode.update(context(cars), 6);
    expect(cars[2].eliminated).toBe(true);
    mode.update(context(cars), 6);
    expect(cars[1].eliminated).toBe(true);
    expect(cars[0].eliminated).toBe(false);
  });

  it('declares the survivor the winner', () => {
    const mode = new KnockoutMode({ interval: 5, firstDelay: 5 });
    const cars = [
      vehicle('p', { isPlayer: true, progress: 100 }),
      vehicle('b', { progress: 10 }),
    ];
    mode.init(context(cars));
    mode.update(context(cars), 6);
    expect(cars[1].eliminated).toBe(true);
    mode.update(context(cars), 0.1);
    expect(mode.isWinner(cars[0])).toBe(true);
  });

  it('shows the countdown and the number of survivors', () => {
    const mode = new KnockoutMode({ interval: 20, firstDelay: 20 });
    const cars = [
      vehicle('p', { isPlayer: true, progress: 100 }),
      vehicle('b', { progress: 10 }),
    ];
    mode.init(context(cars));
    mode.update(context(cars), 5);
    const hud = mode.hud(context(cars));
    expect(hud.remaining).toBe(2);
    expect(hud.countdown).toBe(15);
    expect(hud.countdownLabel).toBe('ELIMINATION IN');
  });

  it('warns the player when they are last', () => {
    const mode = new KnockoutMode({ interval: 20, firstDelay: 20 });
    const cars = [
      vehicle('p', { isPlayer: true, progress: 10 }),
      vehicle('b', { progress: 100 }),
    ];
    mode.init(context(cars));
    mode.update(context(cars), 16);
    const notes = mode.consumeNotifications();
    expect(notes.some((n) => n.text.includes("DANGER"))).toBe(true);
  });
});
