/**
 * The "How to Play" screen.
 *
 * The control list follows the device the player is using: a keyboard
 * player sees the keys, a gamepad player sees the buttons, and a player
 * on a touch screen sees the on-screen controls.
 */

import Phaser from 'phaser';
import { PALETTE, UI } from '../config/theme';
import { createButton, createHeading, createLabel, createPanel } from '../../ui/Widgets';
import { ControlManager, type ControlStyle } from '../controllers/ControlManager';

interface ControlRow {
  keys: string[];
  action: string;
}

const KEYBOARD: ControlRow[] = [
  { keys: ['W', '/', 'UP'], action: 'Accelerate' },
  { keys: ['S', '/', 'DOWN'], action: 'Brake and reverse' },
  { keys: ['A', '/', 'LEFT'], action: 'Steer left' },
  { keys: ['D', '/', 'RIGHT'], action: 'Steer right' },
  { keys: ['SPACE'], action: 'Handbrake - drift through the corners' },
  { keys: ['R'], action: 'Reset your car' },
  { keys: ['ESC'], action: 'Pause the race' },
  { keys: ['F2'], action: 'Toggle the track debug view' },
];

const GAMEPAD: ControlRow[] = [
  { keys: ['LEFT STICK'], action: 'Steer' },
  { keys: ['RT'], action: 'Accelerate' },
  { keys: ['LT'], action: 'Brake and reverse' },
  { keys: ['A'], action: 'Handbrake - drift through the corners' },
  { keys: ['RB', '/', 'B'], action: 'Accelerate or brake, if there are no triggers' },
  { keys: ['START'], action: 'Pause the race' },
];

const TOUCH: ControlRow[] = [
  { keys: ['PAD'], action: 'Drag to steer' },
  { keys: ['GAS'], action: 'Accelerate' },
  { keys: ['BRAKE'], action: 'Brake and reverse' },
  { keys: ['DRIFT'], action: 'Handbrake - drift through the corners' },
];

const TIPS: string[] = [
  'Brake before a corner and hold the drift button to slide through it. A clean drift carries more speed than a clean grip.',
  'Grass and sand slow you down badly. The kerbs are faster than the grass but still slippery.',
  'Tyres and cones can be knocked out of the way. Blocking an opponent can cost them the race.',
  'The first car to cross the finish line wins. Every lap you must pass through the checkpoints in order, so cutting the course does not pay.',
];

export class HowToPlayScene extends Phaser.Scene {
  private controls!: ControlManager;
  private style: ControlStyle = 'keyboard';

  constructor() {
    super({ key: 'howto' });
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(PALETTE.ink);
    this.add.rectangle(0, 0, width, height, PALETTE.black, 1).setOrigin(0, 0);

    // The control manager notices a gamepad being plugged in while the
    // screen is open.
    this.controls = new ControlManager(this);
    this.style = this.controls.hasGamepad
      ? 'gamepad'
      : this.controls.touchAvailable
        ? 'touch'
        : 'keyboard';
    this.events.on('control-style', this.onStyle, this);

    createHeading(this, width / 2, 58, 'HOW TO PLAY', UI.fontL, '#f2c314');

    const panelWidth = Math.min(880, width - 60);
    const panelHeight = Math.min(520, height - 180);
    createPanel(this, width / 2, height / 2 + 10, panelWidth, panelHeight);

    const left = width / 2 - panelWidth / 2 + 56;
    const right = width / 2 + panelWidth / 2 - 56;
    let y = height / 2 + 10 - panelHeight / 2 + 36;

    const rows =
      this.style === 'gamepad' ? GAMEPAD : this.style === 'touch' ? TOUCH : KEYBOARD;
    const heading =
      this.style === 'gamepad'
        ? 'GAMEPAD CONTROLS'
        : this.style === 'touch'
          ? 'TOUCH CONTROLS'
          : 'KEYBOARD CONTROLS';

    createLabel(this, left, y, heading, UI.fontS, '#f2c314', [0, 0.5]);
    y += 26;

    for (const row of rows) {
      this.add
        .text(left, y, row.keys.join('  '), {
          fontFamily: '"Arial Black", Impact, system-ui, sans-serif',
          fontSize: `${UI.fontS}px`,
          color: '#f4f4f0',
        })
        .setOrigin(0, 0.5);
      this.add
        .text(right, y, row.action, {
          fontFamily: '"Segoe UI", Roboto, Arial, system-ui, sans-serif',
          fontSize: `${UI.fontS}px`,
          color: '#9aa1b2',
        })
        .setOrigin(1, 0.5);
      y += 28;
    }

    y += 18;
    createLabel(this, left, y, 'TIPS', UI.fontS, '#f2c314', [0, 0.5]);
    y += 26;
    for (const tip of TIPS) {
      const text = this.add
        .text(left, y, `- ${tip}`, {
          fontFamily: '"Segoe UI", Roboto, Arial, system-ui, sans-serif',
          fontSize: `${UI.fontXS}px`,
          color: '#c9cedd',
          wordWrap: { width: panelWidth - 100 },
        })
        .setOrigin(0, 0);
      y += text.height + 12;
    }

    createButton(this, {
      x: width / 2,
      y: height - 56,
      width: 220,
      height: 52,
      label: 'BACK',
      variant: 'primary',
      fontSize: UI.fontM,
      onClick: () => this.scene.start('menu'),
    });

    this.cameras.main.fadeIn(220, 8, 9, 13);
  }

  private readonly onStyle = (style: ControlStyle) => {
    if (style === this.style) return;
    this.style = style;
    // Rebuild the screen with the new control list.
    this.scene.restart();
  };

  shutdown(): void {
    this.controls?.destroy();
  }
}
