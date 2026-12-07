/**
 * Gamepad support.
 *
 * The game is playable with a keyboard, a gamepad or with the on-screen
 * touch controls. This module detects what is available so that the
 * interface can show the right prompts and so that the touch controls
 * only appear on devices that need them.
 *
 * The detection is deliberately generic: it looks for any device with a
 * gamepad API, and it does not care which mapping the browser reports, so
 * a standard gamepad works on every platform.
 */

import Phaser from 'phaser';
import type { DriveInput } from '../../types';

/** The style of control the player is using. */
export type ControlStyle = 'keyboard' | 'gamepad' | 'touch';

/** The buttons of a standard gamepad, by their standard mapping. */
const BUTTON = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LEFT_BUMPER: 4,
  RIGHT_BUMPER: 5,
  LEFT_TRIGGER: 6,
  RIGHT_TRIGGER: 7,
  SELECT: 8,
  START: 9,
  LEFT_STICK: 10,
  RIGHT_STICK: 11,
  DPAD_UP: 12,
  DPAD_DOWN: 13,
  DPAD_LEFT: 14,
  DPAD_RIGHT: 15,
} as const;

/**
 * Detects the control style the player is using.
 *
 * The style follows whatever the player touched last: pressing a gamepad
 * button switches the prompts over to the gamepad, and moving the mouse
 * or pressing a key switches them back to the keyboard.
 */
export class ControlManager {
  /** The style currently in use. */
  style: ControlStyle = 'keyboard';
  /** True when the device has a touch screen. */
  readonly touchAvailable: boolean;
  /** True when the touch controls should be shown. */
  touchControlsVisible = false;

  private gamepadIndex: number | null = null;
  private previousButtons: boolean[] = [];
  private keyListener = () => this.setStyle('keyboard');
  private pointerListener = () => this.setStyle('keyboard');

  constructor(private readonly scene: Phaser.Scene) {
    // Nothing to do here; the scene is used for the events.
    this.touchAvailable =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || (navigator.maxTouchPoints ?? 0) > 0);

    window.addEventListener('keydown', this.keyListener);
    window.addEventListener('pointerdown', this.pointerListener);
    window.addEventListener('gamepadconnected', this.onConnected);
    window.addEventListener('gamepaddisconnected', this.onDisconnected);
  }

  private readonly onConnected = (event: Event) => {
    const pad = (event as GamepadEvent).gamepad;
    if (pad) {
      this.gamepadIndex = pad.index;
      this.setStyle('gamepad');
    }
  };

  private readonly onDisconnected = (event: Event) => {
    const pad = (event as GamepadEvent).gamepad;
    if (pad && pad.index === this.gamepadIndex) {
      this.gamepadIndex = null;
      this.setStyle('keyboard');
    }
  };

  /** The connected gamepad, if there is one. */
  get gamepad(): Gamepad | null {
    const pads = navigator.getGamepads?.() ?? [];
    // The index remembered from the connection event is preferred, but the
    // list is scanned as well: some browsers only report the pads once
    // the first button is pressed.
    if (this.gamepadIndex !== null && pads[this.gamepadIndex]) {
      return pads[this.gamepadIndex];
    }
    for (const pad of pads) {
      if (pad && pad.connected) {
        this.gamepadIndex = pad.index;
        return pad;
      }
    }
    return null;
  }

  /** True when a gamepad is connected. */
  get hasGamepad(): boolean {
    return this.gamepad !== null;
  }

  private setStyle(style: ControlStyle): void {
    if (this.style === style) return;
    this.style = style;
    this.scene.events.emit('control-style', style);
  }

  /**
   * Read the gamepad's state as a `DriveInput`.
   *
   * The left stick steers, the right trigger accelerates and the left
   * trigger brakes. The shoulder buttons also work, and the A button is
   * the handbrake, so a gamepad that has no triggers is still usable.
   */
  readGamepad(): DriveInput | null {
    const pad = this.gamepad;
    if (!pad) return null;

    // A button press switches the interface over to the gamepad prompts.
    for (let i = 0; i < pad.buttons.length; i++) {
      const pressed = pad.buttons[i]?.pressed ?? false;
      if (pressed && !this.previousButtons[i]) {
        this.setStyle('gamepad');
      }
      this.previousButtons[i] = pressed;
    }
    // The same for the left stick.
    const lx = pad.axes[0] ?? 0;
    if (Math.abs(lx) > 0.4) {
      this.setStyle('gamepad');
    }

    const steer = lx;
    const rightTrigger = pad.buttons[BUTTON.RIGHT_TRIGGER]?.value ?? 0;
    const leftTrigger = pad.buttons[BUTTON.LEFT_TRIGGER]?.value ?? 0;
    const rightBumper = pad.buttons[BUTTON.RIGHT_BUMPER]?.pressed ? 1 : 0;
    const leftBumper = pad.buttons[BUTTON.LEFT_BUMPER]?.pressed ? 1 : 0;
    const handbrake = pad.buttons[BUTTON.A]?.pressed ?? false;

    const throttle = Math.max(rightTrigger, rightBumper);
    const brake = Math.max(leftTrigger, leftBumper);
    // The d-pad also steers, for pads that report the stick oddly.
    const dpad =
      (pad.buttons[BUTTON.DPAD_LEFT]?.pressed ? -1 : 0) +
      (pad.buttons[BUTTON.DPAD_RIGHT]?.pressed ? 1 : 0);

    if (steer === 0 && dpad !== 0) {
      // The d-pad steering is smoothed by the caller.
      return {
        steer: dpad,
        throttle,
        brake,
        handbrake,
      };
    }

    return { steer, throttle, brake, handbrake };
  }

  /** Show or hide the touch controls. */
  setTouchControlsVisible(visible: boolean): void {
    this.touchControlsVisible = visible && this.touchAvailable;
    this.scene.events.emit('touch-controls', this.touchControlsVisible);
  }

  /** Release the listeners. */
  destroy(): void {
    window.removeEventListener('keydown', this.keyListener);
    window.removeEventListener('pointerdown', this.pointerListener);
    window.removeEventListener('gamepadconnected', this.onConnected);
    window.removeEventListener('gamepaddisconnected', this.onDisconnected);
  }
}
