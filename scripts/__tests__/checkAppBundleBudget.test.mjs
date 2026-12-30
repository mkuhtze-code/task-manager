import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  findRouteHtml,
  readStartupAssets,
  resolveStartupAsset,
  runBudgetGate,
  SKIP_WARNING,
  summarize,
} from '../check-app-bundle-budget.mjs';

const tempRoots = [];

function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dokkit-budget-'));
  tempRoots.push(root);
  return root;
}

function write(root, relativePath, content) {
  const full = path.join(root, relativePath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

const HTML = [
  '<!doctype html><html><head>',
  '<link rel="stylesheet" href="/app/_next/static/css/app.css">',
  '<script src="/app/_next/static/chunks/main.js"></script>',
  '</head><body></body></html>',
].join('');

afterEach(() => {
  for (const root of tempRoots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('app bundle budget route HTML search', () => {
  it('prefers .next/server/app/index.html when it exists', () => {
    const root = makeRoot();
    const primary = write(root, '.next/server/app/index.html', HTML);
    write(root, '.vercel/output/static/app.html', HTML);

    expect(findRouteHtml(root)).toBe(primary);
  });

  it('falls back to .vercel/output/static/app.html on Vercel', () => {
    const root = makeRoot();
    const vercelHtml = write(root, '.vercel/output/static/app.html', HTML);

    expect(findRouteHtml(root)).toBe(vercelHtml);
  });

  it('finds the startup HTML in a nested walk when listed paths are absent', () => {
    const root = makeRoot();
    write(root, '.vercel/output/static/chunks/index.html', '<html><body>not the app</body></html>');
    const nested = write(root, '.vercel/output/static/app/server/index.html', HTML);

    expect(findRouteHtml(root)).toBe(nested);
  });

  it('resolves startup assets against the matching output tree', () => {
    const root = makeRoot();
    const vercelHtml = write(root, '.vercel/output/static/app.html', HTML);
    const js = write(root, '.vercel/output/static/_next/static/chunks/main.js', 'console.log("app");');
    const css = write(root, '.vercel/output/static/_next/static/css/app.css', 'body{color:black}');

    expect(resolveStartupAsset(root, 'static/chunks/main.js', vercelHtml)).toBe(js);
    expect(resolveStartupAsset(root, 'static/css/app.css', vercelHtml)).toBe(css);

    const assets = readStartupAssets(HTML, root, vercelHtml);
    expect(assets.map((asset) => asset.file)).toEqual(['static/css/app.css', 'static/chunks/main.js']);
    expect(assets.map((asset) => asset.kind)).toEqual(['css', 'js']);
    expect(summarize(assets).jsFiles).toBe(1);
    expect(summarize(assets).cssFiles).toBe(1);
  });

  it('skips with one warning and exit 0 when no route HTML is found', () => {
    const root = makeRoot();
    write(root, '.next/server/app/index.html', '');
    fs.rmSync(path.join(root, '.next/server/app/index.html'));
    const warnings = [];
    const logs = [];

    const result = runBudgetGate({
      root,
      log: (line) => logs.push(line),
      warn: (line) => warnings.push(line),
      error: () => {},
    });

    expect(result.exitCode).toBe(0);
    expect(result.skipped).toBe(true);
    expect(warnings).toEqual([SKIP_WARNING]);
    expect(SKIP_WARNING).toContain('startup budget gate skipped');
    expect(SKIP_WARNING).toContain('GitHub CI enforces it');
    expect(logs).toEqual([]);
  });

  it('still passes the budget when the Vercel fallback HTML is used', () => {
    const root = makeRoot();
    write(root, '.vercel/output/static/app.html', HTML);
    write(root, '.vercel/output/static/_next/static/chunks/main.js', 'console.log("app");');
    write(root, '.vercel/output/static/_next/static/css/app.css', 'body{color:black}');
    const logs = [];

    const result = runBudgetGate({
      root,
      log: (line) => logs.push(line),
      warn: () => {},
      error: () => {},
    });

    expect(result.exitCode).toBe(0);
    expect(result.skipped).toBe(false);
    expect(logs.some((line) => line.includes('App startup budget: pass.'))).toBe(true);
  });
});
