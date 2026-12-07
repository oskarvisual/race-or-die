/**
 * Classic Race - the standard lap-based race mode.
 */

import type { VehicleState } from '../../types';
import { BaseGameMode, type ModeContext, type ModeHud } from './GameMode';

/** How the results headline reads for a classic race. */
export class ClassicRaceMode extends BaseGameMode {
  readonly id = 'classic' as const;
  readonly name = 'Classic Race';
  readonly description = 'Race the clock over the full distance. First to finish wins.';
  readonly usesLaps = true;

  private winnerId: string | null = null;

  init(context: ModeContext): void {
    void context;
    this.winnerId = null;
    this.notifications = [];
  }

  update(context: ModeContext, dt: number): boolean {
    void dt;
    if (this.winnerId) {
      // Everyone else keeps driving until they cross the line, so the
      // leaderboard has a time for everyone.
      return context.vehicles.every((v) => v.finished || v.eliminated);
    }

    const winner = context.vehicles.find(
      (v) => v.finished && !v.eliminated && v.lap >= context.laps,
    );
    if (winner) {
      this.winnerId = winner.id;
      const isPlayer = winner.isPlayer;
      this.notify(
        isPlayer ? 'YOU WIN!' : `${winner.name} WINS!`,
        isPlayer ? 'good' : 'info',
        3200,
      );
      return false;
    }
    return false;
  }

  hud(_context: ModeContext): ModeHud {
    return {};
  }

  isWinner(vehicle: VehicleState): boolean {
    return this.winnerId !== null && vehicle.id === this.winnerId;
  }

  resultTitle(context: ModeContext): string {
    const player = context.vehicles.find((v) => v.isPlayer);
    if (!player) return 'RACE COMPLETE!';
    if (this.isWinner(player)) return 'YOU WIN!';
    const position = context.vehicles
      .filter((v) => !v.eliminated)
      .sort((a, b) => b.progress - a.progress)
      .findIndex((v) => v.id === player.id) + 1;
    return position === 1 ? 'YOU WIN!' : 'RACE COMPLETE!';
  }
}
