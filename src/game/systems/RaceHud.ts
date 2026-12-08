/**
 * The racing HUD.
 *
 * The HUD is drawn on the camera's UI layer so it never moves with the
 * track. It follows the Mario Kart model of readability: the position
 * is the biggest thing on screen, the lap counter sits opposite it, the
 * minimap lives in the bottom left and the speedometer in the bottom
 * right.
 */

import Phaser from 'phaser';
import type { VehicleState } from '../../types';
import { VEHICLE_COLOR_HEX } from '../../types';
import { FONT, FONT_TEXT, PALETTE, UI } from '../config/theme';
import { ordinal } from '../modes/raceRules';

export interface HudModel {
  /** The player's vehicle state. */
  player: VehicleState;
  /** All vehicles in the race, for the minimap. */
  vehicles: VehicleState[];
  /** The player's current position, 1-based. */
  position: number;
  /** Total number of racers. */
  totalRacers: number;
  /** Current lap, 1-based. */
  lap: number;
  /** Total laps, or 0 when the mode does not use laps. */
  totalLaps: number;
  /** Race time in seconds. */
  raceTime: number;
  /** Best lap time in seconds. */
  bestLap: number;
  /** Previous lap time in seconds. */
  lastLap: number;
  /** Player speed in km/h (display units). */
  speed: number;
  /** True when the player is travelling the wrong way. */
  wrongWay: boolean;
  /** The minimap geometry. */
  minimap: MinimapGeometry;
  /** Optional marker on the minimap, e.g. the tow truck. */
  minimapMarker: { x: number; y: number; color: number } | null;
  /** Which control scheme the player is using, for the on-screen hints. */
  controlStyle: 'keyboard' | 'gamepad' | 'touch';
}

export interface MinimapGeometry {
  /** World-space bounds of the map. */
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  /** The centre line of the track, in world space. */
  line: Array<{ x: number; y: number }>;
  /** Position of the start/finish line, in world space. */
  startX: number;
  startY: number;
}

/** The size of the minimap in screen pixels. */
const MINIMAP_SIZE = 190;

/**
 * Pin a game object to the screen.
 *
 * The scroll factor of a container only applies to the container itself
 * and not to the objects inside it, so the parts of the HUD have to be
 * pinned one by one.
 */
function pinToScreen(object: Phaser.GameObjects.GameObject): void {
  if (object instanceof Phaser.GameObjects.Shape) {
    object.setScrollFactor(0);
  } else if (object instanceof Phaser.GameObjects.Text) {
    object.setScrollFactor(0);
  } else if (object instanceof Phaser.GameObjects.Graphics) {
    object.setScrollFactor(0);
  } else if (object instanceof Phaser.GameObjects.Container) {
    object.setScrollFactor(0);
  }
}

/**
 * The control hints shown at the bottom of the screen.
 *
 * They follow the device the player is actually using, so a player with
 * a gamepad connected is never told to press a key.
 */
const CONTROL_HINTS: Record<'keyboard' | 'gamepad' | 'touch', string> = {
  keyboard: 'W / S DRIVE    -    A / D STEER    -    SPACE DRIFT    -    R RESET    -    ESC PAUSE',
  gamepad:
    'LEFT STICK STEER    -    RT ACCELERATE    -    LT BRAKE    -    A DRIFT    -    START PAUSE',
  touch: 'DRAG TO STEER    -    HOLD GAS OR BRAKE    -    TAP DRIFT',
};

export class RaceHud {
  /** The scene's scale manager, used for the responsive layout. */
  private get scale(): Phaser.Scale.ScaleManager {
    return this.scene.scale;
  }

  private positionText!: Phaser.GameObjects.Text;
  private positionSub!: Phaser.GameObjects.Text;
  private lapText!: Phaser.GameObjects.Text;
  private lapSub!: Phaser.GameObjects.Text;
  private timerText!: Phaser.GameObjects.Text;
  private bestLapText!: Phaser.GameObjects.Text;
  private speedText!: Phaser.GameObjects.Text;
  private speedUnit!: Phaser.GameObjects.Text;
  private speedArc!: Phaser.GameObjects.Graphics;
  private minimap!: Phaser.GameObjects.Graphics;
  private minimapFrame!: Phaser.GameObjects.Rectangle;
  private minimapLabel!: Phaser.GameObjects.Text;
  private wrongWay!: Phaser.GameObjects.Text;
  private notification!: Phaser.GameObjects.Text;
  private notificationTimer = 0;
  private pauseButton!: Phaser.GameObjects.Container;
  private modeLabel!: Phaser.GameObjects.Text;
  private controlHint!: Phaser.GameObjects.Text;
  private controlHintPanel!: Phaser.GameObjects.Rectangle;
  private countdownLabel!: Phaser.GameObjects.Text;
  private countdownValue!: Phaser.GameObjects.Text;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly onPause: () => void,
    /** The camera the HUD is drawn on. */
    private readonly camera?: Phaser.Cameras.Scene2D.Camera,
  ) {
    this.build();
  }

  private build(): void {
    const { width, height } = this.scale;
    // The HUD is on the camera's UI layer so it stays fixed to the
    // screen while the track scrolls underneath it.
    const ui = this.scene.add.container(0, 0).setDepth(1000).setScrollFactor(0);

    // ---- position, top left -------------------------------------------
    // The panels are kept small and pushed into the corners, so that
    // they never cover the road the player is looking at.
    const posX = 96;
    const posY = 74;
    const posPanel = this.scene.add
      .rectangle(18, 16, 196, 126, PALETTE.ink, 0.9)
      .setOrigin(0, 0)
      .setStrokeStyle(3, PALETTE.panelEdge, 0.95);
    ui.add(posPanel);

    this.positionText = this.scene.add
      .text(posX, posY - 4, '1st', {
        fontFamily: FONT,
        fontSize: `${UI.fontXL * 1.5}px`,
        color: '#f2c314',
        stroke: '#101218',
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    ui.add(this.positionText);

    this.positionSub = this.scene.add
      .text(posX, posY + 42, '/ 8', {
        fontFamily: FONT,
        fontSize: `${UI.fontS * 1.2}px`,
        color: '#f4f4f0',
      })
      .setOrigin(0.5);
    ui.add(this.positionSub);

    // ---- lap counter, top right -----------------------------------------
    const lapX = width - 118;
    const lapPanel = this.scene.add
      .rectangle(width - 8, 16, 214, 126, PALETTE.ink, 0.9)
      .setOrigin(1, 0)
      .setStrokeStyle(3, PALETTE.panelEdge, 0.95);
    ui.add(lapPanel);

    this.lapText = this.scene.add
      .text(lapX, posY - 6, 'LAP 1/3', {
        fontFamily: FONT,
        fontSize: `${UI.fontL * 1.5}px`,
        color: '#f4f4f0',
        stroke: '#101218',
        strokeThickness: 5,
      })
      .setOrigin(0.5);
    ui.add(this.lapText);

    this.lapSub = this.scene.add
      .text(lapX, posY + 42, '2 LAPS LEFT', {
        fontFamily: FONT,
        fontSize: `${UI.fontS * 1.05}px`,
        color: '#9aa1b2',
      })
      .setOrigin(0.5);
    ui.add(this.lapSub);

    // ---- timers, bottom right, above the speedometer ------------------------
    // The timers sit in the bottom right corner, stacked over the
    // speedometer, so that each piece of the HUD has a corner of its
    // own and the top of the screen is left clear.
    const timerPanel = this.scene.add
      .rectangle(width - 8, height - 236, 196, 70, PALETTE.ink, 0.9)
      .setOrigin(1, 0)
      .setStrokeStyle(3, PALETTE.panelEdge, 0.95);
    this.timerText = this.scene.add
      .text(width - 20, height - 212, 'TIME 0:00.000', {
        fontFamily: FONT,
        fontSize: `${UI.fontXS * 1.15}px`,
        color: '#c9cedd',
      })
      .setOrigin(1, 0);
    this.bestLapText = this.scene.add
      .text(width - 20, height - 188, 'BEST --:--.---', {
        fontFamily: FONT,
        fontSize: `${UI.fontXS * 1.15}px`,
        color: '#9aa1b2',
      })
      .setOrigin(1, 0);
    ui.add(timerPanel);
    ui.add(this.timerText);
    ui.add(this.bestLapText);

    // ---- minimap, bottom left ---------------------------------------------
    const mapSize = MINIMAP_SIZE;
    const mapX = 18 + mapSize / 2;
    const mapY = height - 18 - mapSize / 2;
    this.minimapFrame = this.scene.add
      .rectangle(mapX, mapY, mapSize + 12, mapSize + 12, PALETTE.ink, 0.9)
      .setOrigin(0.5)
      .setStrokeStyle(3, PALETTE.panelEdge, 0.9);
    ui.add(this.minimapFrame);

    this.minimap = this.scene.add.graphics().setDepth(1001).setScrollFactor(0);
    ui.add(this.minimap);

    this.minimapLabel = this.scene.add
      .text(mapX, mapY - mapSize / 2 - 14, 'MAP', {
        fontFamily: FONT,
        fontSize: `${UI.fontXS * 1.1}px`,
        color: '#9aa1b2',
      })
      .setOrigin(0.5);
    ui.add(this.minimapLabel);

    // ---- speedometer, bottom right -----------------------------------------
    const spX = width - 86;
    const spY = height - 90;
    const speedPanel = this.scene.add
      .circle(spX, spY, 82, PALETTE.ink, 0.88)
      .setStrokeStyle(3, PALETTE.panelEdge, 0.9);
    ui.add(speedPanel);
    this.speedArc = this.scene.add.graphics().setDepth(1001).setScrollFactor(0);
    ui.add(this.speedArc);

    this.speedText = this.scene.add
      .text(spX, spY - 4, '0', {
        fontFamily: FONT,
        fontSize: `${UI.fontXL * 1.2}px`,
        color: '#f4f4f0',
        stroke: '#101218',
        strokeThickness: 6,
      })
      .setOrigin(0.5);
    ui.add(this.speedText);

    this.speedUnit = this.scene.add
      .text(spX, spY + 34, 'KM/H', {
        fontFamily: FONT,
        fontSize: `${UI.fontXS * 1.1}px`,
        color: '#9aa1b2',
      })
      .setOrigin(0.5);
    ui.add(this.speedUnit);

    // ---- wrong way warning ----------------------------------------------------
    // The warnings live in a corner rather than across the middle of the
    // screen, so that they never hide the road ahead.
    this.wrongWay = this.scene.add
      .text(30, height - 300, 'WRONG WAY!', {
        fontFamily: FONT,
        fontSize: `${UI.fontL * 1.3}px`,
        color: '#e23b3b',
        stroke: '#101218',
        strokeThickness: 6,
      })
      .setOrigin(0, 0.5)
      .setVisible(false);
    ui.add(this.wrongWay);

    // ---- notification banner ----------------------------------------------------
    this.notification = this.scene.add
      .text(width - 30, height - 300, '', {
        fontFamily: FONT,
        fontSize: `${UI.fontL * 1.3}px`,
        color: '#f2c314',
        stroke: '#101218',
        strokeThickness: 7,
        align: 'right',
      })
      .setOrigin(1, 0.5)
      .setVisible(false);
    ui.add(this.notification);

    // ---- mode specific labels ---------------------------------------------------
    this.modeLabel = this.scene.add
      .text(30, 200, '', {
        fontFamily: FONT,
        fontSize: `${UI.fontL * 1.25}px`,
        color: '#f2c314',
        stroke: '#101218',
        strokeThickness: 6,
        align: 'left',
      })
      .setOrigin(0, 0)
      .setVisible(false);
    ui.add(this.modeLabel);

    this.countdownLabel = this.scene.add
      .text(30, 262, '', {
        fontFamily: FONT,
        fontSize: `${UI.fontM}px`,
        color: '#f4f4f0',
        stroke: '#101218',
        strokeThickness: 4,
        align: 'left',
      })
      .setOrigin(0, 0)
      .setVisible(false);
    ui.add(this.countdownLabel);

    this.countdownValue = this.scene.add
      .text(30, 300, '', {
        fontFamily: FONT,
        fontSize: '72px',
        color: '#e23b3b',
        stroke: '#101218',
        strokeThickness: 6,
      })
      .setOrigin(0, 0)
      .setVisible(false);
    ui.add(this.countdownValue);

    // ---- control hints ----------------------------------------------------------
    // The hints follow the device the player is using, so a player with a
    // gamepad is never told to press the space bar. They sit in a thin
    // strip along the top, between the two corner panels, so that the
    // road is never covered.
    this.controlHintPanel = this.scene.add
      .rectangle(width / 2, 26, 620, 32, PALETTE.ink, 0.85)
      .setOrigin(0.5);
    ui.add(this.controlHintPanel);
    this.controlHint = this.scene.add
      .text(width / 2, 26, '', {
        fontFamily: FONT,
        fontSize: `${UI.fontXS * 1.2}px`,
        color: '#8d93a4',
        align: 'center',
      })
      .setOrigin(0.5);
    ui.add(this.controlHint);

    // ---- pause button ----------------------------------------------------------
    // The button sits just under the lap counter, so it does not cover
    // the panel or the road.
    this.pauseButton = this.scene.add.container(width - 44, 200);
    const pauseBg = this.scene.add
      .circle(0, 0, 20, PALETTE.ink, 0.85)
      .setStrokeStyle(3, PALETTE.panelEdge);
    const bar1 = this.scene.add.rectangle(-5, 0, 5, 16, PALETTE.white);
    const bar2 = this.scene.add.rectangle(5, 0, 5, 16, PALETTE.white);
    this.pauseButton.add([pauseBg, bar1, bar2]);
    for (const child of this.pauseButton.list) {
      pinToScreen(child);
    }
    this.pauseButton.setSize(44, 44);
    this.pauseButton.setInteractive(
      new Phaser.Geom.Circle(0, 0, 22),
      Phaser.Geom.Circle.Contains,
    );
    this.pauseButton.on('pointerup', () => this.onPause());
    ui.add(this.pauseButton);

    // Every part of the HUD has to be pinned to the screen. The scroll
    // factor of a container only applies to the container itself, so
    // each child is pinned as well - otherwise the panels would scroll
    // away with the track.
    for (const child of ui.list) {
      pinToScreen(child);
    }

    // The HUD is drawn on its own camera, so that it is square to the
    // screen and is not scaled by the zoom of the main camera. The main
    // camera is told to leave the HUD alone, and the HUD's camera is
    // told to leave everything else alone.
    if (this.camera) {
      const main = this.scene.cameras.main;
      // The main camera leaves the whole HUD tree alone.
      main.ignore(ui);
      for (const child of ui.list) {
        main.ignore(child);
        if (child instanceof Phaser.GameObjects.Container) {
          for (const grandchild of child.list) {
            main.ignore(grandchild);
          }
        }
      }
      // The HUD's camera leaves everything else alone.
      this.camera.ignore(this.scene.children.list.filter((o) => o !== ui));
      this.camera.setScroll(0, 0);
      this.camera.setZoom(1);
    }

    this.ui = ui;
  }

  private ui!: Phaser.GameObjects.Container;

  /** Show a temporary banner in the middle of the screen. */
  showNotification(text: string, duration = 2000, color = '#f2c314'): void {
    this.notification.setText(text);
    this.notification.setColor(color);
    this.notification.setVisible(true);
    this.notification.setScale(1.3);
    this.scene.tweens.add({
      targets: this.notification,
      scale: 1,
      duration: 220,
      ease: 'Back.easeOut',
    });
    this.notificationTimer = duration / 1000;
  }

  /** Update the HUD. */
  update(model: HudModel, dt: number, modeHud: {
    headline?: string;
    countdown?: number;
    countdownLabel?: string;
    remaining?: number;
  } = {}): void {
    // Position.
    this.positionText.setText(ordinal(model.position));
    this.positionSub.setText(`/ ${model.totalRacers} RACERS`);

    // Laps.
    if (model.totalLaps > 0) {
      this.lapText.setText(`LAP ${Math.min(model.lap, model.totalLaps)}/${model.totalLaps}`);
      const left = Math.max(0, model.totalLaps - model.lap);
      this.lapSub.setText(
        left === 0 ? 'FINAL LAP' : `${left} LAP${left === 1 ? '' : 'S'} LEFT`,
      );
      this.lapSub.setColor(left === 0 ? '#e23b3b' : '#9aa1b2');
    } else {
      this.lapText.setText('—');
      this.lapSub.setText('');
    }

    // Timers.
    this.timerText.setText(`TIME ${formatTime(model.raceTime)}`);
    this.bestLapText.setText(
      model.bestLap > 0 ? `BEST ${formatTime(model.bestLap)}` : 'BEST --:--.---',
    );

    // Speed.
    this.speedText.setText(String(Math.round(Math.abs(model.speed))));
    this.drawSpeedo(model.speed);

    // Wrong way.
    this.wrongWay.setVisible(model.wrongWay);
    if (model.wrongWay) {
      this.wrongWay.setAlpha(0.55 + 0.45 * Math.sin(this.scene.time.now / 90));
    }

    // Mode specific.
    if (modeHud.headline) {
      this.modeLabel.setText(modeHud.headline);
      this.modeLabel.setVisible(true);
    } else {
      this.modeLabel.setVisible(false);
    }
    if (modeHud.countdown !== undefined && modeHud.countdown > 0) {
      this.countdownLabel.setText(
        modeHud.countdownLabel ? modeHud.countdownLabel.toUpperCase() : '',
      );
      this.countdownLabel.setVisible(true);
      this.countdownValue.setText(String(Math.ceil(modeHud.countdown)));
      this.countdownValue.setVisible(true);
      this.countdownValue.setScale(1 + 0.08 * Math.sin(this.scene.time.now / 110));
    } else {
      this.countdownLabel.setVisible(false);
      this.countdownValue.setVisible(false);
    }

    // The control hints.
    this.controlHint.setText(CONTROL_HINTS[model.controlStyle]);

    // Notification timer.
    if (this.notificationTimer > 0) {
      this.notificationTimer -= dt;
      if (this.notificationTimer <= 0) {
        this.notification.setVisible(false);
      }
    }

    this.drawMinimap(model);
  }

  private drawSpeedo(speed: number): void {
    const g = this.speedArc;
    g.clear();
    const { width, height } = this.scale;
    const cx = width - 96;
    const cy = height - 92;
    const radius = 84;
    const start = Math.PI * 0.78;
    const end = Math.PI * 2.22;
    // The track of the dial.
    g.lineStyle(7, PALETTE.ink, 0.75);
    g.beginPath();
    g.arc(cx, cy, radius, start, end, false);
    g.strokePath();
    // The filled part.
    const t = Math.max(0, Math.min(1, Math.abs(speed) / 320));
    g.lineStyle(7, t > 0.8 ? PALETTE.red : PALETTE.yellow, 1);
    g.beginPath();
    g.arc(cx, cy, radius, start, start + (end - start) * t, false);
    g.strokePath();
  }

  private drawMinimap(model: HudModel): void {
    const g = this.minimap;
    g.clear();
    const { height } = this.scale;
    const size = MINIMAP_SIZE;
    const cx = 24 + size / 2;
    const cy = height - 24 - size / 2;
    const geo = model.minimap;

    const spanX = Math.max(1, geo.maxX - geo.minX);
    const spanY = Math.max(1, geo.maxY - geo.minY);
    const scale = Math.min(size / spanX, size / spanY);
    const toMap = (x: number, y: number) => ({
      x: cx + (x - geo.minX - spanX / 2) * scale,
      y: cy + (y - geo.minY - spanY / 2) * scale,
    });

    // The track outline.
    if (geo.line.length > 1) {
      g.lineStyle(7, PALETTE.ink, 0.92);
      g.beginPath();
      geo.line.forEach((p, i) => {
        const m = toMap(p.x, p.y);
        if (i === 0) g.moveTo(m.x, m.y);
        else g.lineTo(m.x, m.y);
      });
      g.strokePath();
      g.lineStyle(3.5, 0xbfc6d6, 0.95);
      g.beginPath();
      geo.line.forEach((p, i) => {
        const m = toMap(p.x, p.y);
        if (i === 0) g.moveTo(m.x, m.y);
        else g.lineTo(m.x, m.y);
      });
      g.strokePath();
    }

    // The start line.
    const start = toMap(geo.startX, geo.startY);
    g.fillStyle(PALETTE.white, 1);
    g.fillRect(start.x - 2, start.y - 7, 4, 14);

    // The destination marker, e.g. the tow truck.
    if (model.minimapMarker) {
      const m = toMap(model.minimapMarker.x, model.minimapMarker.y);
      g.fillStyle(model.minimapMarker.color, 1);
      g.fillCircle(m.x, m.y, 6);
      g.fillStyle(PALETTE.white, 1);
      g.fillCircle(m.x, m.y, 2.5);
    }

    // The cars.
    for (const v of model.vehicles) {
      if (v.eliminated) continue;
      const m = toMap(v.x, v.y);
      const isPlayer = v.isPlayer;
      g.fillStyle(VEHICLE_COLOR_HEX[v.color], 1);
      g.fillCircle(m.x, m.y, isPlayer ? 7 : 5);
      if (isPlayer) {
        g.lineStyle(2.5, PALETTE.white, 1);
        g.strokeCircle(m.x, m.y, 8);
      }
    }
  }

  /** Toggle the visibility of the whole HUD. */
  setVisible(visible: boolean): void {
    this.ui.setVisible(visible);
  }

  destroy(): void {
    this.ui.destroy();
  }
}

/** Format a duration in seconds as `M:SS.mmm`. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.---';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  const ms = Math.floor((seconds % 1) * 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

/** Kept for the results screen, which uses the same format. */
export const HUD_FONT = FONT;
export const HUD_TEXT_FONT = FONT_TEXT;
