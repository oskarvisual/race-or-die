/**
 * The audio system.
 *
 * Every sound is a generated WAV, so the game ships no third-party
 * audio. The system keeps one instance per scene so that volume
 * settings and the mute state stay consistent.
 *
 * The engine sound is driven per vehicle: its playback rate follows the
 * car's speed, which is what makes the engine feel connected to the car.
 */

import Phaser from 'phaser';
import { store } from './Storage';

export type SoundName =
  | 'menu-click'
  | 'beep'
  | 'countdown-beep'
  | 'start'
  | 'final-lap'
  | 'victory'
  | 'collision'
  | 'tire-impact'
  | 'brake'
  | 'accelerate';

const BASE = 'assets/audio';

export class AudioSystem {
  private static instances = new WeakMap<Phaser.Scene, AudioSystem>();

  /** Create (or fetch) the audio system for a scene. */
  static get(scene: Phaser.Scene): AudioSystem {
    let inst = AudioSystem.instances.get(scene);
    if (!inst) {
      inst = new AudioSystem(scene);
      AudioSystem.instances.set(scene, inst);
    }
    return inst;
  }

  private engineSound: Phaser.Sound.BaseSound | null = null;
  private driftSound: Phaser.Sound.BaseSound | null = null;
  private muted = false;

  private constructor(private readonly scene: Phaser.Scene) {
    this.applyVolumes();
  }

  /** Load the sound effects this scene needs. */
  preload(): void {
    const load = this.scene.load;
    load.audio('sfx-menu-click', `${BASE}/menu-click.wav`);
    load.audio('sfx-beep', `${BASE}/beep.wav`);
    load.audio('sfx-countdown-beep', `${BASE}/countdown-beep.wav`);
    load.audio('sfx-start', `${BASE}/start.wav`);
    load.audio('sfx-final-lap', `${BASE}/final-lap.wav`);
    load.audio('sfx-victory', `${BASE}/victory.wav`);
    load.audio('sfx-collision', `${BASE}/collision.wav`);
    load.audio('sfx-tire-impact', `${BASE}/tire-impact.wav`);
    load.audio('sfx-brake', `${BASE}/brake.wav`);
    load.audio('sfx-accelerate', `${BASE}/accelerate.wav`);
    load.audio('sfx-engine', `${BASE}/engine.wav`);
    load.audio('sfx-drift', `${BASE}/drift.wav`);
  }

  /** Apply the stored volume settings to the game's audio manager. */
  applyVolumes(): void {
    const { masterVolume, sfxVolume, musicVolume } = store().settings;
    const manager = this.scene.sound;
    if (!manager) return;
    manager.volume = this.muted ? 0 : masterVolume;
    // Music and effects share the manager volume; the per-category
    // settings are applied when the sounds are created.
    this.scene.registry.set('rod.musicVolume', musicVolume);
    this.scene.registry.set('rod.sfxVolume', sfxVolume);
  }

  /** Mute or unmute everything. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    this.applyVolumes();
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Play a one-shot sound effect. */
  play(name: SoundName, config: { volume?: number; rate?: number } = {}): void {
    if (!this.scene.sound) return;
    const key = `sfx-${name}`;
    if (!this.scene.cache.audio.exists(key)) return;
    const sfxVolume = this.scene.registry.get('rod.sfxVolume') ?? 1;
    try {
      this.scene.sound.play(key, {
        volume: (config.volume ?? 1) * sfxVolume,
        rate: config.rate ?? 1,
      });
    } catch {
      // Audio can fail to start before a user gesture; ignore silently.
    }
  }

  /**
   * Start the engine loop for a vehicle and return a handle that can
   * change its pitch and volume.
   */
  startEngine(): Phaser.Sound.BaseSound | null {
    if (!this.scene.sound || !this.scene.cache.audio.exists('sfx-engine')) {
      return null;
    }
    try {
      this.engineSound = this.scene.sound.add('sfx-engine', {
        loop: true,
        volume: 0,
      });
      return this.engineSound;
    } catch {
      return null;
    }
  }

  /** Update the engine sound for the player's car. */
  updateEngine(speed: number, maxSpeed: number, drifting: boolean): void {
    if (!this.engineSound) return;
    const t = Math.max(0, Math.min(1, Math.abs(speed) / Math.max(1, maxSpeed)));
    // The pitch rises with speed and falls back at idle.
    const rate = 0.75 + t * 1.35;
    const target = 0.1 + t * 0.32;
    const web = this.engineSound as Phaser.Sound.WebAudioSound;
    const current = typeof web.volume === 'number' ? web.volume : 0;
    web.setVolume(current + (target - current) * 0.18);
    web.setRate(rate);
    if (drifting !== this.driftingActive) {
      this.driftingActive = drifting;
      this.toggleDrift(drifting);
    }
  }

  private driftingActive = false;

  /** Start or stop the tyre slip loop. */
  toggleDrift(on: boolean): void {
    if (!this.scene.sound) return;
    if (on && !this.driftSound) {
      if (!this.scene.cache.audio.exists('sfx-drift')) return;
      try {
        this.driftSound = this.scene.sound.add('sfx-drift', {
          loop: true,
          volume: 0.18,
        });
      } catch {
        this.driftSound = null;
      }
    } else if (!on && this.driftSound) {
      this.driftSound.stop();
      this.driftSound.destroy();
      this.driftSound = null;
    }
  }

  /** Stop every looping sound owned by this system. */
  stopLoops(): void {
    this.toggleDrift(false);
    if (this.engineSound) {
      this.engineSound.stop();
      this.engineSound.destroy();
      this.engineSound = null;
    }
  }

  /** Release everything. */
  destroy(): void {
    this.stopLoops();
    AudioSystem.instances.delete(this.scene);
  }
}
