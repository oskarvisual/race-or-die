/**
 * Dynamic objects on the track.
 *
 * Tyres and traffic cones are physical bodies that the cars can knock
 * out of the way. They are placed by hand in the track configuration,
 * because the artwork already contains painted tyre stacks and cones
 * that would clash with a second one in the same place.
 *
 * The positions are given in normalised coordinates and are converted to
 * world units when the objects are created.
 */

import Phaser from 'phaser';
import type { TrackProp } from '../../types';
import { Matter, type MatterBody } from '../physics/matter';

export interface DynamicObject {
  kind: TrackProp['kind'];
  body: MatterBody;
  sprite: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  /** How much the object has been knocked around. */
  energy: number;
}

/** The size of each kind of object, in world units. */
const SIZES = {
  tire: { w: 46, h: 46 },
  cone: { w: 26, h: 26 },
} as const;

export class DynamicObjects {
  private objects: DynamicObject[] = [];

  constructor(private readonly scene: Phaser.Scene) {}

  /** Create the objects listed in the track configuration. */
  create(props: readonly TrackProp[]): void {
    for (const prop of props) {
      const size = SIZES[prop.kind];
      const x = prop.x;
      const y = prop.y;

      const shadow = this.scene.add
        .image(x + 4, y + 5, prop.kind === 'tire' ? 'tires' : 'traffic-cone')
        .setDisplaySize(size.w * 1.05, size.h * 1.05)
        .setAlpha(0.35)
        .setDepth(8);

      const sprite = this.scene.add
        .image(x, y, prop.kind === 'tire' ? 'tires' : 'traffic-cone')
        .setDisplaySize(size.w, size.h)
        .setDepth(12);

      const body = this.scene.matter.add.circle(x, y, size.w / 2, {
        // Tyres are heavy and bounce; cones are light and get pushed
        // aside easily.
        restitution: prop.kind === 'tire' ? 0.45 : 0.2,
        friction: prop.kind === 'tire' ? 0.6 : 0.2,
        frictionAir: prop.kind === 'tire' ? 0.06 : 0.12,
        density: prop.kind === 'tire' ? 0.004 : 0.0006,
        label: prop.kind,
      });

      this.objects.push({
        kind: prop.kind,
        body: body as unknown as MatterBody,
        sprite,
        shadow,
        energy: 0,
      });
    }
  }

  /** Update the sprite positions to follow the bodies. */
  update(dt: number): void {
    for (const obj of this.objects) {
      const x = obj.body.position.x;
      const y = obj.body.position.y;
      obj.sprite.setPosition(x, y);
      obj.sprite.setRotation(obj.body.angle);
      obj.shadow.setPosition(x + 4, y + 5);
      obj.shadow.setRotation(obj.body.angle);

      // The objects lose their energy over time, so a knocked-about tyre
      // eventually comes to rest.
      const speed = Math.hypot(obj.body.velocity.x, obj.body.velocity.y);
      obj.energy = speed;
      void dt;
    }
  }

  /** All the dynamic objects. */
  get all(): readonly DynamicObject[] {
    return this.objects;
  }

  /** Remove every object. */
  destroy(): void {
    for (const obj of this.objects) {
      Matter.Composite.remove(
        this.scene.matter.world.localWorld as unknown as Matter.Composite,
        obj.body,
      );
      obj.sprite.destroy();
      obj.shadow.destroy();
    }
    this.objects = [];
  }
}
