/**
 * The on-screen touch controls.
 *
 * They are drawn only on devices that need them, so a desktop player
 * never sees them. The layout is the classic one: a steering pad on the
 * left and the throttle and brake on the right.
 *
 * The controls produce a `DriveInput` in exactly the same way as the
 * keyboard and the gamepad, so the vehicle code does not have to know
 * where the input came from.
 */

import Phaser from 'phaser';
import type { DriveInput } from '../../types';
import { PALETTE } from '../config/theme';

/** The radius of the steering pad, in screen pixels. */
const STEER_RADIUS = 78;
/** The radius of the thumb stick that moves inside the pad. */
const KNOB_RADIUS = 34;

export class TouchControls {
  /** The input the controls currently ask for. */
  readonly input: DriveInput = {
    steer: 0,
    throttle: 0,
    brake: 0,
    handbrake: false,
  };

  private steerPointer: number | null = null;
  private steerOrigin = { x: 0, y: 0 };
  private steerKnob!: Phaser.GameObjects.Graphics;
  private steerPad!: Phaser.GameObjects.Graphics;
  private throttlePointer: number | null = null;
  private brakePointer: number | null = null;
  private handbrakePointer: number | null = null;
  private handbrakeDown = false;
  private container!: Phaser.GameObjects.Container;
  private visible = false;

  constructor(private readonly scene: Phaser.Scene) {}

  /** Build the controls. They start hidden. */
  create(): void {
    const { width, height } = this.scene.scale;
    this.container = this.scene.add.container(0, 0).setDepth(1200);

    // --- steering pad, bottom left -------------------------------------
    this.steerPad = this.scene.add.graphics();
    this.steerKnob = this.scene.add.graphics();
    this.container.add([this.steerPad, this.steerKnob]);

    // --- throttle and brake, bottom right -------------------------------
    const throttleX = width - 96;
    const brakeX = width - 210;
    const buttonY = height - 104;

    this.container.add(this.makeButton(throttleX, buttonY, 62, 'GAS', 0x2fb14a));
    this.container.add(this.makeButton(brakeX, buttonY, 62, 'BRAKE', 0xe23b3b));
    this.container.add(
      this.makeButton(width / 2, height - 44, 54, 'DRIFT', PALETTE.yellow),
    );

    this.drawSteer(0, 0);
    this.container.setVisible(false);
  }

  private makeButton(
    x: number,
    y: number,
    radius: number,
    label: string,
    color: number,
  ): Phaser.GameObjects.Container {
    const container = this.scene.add.container(x, y);
    const bg = this.scene.add
      .circle(0, 0, radius, PALETTE.ink, 0.55)
      .setStrokeStyle(3, color, 0.85);
    const text = this.scene.add
      .text(0, 0, label, {
        fontFamily: '"Arial Black", Impact, system-ui, sans-serif',
        fontSize: '18px',
        color: '#f4f4f0',
        align: 'center',
      })
      .setOrigin(0.5);
    container.add([bg, text]);
    container.setData('radius', radius);
    container.setData('color', color);
    container.setData('bg', bg);
    return container;
  }

  /** Show or hide the controls. */
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.container.setVisible(visible);
    if (!visible) {
      this.reset();
    }
  }

  isVisible(): boolean {
    return this.visible;
  }

  private reset(): void {
    this.input.steer = 0;
    this.input.throttle = 0;
    this.input.brake = 0;
    this.input.handbrake = false;
    this.steerPointer = null;
    this.throttlePointer = null;
    this.brakePointer = null;
    this.handbrakePointer = null;
    this.handbrakeDown = false;
    this.drawSteer(0, 0);
  }

  /** Attach the pointer handlers. */
  bind(): void {
    this.scene.input.on('pointerdown', this.onPointerDown, this);
    this.scene.input.on('pointermove', this.onPointerMove, this);
    this.scene.input.on('pointerup', this.onPointerUp, this);
    this.scene.input.on('pointerupoutside', this.onPointerUp, this);
  }

  private hitButton(x: number, y: number): Phaser.GameObjects.Container | null {
    for (const child of this.container.list) {
      if (!(child instanceof Phaser.GameObjects.Container)) continue;
      const radius = child.getData('radius') as number;
      if (Phaser.Math.Distance.Between(x, y, child.x, child.y) <= radius) {
        return child;
      }
    }
    return null;
  }

  private readonly onPointerDown = (pointer: Phaser.Input.Pointer) => {
    if (!this.visible) return;
    const button = this.hitButton(pointer.x, pointer.y);
    if (button) {
      const label = (button.getData('label') as string) ?? '';
      if (label === 'GAS') {
        this.throttlePointer = pointer.id;
      } else if (label === 'BRAKE') {
        this.brakePointer = pointer.id;
      } else if (label === 'DRIFT') {
        this.handbrakePointer = pointer.id;
        this.handbrakeDown = true;
      }
      this.highlight(button, true);
      return;
    }
    // Anything in the bottom left corner is the steering pad.
    if (pointer.x < this.scene.scale.width * 0.4 && pointer.y > this.scene.scale.height * 0.55) {
      this.steerPointer = pointer.id;
      this.steerOrigin = { x: pointer.x, y: pointer.y };
      this.drawSteer(pointer.x - this.steerOrigin.x, pointer.y - this.steerOrigin.y);
    }
  };

  private readonly onPointerMove = (pointer: Phaser.Input.Pointer) => {
    if (!this.visible) return;
    if (pointer.id === this.steerPointer) {
      const dx = pointer.x - this.steerOrigin.x;
      const dy = pointer.y - this.steerOrigin.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, STEER_RADIUS);
      const nx = dist > 0 ? (dx / dist) * clamped : 0;
      const ny = dist > 0 ? (dy / dist) * clamped : 0;
      this.input.steer = Phaser.Math.Clamp(nx / STEER_RADIUS, -1, 1);
      this.drawSteer(nx, ny);
    }
  };

  private readonly onPointerUp = (pointer: Phaser.Input.Pointer) => {
    if (pointer.id === this.steerPointer) {
      this.steerPointer = null;
      this.input.steer = 0;
      this.drawSteer(0, 0);
    }
    if (pointer.id === this.throttlePointer) {
      this.throttlePointer = null;
      this.input.throttle = 0;
    }
    if (pointer.id === this.brakePointer) {
      this.brakePointer = null;
      this.input.brake = 0;
    }
    if (pointer.id === this.handbrakePointer) {
      this.handbrakePointer = null;
      this.handbrakeDown = false;
    }
    this.input.handbrake = this.handbrakeDown;
    // Restore the button colours.
    for (const child of this.container.list) {
      if (child instanceof Phaser.GameObjects.Container) {
        this.highlight(child, false);
      }
    }
  };

  private highlight(button: Phaser.GameObjects.Container, on: boolean): void {
    const bg = button.getData('bg') as Phaser.GameObjects.Arc;
    if (!bg) return;
    const color = button.getData('color') as number;
    bg.setFillStyle(on ? color : PALETTE.ink, on ? 0.85 : 0.55);
  }

  private drawSteer(offsetX: number, offsetY: number): void {
    const g = this.steerPad;
    g.clear();
    const cx = 110;
    const cy = this.scene.scale.height - 104;
    g.fillStyle(PALETTE.ink, 0.4);
    g.fillCircle(cx, cy, STEER_RADIUS);
    g.lineStyle(3, PALETTE.panelEdge, 0.9);
    g.strokeCircle(cx, cy, STEER_RADIUS);
    // Direction hints.
    g.lineStyle(2, PALETTE.panelEdge, 0.7);
    g.beginPath();
    g.moveTo(cx - STEER_RADIUS + 12, cy);
    g.lineTo(cx - STEER_RADIUS + 30, cy);
    g.moveTo(cx + STEER_RADIUS - 12, cy);
    g.lineTo(cx + STEER_RADIUS - 30, cy);
    g.strokePath();

    const k = this.steerKnob;
    k.clear();
    k.fillStyle(PALETTE.yellow, 0.85);
    k.fillCircle(cx + offsetX, cy + offsetY, KNOB_RADIUS);
    k.lineStyle(3, PALETTE.ink, 0.6);
    k.strokeCircle(cx + offsetX, cy + offsetY, KNOB_RADIUS);
  }

  /** Update the input from the current pointer state. */
  update(): void {
    this.input.throttle = this.throttlePointer !== null ? 1 : 0;
    this.input.brake = this.brakePointer !== null ? 1 : 0;
    this.input.handbrake = this.handbrakeDown;
  }

  /** Release everything. */
  destroy(): void {
    this.scene.input.off('pointerdown', this.onPointerDown, this);
    this.scene.input.off('pointermove', this.onPointerMove, this);
    this.scene.input.off('pointerup', this.onPointerUp, this);
    this.scene.input.off('pointerupoutside', this.onPointerUp, this);
    this.container.destroy();
  }
}
