/**
 * The Vitest configuration.
 *
 * The unit tests run in Node; the flow test needs a browser-like
 * environment, because Phaser builds its device layer from the window.
 * That test opts into the jsdom environment with the `// @vitest-environment`
 * comment at the top of the file.
 *
 * The setup file installs a small canvas mock, which has to happen
 * before Phaser is imported.
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      // In Node, Phaser's package entry point resolves to the source
      // files, which need a browser to work. The distribution build is
      // used instead.
      phaser: 'phaser/dist/phaser.js',
    },
  },
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    testTimeout: 30000,
  },
});
