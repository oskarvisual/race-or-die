/**
 * The pause menu.
 *
 * Runs on top of the paused race scene so the track stays visible
 * behind it.
 */

import Phaser from 'phaser';
import { PALETTE, UI } from '../config/theme';
import { createButton, createHeading, createLabel, createPanel } from '../../ui/Widgets';
import { AudioSystem } from '../systems/AudioSystem';
import { store } from '../systems/Storage';

export class PauseScene extends Phaser.Scene {
  constructor() {
    super({ key: 'pause' });
  }

  create(): void {
    const { width, height } = this.scale;
    const audio = AudioSystem.get(this);

    this.add
      .rectangle(width / 2, height / 2, width, height, PALETTE.ink, 0.78)
      .setOrigin(0.5);

    const panelWidth = Math.min(420, width - 60);
    createPanel(this, width / 2, height / 2, panelWidth, 420);

    createHeading(this, width / 2, height / 2 - 150, 'PAUSED', UI.fontL, '#f2c314');

    const items = [
      {
        label: 'RESUME RACE',
        action: () => {
          audio.play('menu-click');
          this.scene.resume('race');
          this.scene.stop();
        },
      },
      {
        label: 'RESTART RACE',
        action: () => {
          audio.play('menu-click');
          this.scene.stop('race');
          this.scene.start('race', this.raceData());
        },
      },
      {
        label: 'SETTINGS',
        action: () => {
          audio.play('menu-click');
          this.scene.stop('race');
          this.scene.start('settings', { from: 'pause' });
        },
      },
      {
        label: 'QUIT TO MAIN MENU',
        action: () => {
          audio.play('menu-click');
          this.scene.stop('race');
          this.scene.start('menu');
        },
      },
    ];

    const buttonWidth = Math.min(320, panelWidth - 60);
    const gap = 14;
    let y = height / 2 - 90;
    for (const item of items) {
      createButton(this, {
        x: width / 2,
        y,
        width: buttonWidth,
        height: 54,
        label: item.label,
        variant: item.label === 'RESUME RACE' ? 'primary' : 'secondary',
        fontSize: UI.fontM,
        onClick: item.action,
      });
      y += 54 + gap;
    }

    const { settings } = store();
    createLabel(
      this,
      width / 2,
      height / 2 + 170,
      `SOUND ${Math.round(settings.masterVolume * 100)}%   -   SHAKE ${settings.screenShake ? 'ON' : 'OFF'}`,
      UI.fontXS,
      '#7d8496',
    );
  }

  /** Rebuild the data the race scene needs to restart. */
  private raceData() {
    const setup = store().setup;
    return {
      mode: setup.mode,
      trackId: setup.trackId,
      laps: setup.laps,
      opponents: setup.opponents,
      color: setup.color,
    };
  }
}
