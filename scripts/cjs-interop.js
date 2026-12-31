#!/usr/bin/env node
'use strict';

/**
 * Make the CommonJS entry point usable exactly the way the README documents it:
 *
 *   const customPVP = require('@nxg-org/mineflayer-custom-pvp');
 *   bot.loadPlugin(customPVP);
 *
 * TypeScript emits an ES-module-shaped CommonJS file (`exports.default = plugin`), which is
 * not callable. This post-build step exports the plugin function itself and attaches the
 * named exports to it, so all of these keep working:
 *
 *   require('pkg')                      -> plugin function
 *   require('pkg').default              -> plugin function
 *   require('pkg').CombatController     -> named export
 *   import plugin from 'pkg'            -> plugin function
 *   import { CombatController } from 'pkg'
 */

const fs = require('fs');
const path = require('path');

const target = path.join(__dirname, '..', 'lib', 'index.js');
const MARKER = '/* cjs-interop */';
const interop = `
${MARKER}
if (typeof module !== 'undefined' && module.exports && typeof module.exports.default === 'function') {
  const plugin = module.exports.default;
  Object.assign(plugin, module.exports);
  plugin.default = plugin;
  plugin.plugin = plugin;
  module.exports = plugin;
}
`;

if (!fs.existsSync(target)) {
  console.error(`[cjs-interop] ${target} not found - run tsc first`);
  process.exit(1);
}

const source = fs.readFileSync(target, 'utf8');
if (source.includes(MARKER)) {
  console.log('[cjs-interop] already applied');
  process.exit(0);
}

fs.writeFileSync(target, source + interop);
console.log('[cjs-interop] lib/index.js now exports a callable plugin');
