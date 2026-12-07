/**
 * The main menu.
 *
 * The background is one of the racetrack images, slowly panning across
 * it with a couple of toy cars driving past, so the menu feels like part
 * of the game rather than a separate screen.
 */

import Phaser from 'phaser';
import { PALETTE } from '../config/theme';
import { FONT, UI } from '../config/theme';
import { createButton, createLabel } from '../../ui/Widgets';
import { AudioSystem } from '../systems/AudioSystem';
import { ControlManager } from '../controllers/ControlManager';

const MENU_BACKGROUND = 'assets/tracks/track-02/background.webp';

/** The menu items, in order. */
const ITEMS = [
  { label: 'PLAY', action: 'play' },
  { label: 'SETTINGS', action: 'settings' },
  { label: 'HOW TO PLAY', action: 'howto' },
  { label: 'CREDITS', action: 'credits' },
] as const;

export class MainMenuScene extends Phaser.Scene {
  private cars: Phaser.GameObjects.Image[] = [];
  private controls!: ControlManager;

  constructor() {
    super({ key: 'menu' });
  }

  preload(): void {
    this.load.image('menu-bg', MENU_BACKGROUND);
    this.load.image('menu-car-red', 'assets/vehicles/car-red.webp');
    this.load.image('menu-car-blue', 'assets/vehicles/car-blue.webp');
    this.load.image('menu-car-green', 'assets/vehicles/car-green.webp');
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(PALETTE.ink);
    this.controls = new ControlManager(this);

    // --- background -----------------------------------------------------
    this.add
      .image(0, 0, 'menu-bg')
      .setOrigin(0, 0)
      .setDisplaySize(width, height)
      .setAlpha(0.85);
    // A dark wash keeps the menu readable over the busy artwork.
    this.add
      .rectangle(width / 2, height / 2, width, height, PALETTE.ink, 0.55)
      .setOrigin(0.5);

    // --- drifting cars ----------------------------------------------------
    this.spawnDriftingCars(width, height);

    // --- title -------------------------------------------------------------
    const titleY = height * 0.21;
    const title = this.add
      .text(width / 2, titleY, 'RACE OR DIE', {
        fontFamily: FONT,
        fontSize: `${Math.min(96, Math.round(width * 0.075))}px`,
        color: '#f2c314',
        align: 'center',
      })
      .setOrigin(0.5);
    title.setStroke('#101218', 8);
    title.setShadow(0, 8, '#000000', 16, false, true);

    this.add
      .text(
        width / 2,
        titleY + Math.min(64, width * 0.05),
        'RACE HARD. CRASH HARDER.',
        {
          fontFamily: FONT,
          fontSize: `${Math.min(24, Math.round(width * 0.019))}px`,
          color: '#f4f4f0',
          align: 'center',
        },
      )
      .setOrigin(0.5)
      .setAlpha(0.92);

    // --- menu items ---------------------------------------------------------
    const itemWidth = Math.min(340, width * 0.34);
    const itemHeight = 58;
    const gap = 16;
    const totalHeight = ITEMS.length * itemHeight + (ITEMS.length - 1) * gap;
    let y = height * 0.63 - totalHeight / 2 + itemHeight / 2;

    for (const item of ITEMS) {
      const button = createButton(this, {
        x: width / 2,
        y,
        width: itemWidth,
        height: itemHeight,
        label: item.label,
        variant: item.action === 'play' ? 'primary' : 'secondary',
        fontSize: UI.fontM,
        onClick: () => {
          AudioSystem.get(this).play('menu-click');
          this.handle(item.action);
        },
      });
      button.setAlpha(0);
      this.tweens.add({
        targets: button,
        alpha: 1,
        duration: 260,
        delay: 120 + ITEMS.indexOf(item) * 70,
      });
      y += itemHeight + gap;
    }

    // --- footer ---------------------------------------------------------------
    // The hints follow the device the player has available.
    const hints =
      this.controls.hasGamepad
        ? 'LEFT STICK steer   -   RT accelerate   -   LT brake   -   A drift'
        : this.controls.touchAvailable
          ? 'DRAG to steer   -   GAS and BRAKE buttons   -   TAP DRIFT'
          : 'W / S drive   -   A / D steer   -   SPACE drift   -   ESC pause';
    createLabel(this, width / 2, height - 28, hints, UI.fontXS, '#7d8496');

    this.cameras.main.fadeIn(280, 8, 9, 13);
  }

  private spawnDriftingCars(width: number, height: number): void {
    const textures = ['menu-car-red', 'menu-car-blue', 'menu-car-green'];
    for (let i = 0; i < 3; i++) {
      const car = this.add
        .image(-120, height * (0.3 + i * 0.22), textures[i])
        .setOrigin(0.5)
        .setScale(0.1)
        .setAlpha(0.9);
      this.cars.push(car);
      this.tweens.add({
        targets: car,
        x: width + 120,
        duration: 9000 + i * 2600,
        repeat: -1,
        delay: i * 3100,
        ease: 'Linear',
      });
    }
  }

  private handle(action: (typeof ITEMS)[number]['action']): void {
    switch (action) {
      case 'play':
        this.scene.start('setup');
        break;
      case 'settings':
        this.scene.start('settings', { from: 'menu' });
        break;
      case 'howto':
        this.scene.start('howto');
        break;
      case 'credits':
        this.scene.start('credits');
        break;
    }
  }
}
