/**
 * Visual effects for RACE OR DIE.
 *
 * Every effect is pooled: the game pre-creates a fixed number of
 * particles and a fixed number of skid-mark graphics and recycles them,
 * so a long race never allocates. Skid marks are also capped and expire,
 * which keeps the draw call count and the memory use flat.
 */

import Phaser from 'phaser';
import { EFFECTS, VEHICLE } from '../config/gameplay';
import { PALETTE } from '../config/theme';

interface Particle {
  sprite: Phaser.GameObjects.Image;
  active: boolean;
  life: number;
  maxLife: number;
  vx: number;
  vy: number;
  spin: number;
}

interface SkidMark {
  graphics: Phaser.GameObjects.Graphics;
  created: number;
  active: boolean;
}

export class EffectsSystem {
  private particles: Particle[] = [];
  private skids: SkidMark[] = [];
  private skidIndex = 0;
  private enabled = true;

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly depth = 40,
  ) {
    this.createParticles();
    this.createSkids();
  }

  /** Turn the effects on or off (the graphics setting). */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      for (const p of this.particles) {
        if (p.active) {
          this.retire(p);
        }
      }
      for (const s of this.skids) {
        if (s.active) {
          s.graphics.clear();
          s.active = false;
        }
      }
    }
  }

  private createParticles(): void {
    const tex = this.makeParticleTexture();
    for (let i = 0; i < EFFECTS.maxParticles; i++) {
      const sprite = this.scene.add
        .image(0, 0, tex)
        .setVisible(false)
        .setDepth(this.depth)
        .setBlendMode(Phaser.BlendModes.NORMAL);
      this.particles.push({
        sprite,
        active: false,
        life: 0,
        maxLife: 1,
        vx: 0,
        vy: 0,
        spin: 0,
      });
    }
  }

  /**
   * Build a soft round particle texture. Drawing it as a texture rather
   * than using a sprite sheet keeps the project self-contained.
   */
  private makeParticleTexture(): string {
    const key = 'rod-particle';
    if (this.scene.textures.exists(key)) {
      return key;
    }
    const size = 32;
    const canvas = this.scene.textures.createCanvas(key, size, size);
    if (!canvas) {
      return key;
    }
    const ctx = canvas.getContext();
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    canvas.refresh();
    return key;
  }

  private createSkids(): void {
    for (let i = 0; i < EFFECTS.maxSkidMarks; i++) {
      const g = this.scene.add.graphics().setDepth(this.depth - 1);
      this.skids.push({ graphics: g, created: 0, active: false });
    }
  }

  // -----------------------------------------------------------------------
  // Emitters
  // -----------------------------------------------------------------------
  /** White tyre smoke, used while braking or drifting. */
  emitSmoke(x: number, y: number, count = 1, strength = 1): void {
    if (!this.enabled) return;
    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      if (!p) return;
      p.sprite
        .setPosition(x + (Math.random() - 0.5) * 12, y + (Math.random() - 0.5) * 12)
        .setTint(0xf0f0ec)
        .setAlpha(0.42 * strength)
        .setScale(0.5 * strength)
        .setVisible(true);
      p.life = 0;
      p.maxLife = 0.5 + Math.random() * 0.4;
      p.vx = (Math.random() - 0.5) * 40;
      p.vy = (Math.random() - 0.5) * 40 - 20;
      p.spin = (Math.random() - 0.5) * 90;
    }
  }

  /** Dust, used on sand and gravel. */
  emitDust(x: number, y: number, count = 1): void {
    if (!this.enabled) return;
    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      if (!p) return;
      p.sprite
        .setPosition(x + (Math.random() - 0.5) * 16, y + (Math.random() - 0.5) * 16)
        .setTint(0xd8b681)
        .setAlpha(0.5)
        .setScale(0.6)
        .setVisible(true);
      p.life = 0;
      p.maxLife = 0.6 + Math.random() * 0.5;
      p.vx = (Math.random() - 0.5) * 60;
      p.vy = (Math.random() - 0.5) * 60 - 30;
      p.spin = (Math.random() - 0.5) * 120;
    }
  }

  /** Grass clippings, thrown up when leaving the asphalt. */
  emitGrass(x: number, y: number, count = 2): void {
    if (!this.enabled) return;
    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      if (!p) return;
      p.sprite
        .setPosition(x + (Math.random() - 0.5) * 14, y + (Math.random() - 0.5) * 14)
        .setTint(0x63a83c)
        .setAlpha(0.85)
        .setScale(0.28)
        .setVisible(true);
      p.life = 0;
      p.maxLife = 0.4 + Math.random() * 0.3;
      p.vx = (Math.random() - 0.5) * 160;
      p.vy = (Math.random() - 0.5) * 160;
      p.spin = (Math.random() - 0.5) * 360;
    }
  }

  /** A brief burst of sparks on impact. */
  emitImpact(x: number, y: number, strength = 1): void {
    if (!this.enabled) return;
    const count = Math.round(4 + strength * 8);
    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      if (!p) return;
      const angle = Math.random() * Math.PI * 2;
      const speed = 90 + Math.random() * 260 * strength;
      p.sprite
        .setPosition(x, y)
        .setTint(Math.random() > 0.5 ? 0xffd479 : 0xffffff)
        .setAlpha(0.95)
        .setScale(0.3)
        .setVisible(true);
      p.life = 0;
      p.maxLife = 0.22 + Math.random() * 0.22;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed;
      p.spin = 0;
    }
  }

  /** Confetti for the victory screen. */
  emitConfetti(x: number, y: number, count = EFFECTS.maxConfetti): void {
    if (!this.enabled) return;
    const colors = [0xf2c314, 0xe23b3b, 0x2f66d6, 0x2fb14a, 0xf4f4f0];
    for (let i = 0; i < count; i++) {
      const p = this.acquire();
      if (!p) return;
      const angle = Math.random() * Math.PI * 2;
      const speed = 120 + Math.random() * 420;
      p.sprite
        .setPosition(x + (Math.random() - 0.5) * 260, y + (Math.random() - 0.5) * 120)
        .setTint(colors[i % colors.length])
        .setAlpha(1)
        .setScale(0.35)
        .setVisible(true);
      p.life = 0;
      p.maxLife = 1.6 + Math.random() * 1.4;
      p.vx = Math.cos(angle) * speed;
      p.vy = Math.sin(angle) * speed - 60;
      p.spin = (Math.random() - 0.5) * 720;
    }
  }

  /**
   * Lay down a skid mark.
   *
   * The marks are drawn into a rolling set of graphics objects, so the
   * oldest mark is overwritten when the limit is reached.
   */
  addSkidMark(x: number, y: number, angle: number, width = 5, alpha = 0.3): void {
    if (!this.enabled) return;
    const mark = this.skids[this.skidIndex];
    this.skidIndex = (this.skidIndex + 1) % this.skids.length;
    if (mark.active) {
      mark.graphics.clear();
    }
    const dx = Math.cos(angle) * width;
    const dy = Math.sin(angle) * width;
    mark.graphics
      .lineStyle(width, 0x1a1a1e, alpha)
      .beginPath()
      .moveTo(x - dx, y - dy)
      .lineTo(x + dx, y + dy)
      .strokePath();
    mark.active = true;
    mark.created = this.scene.time.now;
  }

  // -----------------------------------------------------------------------
  // Update
  // -----------------------------------------------------------------------
  update(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.retire(p);
        continue;
      }
      const t = p.life / p.maxLife;
      p.sprite.x += p.vx * dt;
      p.sprite.y += p.vy * dt;
      p.sprite.rotation += (p.spin * dt) / 57.3;
      // Particles slow down and fade out.
      p.vx *= 1 - 1.8 * dt;
      p.vy *= 1 - 1.8 * dt;
      p.sprite.setAlpha(p.sprite.alpha * (1 - 1.4 * dt));
      void t;
    }

    // Fade out the oldest skid marks.
    const now = this.scene.time.now;
    for (const s of this.skids) {
      if (!s.active) continue;
      const age = now - s.created;
      if (age > EFFECTS.skidLifetime) {
        s.graphics.clear();
        s.active = false;
      }
    }
  }

  private acquire(): Particle | null {
    for (const p of this.particles) {
      if (!p.active) {
        p.active = true;
        return p;
      }
    }
    return null;
  }

  private retire(p: Particle): void {
    p.active = false;
    p.sprite.setVisible(false);
  }

  /** Remove every effect. */
  clear(): void {
    for (const p of this.particles) {
      if (p.active) this.retire(p);
    }
    for (const s of this.skids) {
      if (s.active) {
        s.graphics.clear();
        s.active = false;
      }
    }
  }

  destroy(): void {
    for (const p of this.particles) p.sprite.destroy();
    for (const s of this.skids) s.graphics.destroy();
    this.particles = [];
    this.skids = [];
  }
}

/**
 * Emit the right effect for the surface a car is on.
 */
export function emitSurfaceEffect(
  effects: EffectsSystem,
  surface: string,
  x: number,
  y: number,
  drifting: boolean,
  speed: number,
): void {
  if (speed < 40) return;
  if (surface === 'sand') {
    effects.emitDust(x, y, drifting ? 2 : 1);
  } else if (surface === 'grass') {
    effects.emitGrass(x, y, drifting ? 2 : 1);
  } else if (drifting) {
    effects.emitSmoke(x, y, 1, Math.min(1, speed / 420));
  }
}

/** Exposed for the vehicle view so it can place skid marks. */
export const SKID_WIDTH = VEHICLE.halfWidth * 0.42;

/** The colour used for the "wrong way" warning. */
export const WRONG_WAY_COLOR = PALETTE.red;
