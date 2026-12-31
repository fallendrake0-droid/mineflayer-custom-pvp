import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The compiled entry point must stay usable from plain CommonJS:
 * `bot.loadPlugin(require('@nxg-org/mineflayer-custom-pvp'))`.
 */
const entry = join(__dirname, '..', '..', 'lib', 'index.js');

test('the published CommonJS entry point exports a callable plugin', { skip: !existsSync(entry) && 'run `npm run build` first' }, () => {
  const mod = require(entry) as typeof import('../src/index') & {
    default?: unknown;
    plugin?: unknown;
    CombatController?: unknown;
    SwordPvp?: unknown;
  };

  assert.equal(typeof mod, 'function', 'require() returns the plugin function');
  assert.equal(typeof mod.default, 'function', '.default stays available for transpiled ESM');
  assert.equal(mod.default, mod);
  assert.equal(mod.plugin, mod);
  assert.equal(typeof mod.CombatController, 'function');
  assert.equal(typeof mod.SwordPvp, 'function');
  assert.equal(typeof mod.BowPVP, 'function');
  assert.equal(typeof mod.solveShot, 'function');
  assert.equal(typeof mod.DEFAULT_PVP_CONFIG, 'object');
});
