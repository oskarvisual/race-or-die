/**
 * The race results screen.
 *
 * Shows the final classification, the player's time and lap information,
 * and offers to race again, change track or return to the menu.
 */

import Phaser from 'phaser';
import type { GameModeId, VehicleColorId } from '../../types';
import { VEHICLE_COLOR_HEX } from '../../types';
import { FONT, PALETTE, UI } from '../config/theme';
import { createButton, createHeading, createLabel, createPanel } from '../../ui/Widgets';
import { formatTime } from '../modes/raceRules';
import { store } from '../systems/Storage';
import { AudioSystem } from '../systems/AudioSystem';

export interface ResultRow {
  id: string;
  name: string;
  color: VehicleColorId;
  position: number;
  totalTime: number;
  bestLap: number;
  laps: number;
  isPlayer: boolean;
  eliminated: boolean;
  /** True when the car crossed the finish line. */
  finished: boolean;
}

export interface ResultsSceneData {
  mode: GameModeId;
  results: ResultRow[];
  playerWon: boolean;
}

const MODE_TITLES: Record<GameModeId, { win: string; lose: string }> = {
  classic: { win: 'YOU WIN!', lose: 'RACE COMPLETE!' },
  towrush: { win: 'YOU WIN!', lose: 'TOW RUSH COMPLETE!' },
  knockout: { win: 'LAST CAR STANDING!', lose: 'KNOCKOUT COMPLETE!' },
};

export class ResultsScene extends Phaser.Scene {
  private result!: ResultsSceneData;

  constructor() {
    super({ key: 'results' });
  }

  init(data: ResultsSceneData): void {
    this.result = data;
  }

  create(): void {
    const { width, height } = this.scale;
    this.cameras.main.setBackgroundColor(PALETTE.ink);

    // A bright band behind the title.
    this.add
      .rectangle(width / 2, 0, width, 190, PALETTE.panel, 1)
      .setOrigin(0.5, 0)
      .setStrokeStyle(0, PALETTE.panelEdge);
    this.add
      .rectangle(width / 2, 186, width, 6, this.result.playerWon ? PALETTE.yellow : PALETTE.red, 1)
      .setOrigin(0.5, 0);

    const titles = MODE_TITLES[this.result.mode];
    createHeading(
      this,
      width / 2,
      66,
      this.result.playerWon ? titles.win : titles.lose,
      52,
      this.result.playerWon ? '#f2c314' : '#f4f4f0',
    );

    const player = this.result.results.find((r) => r.isPlayer);
    if (player) {
      createLabel(
        this,
        width / 2,
        122,
        `POSITION ${player.position} OF ${this.result.results.length}`,
        UI.fontM,
        '#f4f4f0',
      );
      createLabel(
        this,
        width / 2,
        156,
        `TIME ${formatTime(player.totalTime)}   -   BEST LAP ${player.bestLap > 0 ? formatTime(player.bestLap) : '--:--.---'}   -   LAPS ${player.laps}`,
        UI.fontS,
        '#9aa1b2',
      );
    }

    // ---- the leaderboard ------------------------------------------------
    const panelWidth = Math.min(760, width - 60);
    const panelHeight = Math.min(360, height - 420);
    const panelY = 200 + panelHeight / 2;
    createPanel(this, width / 2, panelY, panelWidth, panelHeight);

    const rowHeight = Math.min(38, (panelHeight - 40) / Math.max(1, this.result.results.length));
    let y = panelY - panelHeight / 2 + 24;

    // The column headings.
    createLabel(this, width / 2 - panelWidth / 2 + 56, y, 'POS', UI.fontXS, '#7d8496', [0.5, 0.5]);
    createLabel(this, width / 2 - panelWidth / 2 + 116, y, 'DRIVER', UI.fontXS, '#7d8496', [0, 0.5]);
    createLabel(this, width / 2 + panelWidth / 2 - 150, y, 'BEST LAP', UI.fontXS, '#7d8496', [0.5, 0.5]);
    createLabel(this, width / 2 + panelWidth / 2 - 40, y, 'TIME', UI.fontXS, '#7d8496', [1, 0.5]);
    y += 18;

    for (const row of this.result.results) {
      const bg = this.add
        .rectangle(
          width / 2,
          y + rowHeight / 2 - 4,
          panelWidth - 40,
          rowHeight - 4,
          row.isPlayer ? 0x2a2718 : PALETTE.ink,
          row.isPlayer ? 0.95 : 0.55,
        )
        .setOrigin(0.5);
      if (row.isPlayer) {
        bg.setStrokeStyle(2, PALETTE.yellow, 0.9);
      }

      this.add
        .text(width / 2 - panelWidth / 2 + 56, y + rowHeight / 2 - 4, String(row.position), {
          fontFamily: FONT,
          fontSize: `${UI.fontM}px`,
          color: row.position === 1 ? '#f2c314' : '#f4f4f0',
        })
        .setOrigin(0.5);

      // The car colour chip.
      this.add
        .rectangle(width / 2 - panelWidth / 2 + 96, y + rowHeight / 2 - 4, 20, 14, VEHICLE_COLOR_HEX[row.color])
        .setOrigin(0.5)
        .setStrokeStyle(2, 0x101218, 0.8);

      this.add
        .text(width / 2 - panelWidth / 2 + 116, y + rowHeight / 2 - 4, row.name, {
          fontFamily: FONT,
          fontSize: `${UI.fontS}px`,
          color: row.isPlayer ? '#f2c314' : '#d6dbe8',
        })
        .setOrigin(0, 0.5);

      if (row.eliminated) {
        this.add
          .text(width / 2, y + rowHeight / 2 - 4, 'ELIMINATED', {
            fontFamily: FONT,
            fontSize: `${UI.fontXS}px`,
            color: '#e23b3b',
          })
          .setOrigin(0.5);
      } else {
        this.add
          .text(
            width / 2 + panelWidth / 2 - 150,
            y + rowHeight / 2 - 4,
            row.bestLap > 0 ? formatTime(row.bestLap) : '--',
            {
              fontFamily: FONT,
              fontSize: `${UI.fontXS}px`,
              color: '#9aa1b2',
            },
          )
          .setOrigin(0.5);

        this.add
          .text(
            width / 2 + panelWidth / 2 - 40,
            y + rowHeight / 2 - 4,
            row.finished ? formatTime(row.totalTime) : 'DNF',
            {
              fontFamily: FONT,
              fontSize: `${UI.fontXS}px`,
              color: row.finished ? '#d6dbe8' : '#e23b3b',
            },
          )
          .setOrigin(1, 0.5);
      }

      y += rowHeight;
    }

    // ---- buttons ---------------------------------------------------------
    const buttonY = Math.min(height - 50, 200 + panelHeight + 60);
    const buttonWidth = Math.min(240, (width - 80) / 3 - 12);
    const gap = 12;
    const startX = width / 2 - (buttonWidth * 3 + gap * 2) / 2 + buttonWidth / 2;

    createButton(this, {
      x: startX,
      y: buttonY,
      width: buttonWidth,
      height: 56,
      label: 'RACE AGAIN',
      variant: 'primary',
      fontSize: UI.fontM,
      onClick: () => this.raceAgain(),
    });
    createButton(this, {
      x: startX + buttonWidth + gap,
      y: buttonY,
      width: buttonWidth,
      height: 56,
      label: 'CHANGE TRACK',
      variant: 'secondary',
      fontSize: UI.fontM,
      onClick: () => {
        AudioSystem.get(this).play('menu-click');
        this.scene.stop('results');
        this.scene.start('setup');
      },
    });
    createButton(this, {
      x: startX + (buttonWidth + gap) * 2,
      y: buttonY,
      width: buttonWidth,
      height: 56,
      label: 'MAIN MENU',
      variant: 'secondary',
      fontSize: UI.fontM,
      onClick: () => {
        AudioSystem.get(this).play('menu-click');
        this.scene.stop('results');
        this.scene.start('menu');
      },
    });

    this.cameras.main.fadeIn(300, 8, 9, 13);
  }

  private raceAgain(): void {
    AudioSystem.get(this).play('menu-click');
    const setup = store().setup;
    this.scene.stop('results');
    this.scene.start('race', {
      mode: setup.mode,
      trackId: setup.trackId,
      laps: setup.laps,
      opponents: setup.opponents,
      color: setup.color,
    });
  }
}
