/**
 * Tow Rush - everyone races to load their car onto a flatbed tow truck.
 */

import type { VehicleState } from '../../types';
import { BaseGameMode, type ModeContext, type ModeHud } from './GameMode';

/**
 * The mode does not decide the winner on its own: the physics sensor on
 * the tow truck's platform reports that a vehicle has been loaded, and the
 * scene calls `reportVehicleLoaded`.
 */
export class TowRushMode extends BaseGameMode {
  readonly id = 'towrush' as const;
  readonly name = 'Tow Rush';
  readonly description = 'Everyone starts together. First car onto the tow truck wins.';
  readonly usesLaps = false;

  private winnerId: string | null = null;
  private destination: { x: number; y: number } | null = null;

  init(context: ModeContext): void {
    void context;
    this.winnerId = null;
    this.notifications = [];
    this.destination = null;
  }

  /** Called by the scene when a vehicle is fully on the loading platform. */
  reportVehicleLoaded(vehicleId: string, time: number): boolean {
    if (this.winnerId) return false;
    this.winnerId = vehicleId;
    this.notify('LOADED!', 'good', 3000);
    void time;
    return true;
  }

  /** The scene supplies the tow truck position so the HUD can point at it. */
  setDestination(x: number, y: number): void {
    this.destination = { x, y };
  }

  update(_context: ModeContext, _dt: number): boolean {
    return this.winnerId !== null;
  }

  hud(_context: ModeContext): ModeHud {
    if (this.winnerId) return { headline: 'LOADED!' };
    return {
      headline: 'REACH THE TOW TRUCK!',
      destination: this.destination,
      destinationMarker: true,
    };
  }

  isWinner(vehicle: VehicleState): boolean {
    return this.winnerId !== null && vehicle.id === this.winnerId;
  }

  resultTitle(context: ModeContext): string {
    const player = context.vehicles.find((v) => v.isPlayer);
    if (!player) return 'TOW RUSH COMPLETE!';
    return this.isWinner(player) ? 'YOU WIN!' : 'TOW RUSH COMPLETE!';
  }
}
