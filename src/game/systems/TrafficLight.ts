/**
 * The starting traffic light.
 *
 * The light lives in world space, above the start/finish line, so it
 * reads as part of the scene rather than as a HUD element. It counts
 * down three reds, then green, then a "GO!" banner, and finally fades
 * away.
 */

import Phaser from 'phaser';
import { COUNTDOWN } from '../config/gameplay';

export type LightPhase = 'idle' | 'red1' | 'red2' | 'red3' | 'green' | 'go' | 'done';

export class TrafficLight {
  /** The current phase of the countdown. */
  phase: LightPhase = 'idle';
  /** Seconds remaining in the current phase. */
  timer = 0;
  /** Total length of the countdown in seconds. */
  readonly totalDuration: number;

  private container!: Phaser.GameObjects.Container;
  private housing!: Phaser.GameObjects.Rectangle;
  private lamps: Phaser.GameObjects.Arc[] = [];
  private goText!: Phaser.GameObjects.Text;
  private elapsed = 0;

  constructor(
    private readonly scene: Phaser.Scene,
    x: number,
    y: number,
  ) {
    this.totalDuration =
      COUNTDOWN.lead +
      COUNTDOWN.lights * COUNTDOWN.step +
      COUNTDOWN.green +
      COUNTDOWN.goBanner;

    this.container = scene.add.container(x, y).setDepth(900);
    // The light is drawn in world units, and the camera looks down from
    // a height, so it is scaled up to match the cars. A start light is
    // about as tall as a car is long.
    this.container.setScale(1.55);

    // The housing.
    const body = scene.add
      .rectangle(0, 0, 46, 138, 0x14171f, 0.92)
      .setOrigin(0.5)
      .setStrokeStyle(4, 0x2b3040);
    this.housing = body;
    this.container.add(body);

    // The three lamps, top to bottom.
    const colors = [0xff3b30, 0xffc107, 0x2fd45a];
    for (let i = 0; i < 3; i++) {
      const lamp = scene.add
        .circle(0, -40 + i * 40, 14, 0x1c2029)
        .setStrokeStyle(3, 0x3a4054);
      this.lamps.push(lamp);
      this.container.add(lamp);
      void colors;
    }

    // The "GO!" banner.
    this.goText = scene.add
      .text(0, -84, 'GO!', {
        fontFamily: '"Arial Black", Impact, system-ui, sans-serif',
        fontSize: '58px',
        color: '#2fd45a',
        stroke: '#101218',
        strokeThickness: 8,
      })
      .setOrigin(0.5)
      .setVisible(false);

    this.container.add(this.goText);
    this.container.setVisible(false);
  }

  /** Begin the countdown. Vehicles stay locked until the green. */
  start(): void {
    this.phase = 'red1';
    this.timer = COUNTDOWN.lead + COUNTDOWN.step;
    this.elapsed = 0;
    this.container.setVisible(true);
    this.container.setAlpha(1);
    this.goText.setVisible(false);
    // The housing comes back up if the light is restarted.
    this.housing.setVisible(true);
    this.housing.setAlpha(1);
    for (const lamp of this.lamps) {
      lamp.setVisible(true);
      lamp.setAlpha(1);
    }
  }

  /** Update the light. Returns true when the countdown has finished. */
  update(dt: number): boolean {
    if (this.phase === 'idle' || this.phase === 'done') {
      return this.phase === 'done';
    }
    this.elapsed += dt;
    this.timer -= dt;

    switch (this.phase) {
      case 'red1':
        this.setLamps(0);
        if (this.timer <= 0) {
          this.phase = 'red2';
          this.timer = COUNTDOWN.step;
        }
        break;
      case 'red2':
        this.setLamps(0, 1);
        if (this.timer <= 0) {
          this.phase = 'red3';
          this.timer = COUNTDOWN.step;
        }
        break;
      case 'red3':
        this.setLamps(0, 1, 2);
        if (this.timer <= 0) {
          this.phase = 'green';
          this.timer = COUNTDOWN.green;
        }
        break;
      case 'green':
        this.setLamps(3);
        // The light has served its purpose: it comes down as soon as it
        // turns green, so the road ahead is clear to see.
        this.hideHousing();
        if (this.timer <= 0) {
          this.phase = 'go';
          this.timer = COUNTDOWN.goBanner;
          this.goText.setVisible(true);
          this.goText.setScale(0.4);
          this.goText.setAlpha(1);
          this.scene.tweens.add({
            targets: this.goText,
            scale: 1.25,
            duration: 260,
            ease: 'Back.easeOut',
          });
        }
        break;
      case 'go':
        this.setLamps(3);
        if (this.timer <= 0) {
          this.phase = 'done';
          this.container.setVisible(false);
          return true;
        }
        break;
    }
    return false;
  }

  /** True once the green light has been shown. */
  get green(): boolean {
    return this.phase === 'green' || this.phase === 'go' || this.phase === 'done';
  }

  /**
   * Take the light down now that it has gone green.
   *
   * The race starts the moment the light turns green, and the scene
   * stops updating the light from then on, so the light has to be put
   * away here rather than waiting for the next update. The "GO!"
   * banner goes with it.
   */
  dismiss(): void {
    this.hideHousing();
    this.goText.setVisible(true);
    this.goText.setScale(0.4);
    this.goText.setAlpha(1);
    this.scene.tweens.add({
      targets: this.goText,
      scale: 1.25,
      duration: 260,
      ease: 'Back.easeOut',
    });
  }

  /** Take the "GO!" banner down. */
  dismissGo(): void {
    this.goText.setVisible(false);
  }

  /** How far through the countdown we are, 0..1. */
  get progress(): number {
    return Math.min(1, this.elapsed / this.totalDuration);
  }

  private setLamps(...on: number[]): void {
    for (let i = 0; i < this.lamps.length; i++) {
      const lit = on.includes(i);
      const color = lit
        ? [0xff3b30, 0xffc107, 0x2fd45a][i]
        : 0x1c2029;
      this.lamps[i].setFillStyle(color, 1);
      if (lit) {
        this.lamps[i].setStrokeStyle(4, 0xffffff, 0.45);
      } else {
        this.lamps[i].setStrokeStyle(3, 0x3a4054);
      }
    }
  }

  /**
   * Take the light itself down.
   *
   * The housing and the lamps fade away once the light has turned green,
   * so that the circuit is clear to see. The "GO!" banner is left on
   * its own for a moment.
   */
  private hideHousing(): void {
    if (!this.housing.visible) {
      return;
    }
    this.housing.setVisible(false);
    for (const lamp of this.lamps) {
      lamp.setVisible(false);
    }
  }

  /** Move the light (used when the camera bounds change). */
  setPosition(x: number, y: number): void {
    this.container.setPosition(x, y);
  }

  destroy(): void {
    this.container.destroy();
  }
}
