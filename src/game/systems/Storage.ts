/**
 * Persistent settings and the remembered race setup.
 *
 * Everything is stored in `localStorage` under a single key so that a
 * corrupted entry can be discarded in one go.
 */

import type { GameModeId, VehicleColorId } from '../../types';
import { CAMERA } from '../config/gameplay';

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

/**
 * The version of the saved data.
 *
 * It is bumped whenever a saved value needs bringing up to date, so that
 * a player who has the game open in another tab keeps the old, sensible
 * settings instead of being left with a stale camera zoom.
 */
const SAVE_VERSION = 3;

/** The range the camera zoom may take. */
const CAMERA_ZOOM_RANGE: [number, number] = [CAMERA.minZoom, CAMERA.maxZoom];

export const DEFAULT_SETTINGS: Settings = {
  masterVolume: 0.9,
  musicVolume: 0.7,
  sfxVolume: 0.9,
  cameraZoom: 0.18,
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

function readStore(): Store {
  const fallback: Store = {
    version: SAVE_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    setup: { ...DEFAULT_SETUP },
  };
  if (typeof localStorage === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<{
      version: number;
      settings: Partial<Settings>;
      setup: Partial<SavedSetup>;
    }>;
    const settings = { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) };
    // The camera zoom was changed when the view was raised to the
    // helicopter shot. A save from before that change keeps the old,
    // too-close view, so the zoom is brought up to date here.
    if (
      (parsed.version ?? 1) < SAVE_VERSION ||
      settings.cameraZoom > CAMERA_ZOOM_RANGE[1] ||
      settings.cameraZoom < CAMERA_ZOOM_RANGE[0]
    ) {
      settings.cameraZoom = DEFAULT_SETTINGS.cameraZoom;
    }
    const store: Store = {
      version: SAVE_VERSION,
      settings,
      setup: { ...DEFAULT_SETUP, ...(parsed.setup ?? {}) },
    };
    // The migrated save is written back, so that the change is not
    // worked out again on the next visit.
    if ((parsed.version ?? 1) < SAVE_VERSION) {
      writeStore(store);
    }
    return store;
  } catch {
    return fallback;
  }
}

function writeStore(value: Store): void {
  if (typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Storage can be full or disabled; the game still works without it.
  }
}

interface Store {
  version: number;
  settings: Settings;
  setup: SavedSetup;
}

let cache: Store | null = null;

/** The current settings and saved setup, loaded once and cached. */
export function store(): Store {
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
  cache = {
    version: SAVE_VERSION,
    settings: { ...DEFAULT_SETTINGS },
    setup: { ...DEFAULT_SETUP },
  };
  writeStore(cache);
}
