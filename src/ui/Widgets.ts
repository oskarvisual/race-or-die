/**
 * Shared UI helpers.
 *
 * Small builders for the panels, buttons and labels that make up the
 * RACE OR DIE interface. Keeping them in one place means the menu, the
 * pause menu and the results screen all look the same.
 */

import Phaser from 'phaser';
import { FONT, FONT_TEXT, PALETTE, UI } from '../game/config/theme';

export interface ButtonOptions {
  x: number;
  y: number;
  width?: number;
  height?: number;
  label: string;
  /** 'primary' is the big yellow call to action. */
  variant?: 'primary' | 'secondary' | 'ghost';
  fontSize?: number;
  onClick: () => void;
}

/** A clickable text button with a solid, high-contrast look. */
export function createButton(scene: Phaser.Scene, options: ButtonOptions): Phaser.GameObjects.Container {
  const width = options.width ?? 300;
  const height = options.height ?? 56;
  const variant = options.variant ?? 'secondary';
  const fontSize = options.fontSize ?? UI.fontM;

  const container = scene.add.container(options.x, options.y);
  const shadow = scene.add.rectangle(4, 5, width, height, PALETTE.ink, 0.85).setOrigin(0.5);
  const bg = scene.add
    .rectangle(0, 0, width, height, variant === 'primary' ? PALETTE.yellow : PALETTE.panel)
    .setOrigin(0.5)
    .setStrokeStyle(variant === 'ghost' ? 0 : 3, variant === 'primary' ? PALETTE.ink : PALETTE.panelEdge);
  const label = scene.add
    .text(0, 0, options.label, {
      fontFamily: FONT,
      fontSize: `${fontSize}px`,
      color: variant === 'primary' ? '#101218' : '#f4f4f0',
      align: 'center',
    })
    .setOrigin(0.5);

  container.add([shadow, bg, label]);

  const hoverColor = variant === 'primary' ? PALETTE.yellowLight : PALETTE.panelEdge;
  const baseColor = variant === 'primary' ? PALETTE.yellow : PALETTE.panel;

  container.setSize(width, height);
  container.setInteractive(
    new Phaser.Geom.Rectangle(-width / 2, -height / 2, width, height),
    Phaser.Geom.Rectangle.Contains,
  );
  container.on('pointerover', () => {
    bg.setFillStyle(hoverColor, variant === 'primary' ? 1 : 1);
    scene.tweens.add({ targets: container, scaleX: 1.03, scaleY: 1.03, duration: 90 });
  });
  container.on('pointerout', () => {
    bg.setFillStyle(baseColor, 1);
    scene.tweens.add({ targets: container, scaleX: 1, scaleY: 1, duration: 90 });
  });
  container.on('pointerdown', () => {
    scene.tweens.add({
      targets: container,
      scaleX: 0.96,
      scaleY: 0.96,
      duration: 60,
      yoyo: true,
    });
  });
  container.on('pointerup', () => {
    options.onClick();
  });

  return container;
}

/** A titled panel with a solid background. */
export function createPanel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  width: number,
  height: number,
  alpha = 0.94,
): Phaser.GameObjects.Rectangle {
  const shadow = scene.add
    .rectangle(x + 6, y + 8, width, height, PALETTE.ink, 0.6)
    .setOrigin(0.5);
  const panel = scene.add
    .rectangle(x, y, width, height, PALETTE.panel, alpha)
    .setOrigin(0.5)
    .setStrokeStyle(3, PALETTE.panelEdge);
  shadow.setDepth(panel.depth - 1);
  return panel;
}

/** A heading with the game's chunky style. */
export function createHeading(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  size = UI.fontL,
  color = '#f4f4f0',
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      align: 'center',
    })
    .setOrigin(0.5);
}

/** A block of body text. */
export function createBody(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  size = UI.fontM,
  color = '#c9cedd',
  origin: [number, number] = [0.5, 0.5],
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text, {
      fontFamily: FONT_TEXT,
      fontSize: `${size}px`,
      color,
      align: 'center',
      wordWrap: { width: 640 },
    })
    .setOrigin(origin[0], origin[1]);
}

/** A short uppercase label. */
export function createLabel(
  scene: Phaser.Scene,
  x: number,
  y: number,
  text: string,
  size = UI.fontS,
  color = '#9aa1b2',
  origin: [number, number] = [0.5, 0.5],
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, text.toUpperCase(), {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      align: 'center',
    })
    .setOrigin(origin[0], origin[1]);
}
