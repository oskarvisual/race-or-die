/**
 * Persistent settings and the remembered race setup.
 *
 * Everything is stored in `localStorage` under a single key so that a
 * corrupted entry can be discarded in one go.
 */

import type { GameModeId, VehicleColorId } from '../../types';

export interface Settings {
  masterVolume: number;
  musicVolume: number;
  sfxVolume: number;
  cameraZoom: number;
  screenShake: boolean;
  graphicsEffects: boolean;
}

export interface SavedSetup {
  mode: GameModeId;
  trackId: string;
  laps: number;
  opponents: number;
  color: VehicleColorId;
}

const STORAGE_KEY = 'race-or-die.save.v1';

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.9,
  musicVolume: 0.7,
  sfxVolume: 0.9,
  cameraZoom: 0.5,
  screenShake: true,
  graphicsEffects: true,
};

export const DEFAULT_SETUP: SavedSetup = {
  mode: 'classic',
  trackId: 'track-01',
  laps: 3,
  opponents: 3,
  color: 'red',
};

function readStore(): { settings: Settings; setup: SavedSetup } {
  const fallback = { settings: { ...DEFAULT_SETTINGS }, setup: { ...DEFAULT_SETUP } };
  if (typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<{
      settings: Partial<Settings>;
      setup: Partial<SavedSetup>;
    }>;
    return {
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      setup: { ...DEFAULT_SETUP, ...(parsed.setup ?? {}) },
    };
  } catch {
    return fallback;
  }
}

function writeStore(value: { settings: Settings; setup: SavedSetup }): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Storage can be full or disabled; the game still works without it.
  }
}

let cache: { settings: Settings; setup: SavedSetup } | null = null;

/** The current settings and saved setup, loaded once and cached. */
export function store(): { settings: Settings; setup: SavedSetup } {
  if (!cache) {
    cache = readStore();
  }
  return cache;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const s = store();
  s.settings = { ...s.settings, ...patch };
  writeStore(s);
  return s.settings;
}

export function updateSetup(patch: Partial<SavedSetup>): SavedSetup {
  const s = store();
  s.setup = { ...s.setup, ...patch };
  writeStore(s);
  return s.setup;
}

/** Clear the stored data (used by the "reset" action in settings). */
export function resetStore(): void {
  cache = { settings: { ...DEFAULT_SETTINGS }, setup: { ...DEFAULT_SETUP } };
  writeStore(cache);
}
