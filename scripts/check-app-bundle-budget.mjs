#!/usr/bin/env node
/**
 * Enforces compressed startup bytes for the /app route.
 *
 * Reads the built route HTML so the gate counts only the scripts and
 * stylesheets the first screen asks the browser to fetch. Dynamic chunks that
 * load after auth (sign-in card, desktop chrome, overlays) are deliberately not
 * part of this budget. Sizes are gzip level 9, matching the compressed transfer
 * used by the production server.
 *
 * On Vercel, its CLI hooks post-process the Next output before this script
 * runs. The route HTML can then live under `.vercel/output/static` instead of
 * `.next/server/app/index.html`, so the gate searches those places too and
 * skips with a warning when no route HTML can be found at all.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const JS_BUDGET_KB = 320;
export const CSS_BUDGET_KB = 95;

export const PRIMARY_HTML_PATH = path.join('.next', 'server', 'app', 'index.html');
export const FALLBACK_HTML_PATHS = [
  path.join('.vercel', 'output', 'static', 'app.html'),
  path.join('.vercel', 'output', 'static', 'app', 'index.html'),
  path.join('.vercel', 'output', 'static', 'index.html'),
  path.join('.next', 'server', 'pages', 'index.html'),
];
const WALK_ROOTS = [
  path.join('.next', 'server', 'app'),
  path.join('.vercel', 'output', 'static'),
];
const WALK_MAX_DEPTH = 4;
const WALK_MAX_ENTRIES = 2000;
const SKIP_DIRS = new Set(['_next', 'node_modules', '.git']);
const HTML_NAMES = new Set(['index.html', 'app.html']);
const SCRIPT_SRC_RE = /<script[^>]+src="[^"]+\.js(?:\?[^"]*)?"/i;

export const SKIP_WARNING =
  'App bundle budget: startup budget gate skipped in this environment because the route HTML is missing after post-processing; GitHub CI enforces it.';

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function readHtmlIfFile(filePath) {
  if (!isFile(filePath)) return null;
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

export function hasAppScriptTags(html) {
  return SCRIPT_SRC_RE.test(html);
}

function walkForRouteHtml(root, startDir) {
  const base = path.join(root, startDir);
  if (!fs.existsSync(base)) return [];
  const matches = [];
  let visited = 0;
  const stack = [{ dir: base, depth: 0 }];
  while (stack.length > 0 && visited < WALK_MAX_ENTRIES) {
    const { dir, depth } = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    const subdirs = [];
    for (const entry of entries) {
      if (visited >= WALK_MAX_ENTRIES) break;
      visited += 1;
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < WALK_MAX_DEPTH && !SKIP_DIRS.has(entry.name)) {
          subdirs.push({ dir: entryPath, depth: depth + 1 });
        }
        continue;
      }
      if (entry.isFile() && HTML_NAMES.has(entry.name)) {
        const html = readHtmlIfFile(entryPath);
        if (html !== null && hasAppScriptTags(html)) {
          matches.push({ filePath: entryPath, depth });
        }
      }
    }
    // Push in reverse so lexical order is kept for DFS.
    for (let i = subdirs.length - 1; i >= 0; i -= 1) stack.push(subdirs[i]);
  }
  // Shallower files are more likely to be the startup route HTML.
  matches.sort((a, b) => a.depth - b.depth || a.filePath.localeCompare(b.filePath));
  return matches.map((match) => match.filePath);
}

export function findRouteHtml(root = process.cwd()) {
  const primary = path.join(root, PRIMARY_HTML_PATH);
  if (isFile(primary)) return primary;
  for (const fallback of FALLBACK_HTML_PATHS) {
    const candidate = path.join(root, fallback);
    if (isFile(candidate)) return candidate;
  }
  for (const rootDir of WALK_ROOTS) {
    for (const candidate of walkForRouteHtml(root, rootDir)) {
      return candidate;
    }
  }
  return null;
}

export function resolveStartupAsset(root, file, htmlPath) {
  const candidates = [];
  if (htmlPath) {
    const htmlRel = path.relative(root, htmlPath);
    const htmlDir = path.dirname(htmlPath);
    const nextCandidates = [path.join(root, '.next', file)];
    const vercelCandidates = [
      path.join(root, '.vercel', 'output', 'static', '_next', file),
      path.join(root, '.vercel', 'output', 'static', file),
    ];
    const htmlDirCandidates = [path.join(htmlDir, file)];
    const htmlInVercel = htmlRel === '.vercel' || htmlRel.startsWith(`.vercel${path.sep}`);
    if (htmlInVercel) {
      candidates.push(...vercelCandidates, ...htmlDirCandidates, ...nextCandidates);
    } else {
      candidates.push(...nextCandidates, ...htmlDirCandidates, ...vercelCandidates);
    }
  } else {
    candidates.push(
      path.join(root, '.next', file),
      path.join(root, '.vercel', 'output', 'static', '_next', file),
      path.join(root, '.vercel', 'output', 'static', file),
    );
  }
  const seen = new Set();
  for (const candidate of candidates) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    if (isFile(candidate)) return candidate;
  }
  return null;
}

export function readStartupAssets(html, root = process.cwd(), htmlPath = null) {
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
    const diskPath = resolveStartupAsset(root, file, htmlPath);
    if (!diskPath) {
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

export function runBudgetGate(options = {}) {
  const root = options.root ?? process.cwd();
  const log = options.log ?? console.log;
  const warn = options.warn ?? console.warn;
  const error = options.error ?? console.error;

  const htmlPath = findRouteHtml(root);
  if (!htmlPath) {
    warn(SKIP_WARNING);
    return { exitCode: 0, skipped: true, htmlPath: null, summary: null, failures: [] };
  }
  const html = fs.readFileSync(htmlPath, 'utf8');
  let assets;
  try {
    assets = readStartupAssets(html, root, htmlPath);
  } catch (err) {
    error(`App bundle budget: ${err instanceof Error ? err.message : String(err)}`);
    return { exitCode: 1, skipped: false, htmlPath, summary: null, failures: [String(err)] };
  }
  const summary = summarize(assets);
  const failures = budgetFailures(summary);
  log(
    `App startup budget: JS ${summary.jsFiles} files ${summary.jsKB.toFixed(1)} KB (limit ${JS_BUDGET_KB} KB), ` +
      `CSS ${summary.cssFiles} files ${summary.cssKB.toFixed(1)} KB (limit ${CSS_BUDGET_KB} KB).`
  );
  if (failures.length > 0) {
    for (const failure of failures) error(`App bundle budget failed: ${failure}`);
    return { exitCode: 1, skipped: false, htmlPath, summary, failures };
  }
  log('App startup budget: pass.');
  return { exitCode: 0, skipped: false, htmlPath, summary, failures };
}

function main() {
  const result = runBudgetGate();
  process.exit(result.exitCode);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main();
}
