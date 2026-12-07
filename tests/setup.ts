/**
 * The Vitest setup file.
 *
 * The canvas mock has to be installed before Phaser is imported, because
 * Phaser works out what the browser can do as soon as it is loaded.
 */

import { installCanvasMock } from './canvasMock';

installCanvasMock();
