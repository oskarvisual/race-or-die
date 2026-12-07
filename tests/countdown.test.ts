/**
 * Tests for the countdown, the traffic light and the vehicle controller.
 */

import { describe, expect, it } from 'vitest';
import { COUNTDOWN, VEHICLE } from '../src/game/config/gameplay';
import { NEUTRAL_INPUT, type DriveInput } from '../src/types';

describe('countdown timing', () => {
  it('counts down three lights before the green', () => {
    expect(COUNTDOWN.lights).toBe(3);
    expect(COUNTDOWN.step).toBeGreaterThan(0);
    expect(COUNTDOWN.green).toBeGreaterThan(0);
  });

  it('has a total duration that covers every phase', () => {
    const total =
      COUNTDOWN.lead +
      COUNTDOWN.lights * COUNTDOWN.step +
      COUNTDOWN.green +
      COUNTDOWN.goBanner;
    expect(total).toBeGreaterThan(COUNTDOWN.lights * COUNTDOWN.step);
  });
});

describe('vehicle handling', () => {
  it('has a top speed above the reverse speed', () => {
    expect(VEHICLE.maxSpeed).toBeGreaterThan(VEHICLE.reverseMaxSpeed);
  });

  it('brakes harder than it accelerates', () => {
    expect(VEHICLE.braking).toBeGreaterThan(VEHICLE.acceleration);
  });

  it('has a lower grip while drifting', () => {
    expect(VEHICLE.driftGrip).toBeLessThan(VEHICLE.lateralGrip);
  });

  it('steers more at low speed than at high speed', () => {
    expect(VEHICLE.steerRateLow).toBeGreaterThan(VEHICLE.steerRateHigh);
  });
});

describe('neutral input', () => {
  it('asks for nothing', () => {
    expect(NEUTRAL_INPUT.throttle).toBe(0);
    expect(NEUTRAL_INPUT.brake).toBe(0);
    expect(NEUTRAL_INPUT.steer).toBe(0);
    expect(NEUTRAL_INPUT.handbrake).toBe(false);
  });
});

describe('drive input', () => {
  it('is a plain value that the AI and the player both produce', () => {
    const input: DriveInput = { steer: 0.5, throttle: 1, brake: 0, handbrake: false };
    expect(input.steer).toBe(0.5);
  });
});
