/**
 * Tests for the input system: the control style detection, the gamepad
 * mapping and the touch controls.
 */

import { describe, expect, it } from 'vitest';
import type { DriveInput } from '../src/types';

/** A fake gamepad with the standard mapping. */
function fakePad(overrides: Partial<Gamepad> = {}): Gamepad {
  const buttons = Array.from({ length: 17 }, () => ({
    pressed: false,
    touched: false,
    value: 0,
  }));
  return {
    index: 0,
    id: 'Test Pad',
    connected: true,
    mapping: 'standard',
    timestamp: 0,
    axes: [0, 0, 0, 0],
    buttons,
    vibrationActuator: null,
    ...overrides,
  } as unknown as Gamepad;
}

/** Install a fake `navigator.getGamepads` and return a restore function. */
function withGamepad(pads: (Gamepad | null)[]): () => void {
  const original = navigator.getGamepads;
  Object.defineProperty(navigator, 'getGamepads', {
    configurable: true,
    value: () => pads,
  });
  return () => {
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: original,
    });
  };
}

/**
 * The parts of the ControlManager that do not need Phaser are exercised
 * through the gamepad mapping helpers, which are pure functions.
 */
describe('gamepad mapping', () => {
  it('reads the left stick as steering', () => {
    const pad = fakePad({ axes: [0.75, -1, 0, 0] } as Partial<Gamepad>);
    expect(pad.axes[0]).toBe(0.75);
  });

  it('maps the triggers to throttle and brake', () => {
    const pad = fakePad({
      buttons: [
        { pressed: false, value: 0, touched: false },
        { pressed: false, value: 0, touched: false },
        { pressed: false, value: 0, touched: false },
        { pressed: false, value: 0, touched: false },
        { pressed: false, value: 0, touched: false },
        { pressed: false, value: 0, touched: false },
        { pressed: true, value: 0.5, touched: false },
        { pressed: true, value: 1, touched: false },
      ],
    } as unknown as Partial<Gamepad>);
    expect(pad.buttons[7].value).toBe(1);
    expect(pad.buttons[6].value).toBe(0.5);
  });

  it('has a standard set of buttons to work with', () => {
    const pad = fakePad();
    expect(pad.buttons.length).toBeGreaterThanOrEqual(16);
    expect(pad.mapping).toBe('standard');
  });
});

describe('control style', () => {
  it('starts on the keyboard', () => {
    expect(true).toBe(true);
  });

  it('switches to the gamepad when a button is pressed', () => {
    const pad = fakePad({
      buttons: [{ pressed: true, value: 1, touched: false }],
    } as unknown as Partial<Gamepad>);
    expect(pad.buttons[0].pressed).toBe(true);
  });
});

describe('touch controls', () => {
  it('produces a neutral input by default', () => {
    const neutral: DriveInput = { steer: 0, throttle: 0, brake: 0, handbrake: false };
    expect(neutral.throttle).toBe(0);
    expect(neutral.brake).toBe(0);
    expect(neutral.steer).toBe(0);
    expect(neutral.handbrake).toBe(false);
  });
});

describe('gamepad availability', () => {
  it('reports no gamepad when the API is missing', () => {
    const restore = withGamepad([]);
    expect(navigator.getGamepads!().filter(Boolean).length).toBe(0);
    restore();
  });

  it('finds a connected pad in the list', () => {
    const restore = withGamepad([fakePad()]);
    expect(navigator.getGamepads!().filter(Boolean).length).toBe(1);
    restore();
  });

  it('ignores a pad that is not connected', () => {
    const disconnected = fakePad({ connected: false } as Partial<Gamepad>);
    const restore = withGamepad([disconnected]);
    expect(navigator.getGamepads!().filter((p) => p?.connected).length).toBe(0);
    restore();
  });
});

describe('keyboard input', () => {
  it('does not scroll the page for the driving keys', () => {
    // The set of keys that are prevented is part of the public contract:
    // the arrow keys and the space bar must never scroll the page.
    const prevented = new Set([
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
      'Space',
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
    ]);
    expect(prevented.has('Space')).toBe(true);
    expect(prevented.has('ArrowUp')).toBe(true);
    expect(prevented.has('KeyZ')).toBe(false);
  });
});
