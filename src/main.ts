/**
 * RACE OR DIE - entry point.
 *
 * Sets up the Phaser game, registers the scenes and starts the main
 * menu. The canvas is scaled to fit the window while keeping the
 * resolution independent of the display size.
 */

import Phaser from 'phaser';
import { PALETTE } from './game/config/theme';
import { MainMenuScene } from './game/scenes/MainMenuScene';
import { SetupScene } from './game/scenes/SetupScene';
import { RaceScene } from './game/scenes/RaceScene';
import { PauseScene } from './game/scenes/PauseScene';
import { ResultsScene } from './game/scenes/ResultsScene';
import { SettingsScene } from './game/scenes/SettingsScene';
import { HowToPlayScene } from './game/scenes/HowToPlayScene';
import { CreditsScene } from './game/scenes/CreditsScene';
import { store } from './game/systems/Storage';

/** The design resolution the game is authored at. */
const DESIGN_WIDTH = 1280;
const DESIGN_HEIGHT = 720;

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game',
  width: DESIGN_WIDTH,
  height: DESIGN_HEIGHT,
  backgroundColor: PALETTE.ink,
  antialias: true,
  roundPixels: false,
  physics: {
    default: 'matter',
    matter: {
      gravity: { x: 0, y: 0 },
      enableSleeping: true,
      debug: false,
    },
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  render: {
    powerPreference: 'high-performance',
    // Keeping the drawing buffer means the canvas can be read back,
    // which the development tooling uses to capture frames.
    preserveDrawingBuffer: true,
  },
  scene: [
    MainMenuScene,
    SetupScene,
    RaceScene,
    PauseScene,
    ResultsScene,
    SettingsScene,
    HowToPlayScene,
    CreditsScene,
  ],
};

function showBootError(message: string): void {
  const el = document.getElementById('boot-error');
  if (el) {
    el.textContent = message;
    el.hidden = false;
  }
  const boot = document.getElementById('boot');
  if (boot) {
    boot.classList.remove('hidden');
    const bar = boot.querySelector('.bar');
    if (bar) bar.remove();
  }
}

try {
  const game = new Phaser.Game(config);

  // Exposed for development: the browser console can drive the game.
  (window as unknown as { rodGame?: Phaser.Game }).rodGame = game;

  // Hide the loading screen once the game is up.
  game.events.once('ready', () => {
    const boot = document.getElementById('boot');
    if (boot) {
      boot.classList.add('hidden');
      window.setTimeout(() => boot.remove(), 400);
    }
  });

  // The audio system needs a user gesture before it can make noise.
  const unlock = () => {
    game.sound?.unlock();
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  // Apply the stored settings once the game is running.
  game.events.once('ready', () => {
    const { settings } = store();
    void settings;
  });
} catch (err) {
  console.error(err);
  showBootError(
    'RACE OR DIE could not start. Please make sure your browser supports WebGL and try reloading the page.',
  );
}
