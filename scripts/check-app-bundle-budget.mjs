#!/usr/bin/env node
/**
 * Enforces compressed startup bytes for the /app route.
 *
 * Reads the built route HTML so the gate counts only the scripts and
 * stylesheets the first screen asks the browser to fetch. Dynamic chunks that
 * load after auth (sign-in card, desktop chrome, overlays) are deliberately not
 * part of this budget. Sizes are gzip level 9, matching the compressed transfer
 * used by the production server.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const JS_BUDGET_KB = 320;
export const CSS_BUDGET_KB = 92;

const ROOT = process.cwd();
const HTML_PATH = path.join(ROOT, '.next', 'server', 'app', 'index.html');

function readStartupAssets(html) {
  const attrs = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))(?:\?[^"]*)?"/g)].map((m) => m[1]);
  const files = [...new Set(attrs)].map((raw) =>
    raw
      .replace(/^https?:\/\/[^/]+/, '')
      .replace(/^\/app\//, '')
      .replace(/^_next\//, '')
      .replace(/^\//, '')
  );
  const assets = [];
  for (const file of files) {
    const diskPath = path.join(ROOT, '.next', file);
    if (!fs.existsSync(diskPath)) {
      throw new Error(`Startup asset is listed in HTML but missing from the build: ${file}`);
    }
    const body = fs.readFileSync(diskPath);
    assets.push({
      file,
      kind: file.endsWith('.css') ? 'css' : 'js',
      gzipBytes: zlib.gzipSync(body, { level: 9 }).length,
    });
  }
  return assets;
}

export function summarize(assets) {
  const js = assets.filter((asset) => asset.kind === 'js');
  const css = assets.filter((asset) => asset.kind === 'css');
  const sum = (list) => list.reduce((total, asset) => total + asset.gzipBytes, 0);
  return {
    jsFiles: js.length,
    cssFiles: css.length,
    jsKB: sum(js) / 1024,
    cssKB: sum(css) / 1024,
  };
}

export function budgetFailures(summary, limits = { jsKB: JS_BUDGET_KB, cssKB: CSS_BUDGET_KB }) {
  const failures = [];
  if (summary.jsKB > limits.jsKB) {
    failures.push(`JavaScript ${summary.jsKB.toFixed(1)} KB exceeds ${limits.jsKB} KB`);
  }
  if (summary.cssKB > limits.cssKB) {
    failures.push(`CSS ${summary.cssKB.toFixed(1)} KB exceeds ${limits.cssKB} KB`);
  }
  return failures;
}

function main() {
  if (!fs.existsSync(HTML_PATH)) {
    console.error(`App bundle budget: missing ${path.relative(ROOT, HTML_PATH)}. Run next build first.`);
    process.exit(1);
  }
  const html = fs.readFileSync(HTML_PATH, 'utf8');
  const summary = summarize(readStartupAssets(html));
  const failures = budgetFailures(summary);
  console.log(
    `App startup budget: JS ${summary.jsFiles} files ${summary.jsKB.toFixed(1)} KB (limit ${JS_BUDGET_KB} KB), ` +
      `CSS ${summary.cssFiles} files ${summary.cssKB.toFixed(1)} KB (limit ${CSS_BUDGET_KB} KB).`
  );
  if (failures.length > 0) {
    for (const failure of failures) console.error(`App bundle budget failed: ${failure}`);
    process.exit(1);
  }
  console.log('App startup budget: pass.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main();
}
