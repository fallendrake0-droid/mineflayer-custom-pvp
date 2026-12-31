#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildWorldPackage, packageSummary, WORLD_FOLDER } from './world';
import { buildDatapack } from './datapack';
import { setOrigin } from './academy';
import { validatePackage } from './validate';
import { validationReport } from './docs';
import { TARGET_VERSION } from './version';

/**
 * World generator CLI.
 *
 *   node lib/world/cli.js build [--out dist] [--offset-x N] [--offset-z N]
 *   node lib/world/cli.js validate
 *   node lib/world/cli.js report   (writes docs/MAP-COMMAND-VALIDATION.md)
 */

interface Options {
  command: 'build' | 'validate' | 'report';
  out: string;
  offsetX: number;
  offsetZ: number;
}

function parseArgs(argv: string[]): Options {
  const command = (argv[0] ?? 'build') as Options['command'];
  if (!['build', 'validate', 'report'].includes(command)) {
    throw new Error(`unknown command "${command}" — use build, validate or report`);
  }
  const options: Options = { command, out: 'dist', offsetX: 0, offsetZ: 0 };
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === '--out' && next) {
      options.out = next;
      index += 1;
    } else if (arg === '--offset-x' && next) {
      options.offsetX = Number(next);
      index += 1;
    } else if (arg === '--offset-z' && next) {
      options.offsetZ = Number(next);
      index += 1;
    } else {
      throw new Error(`unknown argument "${arg}"`);
    }
  }
  return options;
}

function main(): void {
  const options = parseArgs(process.argv.slice(2));
  setOrigin(options.offsetX, options.offsetZ);

  if (options.command === 'validate') {
    const outcome = validatePackage(buildDatapack());
    const passed = outcome.checks.filter((check) => check.status === 'pass').length;
    for (const check of outcome.checks) {
      const mark = check.status === 'pass' ? 'PASS' : check.status === 'warn' ? 'WARN' : 'FAIL';
      process.stdout.write(`[${mark}] ${check.name}: ${check.detail}\n`);
    }
    process.stdout.write(
      `\n${passed}/${outcome.checks.length} checks passed, ${outcome.failures} failures, ${outcome.warnings} warnings, ` +
        `${outcome.commandBlocks.length} command blocks\n`
    );
    if (outcome.failures > 0) process.exitCode = 1;
    return;
  }

  if (options.command === 'report') {
    const bundle = buildDatapack();
    const outcome = validatePackage(bundle);
    const target = resolve('docs/MAP-COMMAND-VALIDATION.md');
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, validationReport(outcome, bundle));
    process.stdout.write(`wrote ${target}\n`);
    if (outcome.failures > 0) process.exitCode = 1;
    return;
  }

  const pkg = buildWorldPackage();
  const outDir = resolve(options.out);
  mkdirSync(outDir, { recursive: true });
  const zipPath = resolve(outDir, 'empire-pvp-academy.zip');
  writeFileSync(zipPath, pkg.zip.buffer);
  // `dist/` is git-ignored (build output), so keep a copy the repository can ship: the brief requires a
  // downloadable world archive, and 64 kB is small enough to live next to the source that generates it.
  const shippedZip = resolve('artifacts', 'empire-pvp-academy.zip');
  mkdirSync(dirname(shippedZip), { recursive: true });
  writeFileSync(shippedZip, pkg.zip.buffer);
  // Keep the generated documents in the repo as well, so they can be reviewed without unzipping.
  const docs: Array<[string, string]> = [
    ['docs/MAP-COMMAND-VALIDATION.md', pkg.files.find((file) => file.path === 'MAP-COMMAND-VALIDATION.md')!.data.toString('utf8')],
    ['docs/WORLD.md', pkg.files.find((file) => file.path === 'README.md')!.data.toString('utf8')],
    ['docs/INSTALL-WORLD.md', pkg.files.find((file) => file.path === 'INSTALL.md')!.data.toString('utf8')],
  ];
  for (const [path, content] of docs) {
    mkdirSync(dirname(resolve(path)), { recursive: true });
    writeFileSync(resolve(path), content);
  }
  process.stdout.write(`${packageSummary(pkg)}\n`);
  process.stdout.write(`\nwrote ${zipPath}\n`);
  process.stdout.write(`wrote ${resolve('artifacts', 'empire-pvp-academy.zip')} (shipped copy)\n`);
  process.stdout.write(`world folder inside the zip: ${WORLD_FOLDER}\n`);
  process.stdout.write(`target: Minecraft Java ${TARGET_VERSION}\n`);
  if (pkg.validation.failures > 0) {
    process.stdout.write(`\nVALIDATION FAILURES: ${pkg.validation.failures}\n`);
    for (const check of pkg.validation.checks.filter((entry) => entry.status === 'fail')) {
      process.stdout.write(`  - ${check.name}: ${check.detail}\n`);
    }
    process.exitCode = 1;
  }
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${(error as Error).message}\n`);
    process.exitCode = 1;
  }
}

export { parseArgs };
