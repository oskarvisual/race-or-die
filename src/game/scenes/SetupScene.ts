/**
 * The race setup screen.
 *
 * The player picks a mode, a track, a car colour, a lap count and how
 * many opponents to race. The choice is remembered between visits.
 *
 * The layout is a two column design so that everything fits on a
 * 1280x720 canvas without overlapping: the mode and the track on the
 * left, the car and the counts on the right.
 */

import Phaser from 'phaser';
import type { GameModeId, VehicleColorId } from '../../types';
import { VEHICLE_COLORS } from '../../types';
import { MODES, DEFAULT_LAPS, LAP_OPTIONS, MAX_OPPONENTS } from '../config/gameplay';
import { FONT, PALETTE, UI } from '../config/theme';
import { createButton, createHeading, createLabel } from '../../ui/Widgets';
import { AudioSystem } from '../systems/AudioSystem';
import { store, updateSetup } from '../systems/Storage';

const TRACKS = [
  { id: 'track-01', name: 'Beginner Circuit', difficulty: 'Beginner' },
  { id: 'track-02', name: 'Circular Speedway', difficulty: 'Intermediate' },
  { id: 'track-03', name: 'Grand Circuit', difficulty: 'Advanced' },
];

/** The first rectangle in a container, whatever order it was added in. */
function firstRectangle(container: Phaser.GameObjects.Container): Phaser.GameObjects.Rectangle {
  const found = container.list.find(
    (child): child is Phaser.GameObjects.Rectangle =>
      child instanceof Phaser.GameObjects.Rectangle,
  );
  if (!found) {
    throw new Error('the container has no rectangle in it');
  }
  return found;
}

/** The last rectangle in a container. */
function lastRectangle(container: Phaser.GameObjects.Container): Phaser.GameObjects.Rectangle {
  const rectangles = container.list.filter(
    (child): child is Phaser.GameObjects.Rectangle =>
      child instanceof Phaser.GameObjects.Rectangle,
  );
  if (rectangles.length === 0) {
    throw new Error('the container has no rectangle in it');
  }
  return rectangles[rectangles.length - 1];
}

export class SetupScene extends Phaser.Scene {
  private mode: GameModeId = 'classic';
  private trackId = 'track-01';
  private laps = DEFAULT_LAPS;
  private opponents = 3;
  private color: VehicleColorId = 'red';

  private modeButtons = {} as Record<GameModeId, Phaser.GameObjects.Container>;
  private trackCards = {} as Record<string, Phaser.GameObjects.Container>;
  private colorSwatches = {} as Record<VehicleColorId, Phaser.GameObjects.Container>;
  private lapButtons: Phaser.GameObjects.Container[] = [];
  private opponentButtons: Phaser.GameObjects.Container[] = [];

  private modeDescription!: Phaser.GameObjects.Text;
  private lapsRow!: Phaser.GameObjects.Container;

  constructor() {
    super({ key: 'setup' });
  }

  preload(): void {
    for (const t of TRACKS) {
      this.load.image(`thumb-${t.id}`, `assets/tracks/${t.id}/thumbnail.png`);
    }
    for (const c of VEHICLE_COLORS) {
      this.load.image(`car-${c}`, `assets/vehicles/car-${c}.webp`);
      this.load.image(`shadow-${c}`, `assets/vehicles/shadow-${c}.webp`);
    }
  }

  create(): void {
    // The scene is reused, so the button lists have to be cleared or
    // they would keep the containers of the previous visit, which no
    // longer exist.
    this.lapButtons = [];
    this.opponentButtons = [];
    this.modeButtons = {} as Record<GameModeId, Phaser.GameObjects.Container>;
    this.trackCards = {} as Record<string, Phaser.GameObjects.Container>;
    this.colorSwatches = {} as Record<VehicleColorId, Phaser.GameObjects.Container>;

    const saved = store().setup;
    this.mode = saved.mode;
    this.trackId = saved.trackId;
    this.laps = saved.laps;
    this.opponents = saved.opponents;
    this.color = saved.color;

    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(PALETTE.ink);
    this.add.rectangle(0, 0, width, height, PALETTE.black, 1).setOrigin(0, 0);

    createHeading(this, width / 2, 40, 'RACE SETUP', UI.fontL, '#f2c314');
    this.add
      .rectangle(width / 2, 66, width, 4, PALETTE.yellow, 1)
      .setOrigin(0.5);

    const colWidth = Math.min(560, (width - 120) / 2);
    const leftX = width / 2 - colWidth - 20;
    const rightX = width / 2 + 20;

    const blockTop = Math.max(96, Math.round(height * 0.19));
    let leftY = blockTop;
    let rightY = blockTop;
    void rightY;

    // ---- game mode (left column) ---------------------------------------
    leftY = this.buildModeSection(leftX, colWidth, leftY);
    // ---- track (left column) --------------------------------------------
    leftY = this.buildTrackSection(leftX, colWidth, leftY);
    // ---- car (right column) ----------------------------------------------
    rightY = this.buildCarSection(rightX, colWidth, rightY);
    // ---- counts (right column) --------------------------------------------
    rightY = this.buildCountSection(rightX, colWidth, rightY);

    // ---- buttons ----------------------------------------------------------
    const buttonY = height - 48;
    createButton(this, {
      x: width / 2 - 110,
      y: buttonY,
      width: 220,
      height: 54,
      label: 'START RACE',
      variant: 'primary',
      fontSize: UI.fontL,
      onClick: () => this.startRace(),
    });
    createButton(this, {
      x: width / 2 + 110,
      y: buttonY,
      width: 200,
      height: 54,
      label: 'BACK',
      variant: 'secondary',
      fontSize: UI.fontM,
      onClick: () => this.scene.start('menu'),
    });

    this.cameras.main.fadeIn(240, 8, 9, 13);
    this.refresh();
  }

  // -----------------------------------------------------------------------
  // Sections
  // -----------------------------------------------------------------------
  private buildModeSection(x: number, width: number, y: number): number {
    createLabel(this, x, y, 'GAME MODE', UI.fontS, '#f2c314', [0, 0.5]);
    y += 22;

    const modes = Object.values(MODES);
    const cardWidth = (width - 16) / modes.length;
    modes.forEach((mode, i) => {
      const cx = x + cardWidth / 2 + i * cardWidth;
      const container = this.add.container(cx, y);
      const bg = this.add
        .rectangle(0, 0, cardWidth - 12, 60, PALETTE.panel, 0.95)
        .setOrigin(0.5)
        .setStrokeStyle(3, PALETTE.panelEdge);
      const label = this.add
        .text(0, -6, mode.name.toUpperCase(), {
          fontFamily: FONT,
          fontSize: `${UI.fontS}px`,
          color: '#f4f4f0',
          align: 'center',
          wordWrap: { width: cardWidth - 24 },
        })
        .setOrigin(0.5);
      const hint = this.add
        .text(0, 20, mode.usesLaps ? 'RACE FOR LAPS' : 'NO LAPS', {
          fontFamily: FONT,
          fontSize: `${UI.fontXS}px`,
          color: '#8d93a4',
          align: 'center',
        })
        .setOrigin(0.5);
      container.add([bg, label, hint]);
      container.setSize(cardWidth - 12, 60);
      container.setInteractive(
        new Phaser.Geom.Rectangle(-(cardWidth - 12) / 2, -30, cardWidth - 12, 60),
        Phaser.Geom.Rectangle.Contains,
      );
      container.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        this.mode = mode.id;
        this.refresh();
      });
      this.modeButtons[mode.id] = container;
    });

    y += 38;
    this.modeDescription = this.add
      .text(x, y, '', {
        fontFamily: FONT,
        fontSize: `${UI.fontXS}px`,
        color: '#9aa1b2',
        align: 'left',
        wordWrap: { width },
      })
      .setOrigin(0, 0);
    y += 40;
    return y;
  }

  private buildTrackSection(x: number, width: number, y: number): number {
    createLabel(this, x, y, 'SELECT TRACK', UI.fontS, '#f2c314', [0, 0.5]);
    y += 20;

    const cardWidth = (width - 24) / 3;
    TRACKS.forEach((track, i) => {
      const cx = x + cardWidth / 2 + i * cardWidth;
      const container = this.add.container(cx, y);
      const cardH = 132;
      const bg = this.add
        .rectangle(0, 0, cardWidth - 12, cardH, PALETTE.panel, 0.95)
        .setOrigin(0.5)
        .setStrokeStyle(3, PALETTE.panelEdge);
      const thumb = this.add
        .image(0, -24, `thumb-${track.id}`)
        .setDisplaySize(cardWidth - 32, 80);
      const name = this.add
        .text(0, 30, track.name.toUpperCase(), {
          fontFamily: FONT,
          fontSize: `${UI.fontXS}px`,
          color: '#f4f4f0',
          align: 'center',
          wordWrap: { width: cardWidth - 22 },
        })
        .setOrigin(0.5);
      const diff = this.add
        .text(0, 50, track.difficulty.toUpperCase(), {
          fontFamily: FONT,
          fontSize: `${UI.fontXS}px`,
          color: '#9aa1b2',
          align: 'center',
        })
        .setOrigin(0.5);
      container.add([bg, thumb, name, diff]);
      container.setSize(cardWidth - 12, cardH);
      container.setInteractive(
        new Phaser.Geom.Rectangle(-(cardWidth - 12) / 2, -cardH / 2, cardWidth - 12, cardH),
        Phaser.Geom.Rectangle.Contains,
      );
      container.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        this.trackId = track.id;
        this.refresh();
      });
      this.trackCards[track.id] = container;
    });

    return y + 84;
  }

  private buildCarSection(x: number, width: number, y: number): number {
    const swatchSize = 56;
    const gap = 7;
    const count = VEHICLE_COLORS.length;
    const total = count * swatchSize + (count - 1) * gap;
    // The swatches fill the space to the right of the label.
    const labelWidth = Math.min(170, width * 0.3);
    const startX = x + labelWidth + (width - labelWidth - total) / 2 + swatchSize / 2;

    // The label sits to the left of the swatches, like the other rows.
    createLabel(this, x, y, 'SELECT CAR', UI.fontS, '#f2c314', [0, 0.5]);

    VEHICLE_COLORS.forEach((color, i) => {
      const cx = startX + i * (swatchSize + gap);
      const container = this.add.container(cx, y);
      const shadow = this.add
        .image(2, 4, `shadow-${color}`)
        .setDisplaySize(swatchSize * 0.9, swatchSize * 0.9)
        .setAlpha(0.65);
      const car = this.add
        .image(0, 0, `car-${color}`)
        .setDisplaySize(swatchSize * 0.9, swatchSize * 0.9);
      const ring = this.add
        .rectangle(0, 0, swatchSize, swatchSize, 0x000000, 0)
        .setOrigin(0.5)
        .setStrokeStyle(4, 0xffffff, 0);
      container.add([shadow, car, ring]);
      container.setSize(swatchSize, swatchSize);
      container.setInteractive(
        new Phaser.Geom.Rectangle(-swatchSize / 2, -swatchSize / 2, swatchSize, swatchSize),
        Phaser.Geom.Rectangle.Contains,
      );
      container.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        this.color = color;
        this.refresh();
      });
      this.colorSwatches[color] = container;
    });

    return y + 48;
  }

  private buildCountSection(x: number, width: number, y: number): number {
    // ---- laps -----------------------------------------------------------
    createLabel(this, x, y, 'LAPS', UI.fontS, '#f2c314', [0, 0.5]);
    const btnW = 46;
    const btnH = 40;
    const gap = 8;
    const total = LAP_OPTIONS.length * (btnW + gap) - gap;
    const startX = x + width - total + btnW / 2;

    const lapsRow = this.add.container(0, 0);
    this.lapsRow = lapsRow;
    LAP_OPTIONS.forEach((laps, i) => {
      const cx = startX + i * (btnW + gap);
      const container = this.add.container(cx, y + 16);
      const bg = this.add
        .rectangle(0, 0, btnW, btnH, PALETTE.panel, 0.95)
        .setOrigin(0.5)
        .setStrokeStyle(3, PALETTE.panelEdge);
      const label = this.add
        .text(0, 0, String(laps), {
          fontFamily: FONT,
          fontSize: `${UI.fontM}px`,
          color: '#f4f4f0',
          align: 'center',
        })
        .setOrigin(0.5);
      container.add([bg, label]);
      container.setSize(btnW, btnH);
      container.setInteractive(
        new Phaser.Geom.Rectangle(-btnW / 2, -btnH / 2, btnW, btnH),
        Phaser.Geom.Rectangle.Contains,
      );
      container.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        this.laps = laps;
        this.refresh();
      });
      this.lapButtons.push(container);
      lapsRow.add(container);
    });
    y += 52;

    // ---- opponents -------------------------------------------------------
    createLabel(this, x, y, 'OPPONENTS', UI.fontS, '#f2c314', [0, 0.5]);
    const oBtnW = 40;
    const oBtnH = 40;
    const oTotal = (MAX_OPPONENTS + 1) * (oBtnW + gap) - gap;
    const oStartX = x + width - oTotal + oBtnW / 2;

    for (let i = 0; i <= MAX_OPPONENTS; i++) {
      const cx = oStartX + i * (oBtnW + gap);
      const container = this.add.container(cx, y + 16);
      const bg = this.add
        .rectangle(0, 0, oBtnW, oBtnH, PALETTE.panel, 0.95)
        .setOrigin(0.5)
        .setStrokeStyle(3, PALETTE.panelEdge);
      const label = this.add
        .text(0, 0, String(i), {
          fontFamily: FONT,
          fontSize: `${UI.fontM}px`,
          color: '#f4f4f0',
          align: 'center',
        })
        .setOrigin(0.5);
      container.add([bg, label]);
      container.setSize(oBtnW, oBtnH);
      container.setInteractive(
        new Phaser.Geom.Rectangle(-oBtnW / 2, -oBtnH / 2, oBtnW, oBtnH),
        Phaser.Geom.Rectangle.Contains,
      );
      container.on('pointerup', () => {
        AudioSystem.get(this).play('menu-click');
        this.opponents = i;
        this.refresh();
      });
      this.opponentButtons.push(container);
    }
    y += 48;

    // A hint that explains the mode.
    this.add
      .text(
        x,
        y,
        'All cars have identical performance. The colour is yours alone.',
        {
          fontFamily: FONT,
          fontSize: `${UI.fontXS}px`,
          color: '#6d7384',
          align: 'left',
        },
      )
      .setOrigin(0, 0);

    return y + 30;
  }

  // -----------------------------------------------------------------------
  // Refresh
  // -----------------------------------------------------------------------
  private refresh(): void {
    // Modes.
    for (const [id, container] of Object.entries(this.modeButtons)) {
      const bg = firstRectangle(container);
      const active = id === this.mode;
      bg.setStrokeStyle(3, active ? PALETTE.yellow : PALETTE.panelEdge);
      bg.setFillStyle(active ? 0x2a2718 : PALETTE.panel, 0.96);
    }
    this.modeDescription.setText(MODES[this.mode].description);

    // Tracks.
    for (const [id, container] of Object.entries(this.trackCards)) {
      const bg = firstRectangle(container);
      const active = id === this.trackId;
      bg.setStrokeStyle(3, active ? PALETTE.yellow : PALETTE.panelEdge);
    }

    // Cars.
    for (const [id, container] of Object.entries(this.colorSwatches)) {
      const ring = lastRectangle(container);
      ring.setStrokeStyle(
        4,
        id === this.color ? PALETTE.yellow : 0xffffff,
        id === this.color ? 1 : 0,
      );
    }

    // Laps - disabled when the mode does not use laps.
    const usesLaps = MODES[this.mode].usesLaps;
    this.lapsRow.setAlpha(usesLaps ? 1 : 0.32);
    this.lapButtons.forEach((container, i) => {
      const bg = firstRectangle(container);
      const active = LAP_OPTIONS[i] === this.laps;
      bg.setStrokeStyle(3, active ? PALETTE.yellow : PALETTE.panelEdge);
      bg.setFillStyle(active ? 0x2a2718 : PALETTE.panel, 0.96);
    });

    // Opponents.
    this.opponentButtons.forEach((container, i) => {
      const bg = firstRectangle(container);
      const active = i === this.opponents;
      bg.setStrokeStyle(3, active ? PALETTE.yellow : PALETTE.panelEdge);
      bg.setFillStyle(active ? 0x2a2718 : PALETTE.panel, 0.96);
    });

    // Remember the choice.
    updateSetup({
      mode: this.mode,
      trackId: this.trackId,
      laps: this.laps,
      opponents: this.opponents,
      color: this.color,
    });
  }

  private startRace(): void {
    AudioSystem.get(this).play('start');
    updateSetup({
      mode: this.mode,
      trackId: this.trackId,
      laps: this.laps,
      opponents: this.opponents,
      color: this.color,
    });
    this.scene.start('race', {
      mode: this.mode,
      trackId: this.trackId,
      laps: this.laps,
      opponents: this.opponents,
      color: this.color,
    });
  }
}
