#!/usr/bin/env node
/**
 * Run every pre-build validation gate even when one fails.
 * The former chained npm script stopped at the first failing suite, hiding
 * independent regressions until repeated Vercel deployments. This runner
 * preserves the exact ordered gate list and reports every failing gate in one
 * build. Next.js production compilation runs only after all gates pass.
 */
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';

const packageJson = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
const validationScript = packageJson.scripts?.['build:validation'];
if (typeof validationScript !== 'string' || !validationScript.trim()) {
  console.error('Missing package.json script: build:validation');
  process.exit(2);
}

const commands = validationScript.split(/\s+&&\s+/).map((command) => command.trim()).filter(Boolean);
const failures = [];

for (let index = 0; index < commands.length; index += 1) {
  const command = commands[index];
  const startedAt = Date.now();
  console.log('\n[build-check ' + (index + 1) + '/' + commands.length + '] ' + command);
  const result = spawnSync(command, {
    cwd: process.cwd(),
    env: process.env,
    shell: true,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const duration = ((Date.now() - startedAt) / 1000).toFixed(1);

  if (result.error || result.status !== 0) {
    failures.push({ command, duration, status: result.status, error: result.error, stdout: result.stdout ?? '', stderr: result.stderr ?? '' });
    console.error('[FAIL] ' + command + ' (' + duration + 's)');
  } else {
    console.log('[PASS] ' + command + ' (' + duration + 's)');
  }
}

if (failures.length) {
  console.error('\nBuild validation completed with ' + failures.length + ' failing gate(s) out of ' + commands.length + '.');
  for (const failure of failures) {
    console.error('\n===== FAILED: ' + failure.command + ' =====');
    if (failure.error) console.error(failure.error);
    const output = (failure.stdout + '\n' + failure.stderr).trim();
    const diagnosticLines = output.split(/\r?\n/).filter((line) =>
      /FAIL|AssertionError|expected|Received|Expected|Test Files|Tests |\bError:|error TS\d+|TS\d+:|Found \d+ errors?|❯|Number of calls|Timed out|Unable to find/i.test(line)
    );
    console.error('--- failure diagnostics ---');
    console.error(diagnosticLines.join('\n').slice(-60000));
    const limit = 12000;
    if (diagnosticLines.length === 0 || output.length > limit) {
      console.error('--- output tail ---');
      console.error(output.slice(-limit));
    }
  }
  process.exit(1);
}

console.log('\nAll ' + commands.length + ' pre-build validation gates passed.');
