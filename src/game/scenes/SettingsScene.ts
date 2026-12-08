/**
 * The settings screen.
 *
 * Every change is applied immediately and stored locally.
 */

import Phaser from 'phaser';
import { PALETTE, UI } from '../config/theme';
import { createButton, createHeading, createLabel, createPanel } from '../../ui/Widgets';
import { store, updateSettings } from '../systems/Storage';
import { AudioSystem } from '../systems/AudioSystem';

type NumericSetting = 'masterVolume' | 'musicVolume' | 'sfxVolume' | 'cameraZoom';

export class SettingsScene extends Phaser.Scene {
  private from: 'menu' | 'pause' = 'menu';
  private rows: {
    label: string;
    get: () => string;
    left: () => void;
    right: () => void;
    toggle?: () => boolean;
  }[] = [];

  constructor() {
    super({ key: 'settings' });
  }

  init(data: { from?: 'menu' | 'pause' }): void {
    this.from = data?.from ?? 'menu';
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(PALETTE.ink);
    this.add
      .rectangle(0, 0, width, height, PALETTE.black, 1)
      .setOrigin(0, 0);

    createHeading(this, width / 2, 58, 'SETTINGS', UI.fontL, '#f2c314');

    const panelWidth = Math.min(660, width - 60);
    const panelHeight = Math.min(430, height - 190);
    createPanel(this, width / 2, height / 2 + 20, panelWidth, panelHeight);

    const { settings } = store();
    this.rows = [
      {
        label: 'MASTER VOLUME',
        get: () => `${Math.round(settings.masterVolume * 100)}%`,
        left: () => this.adjust('masterVolume', -0.1),
        right: () => this.adjust('masterVolume', 0.1),
      },
      {
        label: 'MUSIC VOLUME',
        get: () => `${Math.round(settings.musicVolume * 100)}%`,
        left: () => this.adjust('musicVolume', -0.1),
        right: () => this.adjust('musicVolume', 0.1),
      },
      {
        label: 'SOUND EFFECTS VOLUME',
        get: () => `${Math.round(settings.sfxVolume * 100)}%`,
        left: () => this.adjust('sfxVolume', -0.1),
        right: () => this.adjust('sfxVolume', 0.1),
      },
      {
        label: 'CAMERA ZOOM',
        get: () => `${Math.round(settings.cameraZoom * 100)}%`,
        left: () => this.adjust('cameraZoom', -0.1),
        right: () => this.adjust('cameraZoom', 0.1),
      },
      {
        label: 'SCREEN SHAKE',
        get: () => (settings.screenShake ? 'ON' : 'OFF'),
        left: () => this.toggle('screenShake'),
        right: () => this.toggle('screenShake'),
        toggle: () => settings.screenShake,
      },
      {
        label: 'GRAPHICS EFFECTS',
        get: () => (settings.graphicsEffects ? 'ON' : 'OFF'),
        left: () => this.toggle('graphicsEffects'),
        right: () => this.toggle('graphicsEffects'),
        toggle: () => settings.graphicsEffects,
      },
    ];

    const left = width / 2 - panelWidth / 2 + 50;
    const right = width / 2 + panelWidth / 2 - 50;
    const rowHeight = Math.min(48, (panelHeight - 60) / this.rows.length);
    let y = height / 2 + 20 - panelHeight / 2 + 34;

    for (const row of this.rows) {
      createLabel(this, left, y, row.label, UI.fontM, '#d6dbe8', [0, 0.5]);
      const value = createLabel(this, right - 90, y, row.get(), UI.fontM, '#f2c314', [0.5, 0.5]);
      const minus = this.add
        .circle(right - 34, y, 15, PALETTE.panel, 1)
        .setStrokeStyle(2, PALETTE.panelEdge)
        .setInteractive(new Phaser.Geom.Circle(0, 0, 16), Phaser.Geom.Circle.Contains);
      const plus = this.add
        .circle(right, y, 15, PALETTE.panel, 1)
        .setStrokeStyle(2, PALETTE.panelEdge)
        .setInteractive(new Phaser.Geom.Circle(0, 0, 16), Phaser.Geom.Circle.Contains);
      this.add.text(right - 34, y, '-', { fontFamily: 'Arial Black', fontSize: '20px', color: '#f4f4f0' }).setOrigin(0.5);
      this.add.text(right, y, '+', { fontFamily: 'Arial Black', fontSize: '20px', color: '#f4f4f0' }).setOrigin(0.5);

      minus.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        row.left();
        value.setText(row.get());
      });
      plus.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        row.right();
        value.setText(row.get());
      });
      y += rowHeight;
    }

    // Fullscreen is a separate action because it is not a value.
    createLabel(this, width / 2 - panelWidth / 2 + 50, y + 6, 'FULLSCREEN', UI.fontM, '#d6dbe8', [0, 0.5]);
    const fsButton = createButton(this, {
      x: width / 2 + panelWidth / 2 - 80,
      y: y + 6,
      width: 130,
      height: 40,
      label: 'TOGGLE',
      variant: 'secondary',
      fontSize: UI.fontS,
      onClick: () => {
        AudioSystem.get(this).play('menu-click');
        this.toggleFullscreen();
        fsButton.setData('label', 'TOGGLE');
      },
    });
    void fsButton;

    // The back button.
    createButton(this, {
      x: width / 2,
      y: height - 56,
      width: 220,
      height: 52,
      label: 'BACK',
      variant: 'primary',
      fontSize: UI.fontM,
      onClick: () => {
        AudioSystem.get(this).play('menu-click');
        this.goBack();
      },
    });

    this.cameras.main.fadeIn(220, 8, 9, 13);
  }

  private adjust(key: NumericSetting, delta: number): void {
    const { settings } = store();
    const current = settings[key];
    if (typeof current !== 'number') return;
    const min = key === 'cameraZoom' ? 0.12 : 0;
    const max = key === 'cameraZoom' ? 0.45 : 1;
    const next = Phaser.Math.Clamp(Number((current + delta).toFixed(2)), min, max);
    updateSettings({ [key]: next });
    AudioSystem.get(this).applyVolumes();
  }

  private toggle(key: 'screenShake' | 'graphicsEffects'): void {
    const { settings } = store();
    updateSettings({ [key]: !settings[key] });
  }

  private toggleFullscreen(): void {
    if (this.scale.isFullscreen) {
      this.scale.stopFullscreen();
    } else {
      this.scale.startFullscreen();
    }
  }

  private goBack(): void {
    if (this.from === 'pause') {
      this.scene.start('pause');
    } else {
      this.scene.start('menu');
    }
  }
}
