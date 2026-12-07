/**
 * Knockout - a race where the last placed car is eliminated every 20 seconds.
 */

import { computePositions } from './raceRules';
import type { VehicleState } from '../../types';
import { BaseGameMode, type ModeContext, type ModeHud } from './GameMode';

/** Options for the elimination schedule. */
export interface KnockoutOptions {
  /** Seconds between eliminations. */
  interval: number;
  /** Seconds before the first elimination. */
  firstDelay: number;
}

export const DEFAULT_KNOCKOUT_OPTIONS: KnockoutOptions = {
  interval: 20,
  firstDelay: 20,
};

export class KnockoutMode extends BaseGameMode {
  readonly id = 'knockout' as const;
  readonly name = 'Knockout';
  readonly description = 'Last car standing wins. Every 20 seconds, last place is out.';
  readonly usesLaps = false;

  private options: KnockoutOptions;
  private elapsed = 0;
  private nextElimination: number;
  private winnerId: string | null = null;
  private warned = false;

  constructor(options: Partial<KnockoutOptions> = {}) {
    super();
    this.options = { ...DEFAULT_KNOCKOUT_OPTIONS, ...options };
    this.nextElimination = this.options.firstDelay;
  }

  init(context: ModeContext): void {
    void context;
    this.elapsed = 0;
    this.nextElimination = this.options.firstDelay;
    this.winnerId = null;
    this.warned = false;
    this.notifications = [];
  }

  update(context: ModeContext, dt: number): boolean {
    this.elapsed += dt;

    const alive = context.vehicles.filter((v) => !v.eliminated);
    if (alive.length <= 1) {
      if (alive.length === 1 && !this.winnerId) {
        this.winnerId = alive[0].id;
        this.notify(
          alive[0].isPlayer ? 'LAST CAR STANDING! YOU WIN!' : 'LAST CAR STANDING!',
          alive[0].isPlayer ? 'good' : 'info',
          3200,
        );
      }
      return this.winnerId !== null;
    }

    // Warn the player when they are the one about to be eliminated.
    const positions = computePositions(alive);
    const player = context.vehicles.find((v) => v.isPlayer && !v.eliminated);
    if (player) {
      const entry = positions.find((p) => p.id === player.id);
      const isLast = entry?.position === alive.length;
      const timeLeft = this.nextElimination - this.elapsed;
      if (isLast && timeLeft <= 5 && !this.warned) {
        this.warned = true;
        this.notify("YOU'RE IN DANGER!", 'bad', 2600);
      }
      if (!isLast) {
        this.warned = false;
      }
    }

    if (this.elapsed >= this.nextElimination) {
      this.nextElimination += this.options.interval;
      this.eliminateLast(context);
      this.warned = false;
    }
    return false;
  }

  private eliminateLast(context: ModeContext): void {
    const alive = context.vehicles.filter((v) => !v.eliminated);
    if (alive.length <= 1) return;
    const positions = computePositions(alive);
    const last = positions[positions.length - 1];
    const victim = alive.find((v) => v.id === last.id);
    if (!victim) return;
    victim.eliminated = true;
    if (victim.isPlayer) {
      this.notify('PLAYER ELIMINATED!', 'bad', 3200);
    } else {
      this.notify(`${victim.name} ELIMINATED!`, 'info', 2200);
    }
  }

  hud(context: ModeContext): ModeHud {
    const alive = context.vehicles.filter((v) => !v.eliminated);
    const timeLeft = Math.max(0, this.nextElimination - this.elapsed);
    if (timeLeft <= 5 && timeLeft > 0) {
      this.notifyOnce();
    }
    return {
      countdown: Math.ceil(timeLeft),
      countdownLabel: 'ELIMINATION IN',
      remaining: alive.length,
    };
  }

  private warnedThisSecond = -1;

  private notifyOnce(): void {
    const secs = Math.ceil(Math.max(0, this.nextElimination - this.elapsed));
    if (secs === this.warnedThisSecond) return;
    this.warnedThisSecond = secs;
    this.notify(`ELIMINATION IN ${secs} SECOND${secs === 1 ? '' : 'S'}!`, 'warning', 1200);
  }

  isWinner(vehicle: VehicleState): boolean {
    return this.winnerId !== null && vehicle.id === this.winnerId;
  }

  resultTitle(context: ModeContext): string {
    const player = context.vehicles.find((v) => v.isPlayer);
    if (!player) return 'KNOCKOUT COMPLETE!';
    if (this.isWinner(player)) return 'LAST CAR STANDING! YOU WIN!';
    if (player.eliminated) return 'ELIMINATED!';
    return 'KNOCKOUT COMPLETE!';
  }
}
