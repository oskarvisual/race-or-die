/**
 * Input abstraction for RACE OR DIE.
 *
 * The vehicle logic never talks to a keyboard directly. Instead a
 * `DriveInput` is produced by an *input source*; the keyboard is one
 * implementation, and a gamepad or a set of touch buttons can be added
 * later without touching the vehicle code.
 *
 * The `CombinedInputSource` below merges the three: whichever device the
 * player used last wins, so that a player with a gamepad plugged in does
 * not have to fight the keyboard.
 */

import Phaser from 'phaser';
import type { DriveInput } from '../../types';
import { ControlManager, type ControlStyle } from './ControlManager';
import { TouchControls } from './TouchControls';

export interface InputSource {
  /** Read the current intent. */
  read(): DriveInput;
  /** Optional hook so the source can consume events. */
  update?(dt: number): void;
  destroy?(): void;
}

/** Keys that must not scroll the page while the game is running. */
const GAME_KEYS = new Set([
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

/**
 * Keyboard input source.
 *
 * Steering is smoothed so that a keyboard feels analogue: the value
 * ramps towards the held direction instead of snapping to full lock.
 */
export class KeyboardInputSource implements InputSource {
  private keys = new Set<string>();
  private steer = 0;
  private readonly onKeyDown = (event: KeyboardEvent) => {
    if (GAME_KEYS.has(event.code)) {
      // Stop the browser from scrolling while driving.
      event.preventDefault();
    }
    this.keys.add(event.code);
  };
  private readonly onKeyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code);
  };
  private readonly onBlur = () => {
    this.keys.clear();
  };

  constructor() {
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  /** True while the given key is held. */
  isDown(code: string): boolean {
    return this.keys.has(code);
  }

  update(dt: number): void {
    const left = this.isDown('KeyA') || this.isDown('ArrowLeft');
    const right = this.isDown('KeyD') || this.isDown('ArrowRight');
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    // Ramp the steering so keyboard input feels like an analogue stick.
    const rate = target === 0 ? 6.5 : 4.2;
    const delta = target - this.steer;
    const step = rate * dt;
    if (Math.abs(delta) <= step) {
      this.steer = target;
    } else {
      this.steer += Math.sign(delta) * step;
    }
  }

  read(): DriveInput {
    const up = this.isDown('KeyW') || this.isDown('ArrowUp');
    const down = this.isDown('KeyS') || this.isDown('ArrowDown');
    return {
      steer: this.steer,
      throttle: up ? 1 : 0,
      brake: down ? 1 : 0,
      handbrake: this.isDown('Space'),
    };
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.keys.clear();
  }
}

/**
 * The input source the race uses.
 *
 * It reads the keyboard, the gamepad and the touch controls, and lets
 * the device the player used last take priority.
 */
export class CombinedInputSource implements InputSource {
  /** The style of control currently in use. */
  style: ControlStyle = 'keyboard';

  private readonly keyboard: KeyboardInputSource;
  private readonly controls: ControlManager;
  private touch: TouchControls | null = null;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly touchAvailable: boolean,
  ) {
    this.keyboard = new KeyboardInputSource();
    this.controls = new ControlManager(scene);
    this.scene.events.on('control-style', this.onStyleChanged, this);
  }

  /** Attach the touch controls, if the device has a touch screen. */
  attachTouch(touch: TouchControls): void {
    this.touch = touch;
    this.controls.setTouchControlsVisible(this.touchAvailable);
    // The control manager decides whether the controls are shown; the
    // touch controls follow it.
    this.scene.events.on('touch-controls', this.onTouchControls, this);
  }

  private readonly onTouchControls = (visible: boolean) => {
    this.touch?.setVisible(visible);
  };

  private readonly onStyleChanged = (style: ControlStyle) => {
    this.style = style;
    this.scene.events.emit('control-style-changed', style);
  };

  /** The connected gamepad, if there is one. */
  get hasGamepad(): boolean {
    return this.controls.hasGamepad;
  }

  /** True while the given key is held. */
  isKeyDown(code: string): boolean {
    return this.keyboard.isDown(code);
  }

  update(dt: number): void {
    this.keyboard.update(dt);
    this.touch?.update();
  }

  read(): DriveInput {
    // The touch controls win while a finger is on them.
    if (this.touch && this.touch.isVisible()) {
      const t = this.touch.input;
      if (t.throttle || t.brake || t.handbrake || t.steer !== 0) {
        return t;
      }
    }
    // Then the gamepad, if it is being used.
    const pad = this.controls.readGamepad();
    if (pad && this.style === 'gamepad') {
      return pad;
    }
    // Otherwise the keyboard.
    return this.keyboard.read();
  }

  destroy(): void {
    this.scene.events.off('control-style', this.onStyleChanged, this);
    this.controls.destroy();
    this.keyboard.destroy();
  }
}

/**
 * A source that always returns the same input. Used by the AI and by
 * vehicles that are waiting for the countdown.
 */
export class FixedInputSource implements InputSource {
  constructor(private input: DriveInput) {}

  read(): DriveInput {
    return this.input;
  }
}
