/**
 * The game mode interface.
 *
 * A mode owns its own rules: how the race starts, how positions are
 * decided, what "winning" means and what the HUD needs to show. Modes
 * share the vehicles, the track, the physics and the renderer; only the
 * rules differ.
 */

import type { GameModeId, VehicleState } from '../../types';

/** The mode-independent view of a race that modes operate on. */
export interface ModeContext {
  /** Simulation time in seconds since the race started. */
  time: number;
  /** All vehicles currently in the race. */
  vehicles: VehicleState[];
  /** The player's vehicle id, or null in a spectator race. */
  playerId: string | null;
  /** Total number of laps required to win, when the mode uses laps. */
  laps: number;
  /** Checkpoint count for the current track. */
  checkpointCount: number;
}

/** A notification a mode wants to show the player. */
export interface ModeNotification {
  text: string;
  /** Optional visual emphasis. */
  kind: 'info' | 'warning' | 'good' | 'bad';
  /** How long the notification should stay up, in milliseconds. */
  duration: number;
}

/** Extra HUD information a mode provides. */
export interface ModeHud {
  /** The primary headline shown in the centre of the screen. */
  headline?: string;
  /** A countdown to the next event, in seconds. */
  countdown?: number;
  /** A label for the countdown, e.g. "ELIMINATION IN". */
  countdownLabel?: string;
  /** Number of racers still in the race. */
  remaining?: number;
  /** Where the player should head, in normalised world coordinates. */
  destination?: { x: number; y: number } | null;
  /** Whether the minimap should draw a destination marker. */
  destinationMarker?: boolean;
}

/**
 * The contract every game mode implements.
 */
export interface GameMode {
  readonly id: GameModeId;
  readonly name: string;
  readonly description: string;
  /** Whether the lap counter applies to this mode. */
  readonly usesLaps: boolean;

  /** Called once when the race is created. */
  init(context: ModeContext): void;

  /**
   * Called every simulation step.
   *
   * @returns true when the race is over.
   */
  update(context: ModeContext, dt: number): boolean;

  /** Notifications the mode wants to display. */
  consumeNotifications(): ModeNotification[];

  /** HUD information for the current frame. */
  hud(context: ModeContext): ModeHud;

  /** True when the given vehicle has won. */
  isWinner(vehicle: VehicleState): boolean;

  /** The headline shown on the results screen. */
  resultTitle(context: ModeContext): string;
}

/**
 * A small helper base class that implements the notification queue.
 */
export abstract class BaseGameMode implements GameMode {
  abstract readonly id: GameModeId;
  abstract readonly name: string;
  abstract readonly description: string;
  abstract readonly usesLaps: boolean;

  protected notifications: ModeNotification[] = [];

  abstract init(context: ModeContext): void;
  abstract update(context: ModeContext, dt: number): boolean;
  abstract hud(context: ModeContext): ModeHud;
  abstract isWinner(vehicle: VehicleState): boolean;
  abstract resultTitle(context: ModeContext): string;

  protected notify(text: string, kind: ModeNotification['kind'] = 'info', duration = 2200) {
    this.notifications.push({ text, kind, duration });
  }

  consumeNotifications(): ModeNotification[] {
    const out = this.notifications;
    this.notifications = [];
    return out;
  }
}
