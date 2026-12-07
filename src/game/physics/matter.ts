/**
 * A thin typed wrapper around Matter.js.
 *
 * Phaser exposes Matter.js as a UMD global, which does not type-check
 * inside a module. Importing it directly gives proper types, and the
 * `MatterBody` alias is the type Phaser's physics plugin uses for a
 * Matter body.
 */

import Matter from 'matter-js';

/** The Matter.js namespace. */
export { Matter };

/**
 * The type of a Matter body.
 *
 * Phaser's own `MatterJS.BodyType` is a slightly different shape from
 * the raw Matter.js body, so the raw type is used throughout the game.
 */
export type MatterBody = Matter.Body;

/** The raw Matter body type. */
export type RawBody = Matter.Body;
