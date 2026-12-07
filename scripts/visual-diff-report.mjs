/**
 * Summarise Playwright visual failures for a CI log.
 *
 * A pixel ratio tells you a surface moved; it never tells you what moved. For each
 * failed screenshot this prints the bounding box of the changed pixels and the
 * dominant colour on each side, which is usually enough to name the culprit without
 * downloading the report artifact.
 *
 * Usage: node scripts/visual-diff-report.mjs test-results
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'playwright-core/lib/utilsBundle';

const root = process.argv[2] ?? 'test-results';

function readPng(file) {
  return PNG.sync.read(fs.readFileSync(file));
}

/** Bounding box of every non-transparent pixel in a Playwright diff image. */
function diffBox(png) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  for (let y = 0; y < png.height; y += 1) {
    for (let x = 0; x < png.width; x += 1) {
      const alpha = png.data[(png.width * y + x) * 4 + 3];
      if (alpha === 0) continue;
      count += 1;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count === 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, count };
}

/** The few colours that cover most of a region, so a shift is visible at a glance. */
function dominantColours(png, box, limit = 3) {
  const tally = new Map();
  for (let y = box.y; y < box.y + box.h; y += 1) {
    for (let x = box.x; x < box.x + box.w; x += 1) {
      const i = (png.width * y + x) * 4;
      const key = `${png.data[i]},${png.data[i + 1]},${png.data[i + 2]}`;
      tally.set(key, (tally.get(key) ?? 0) + 1);
    }
  }
  return [...tally.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([rgb, n]) => `rgb(${rgb})x${n}`);
}

function dirs(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(dir, entry.name));
}

let reported = 0;
for (const dir of dirs(root)) {
  const files = fs.readdirSync(dir);
  const diffName = files.find((f) => f.endsWith('-diff.png'));
  if (!diffName) continue;
  const actualName = files.find((f) => f.endsWith('-actual.png'));
  const label = path.basename(dir);
  try {
    const box = diffBox(readPng(path.join(dir, diffName)));
    if (!box) {
      console.log(`${label}: diff image has no marked pixels`);
      continue;
    }
    const parts = [`${label}: ${box.w}x${box.h}+${box.x}+${box.y}`];
    if (actualName) {
      const actual = readPng(path.join(dir, actualName));
      parts.push(`actual ${dominantColours(actual, box).join(' ')}`);
    }
    console.log(parts.join(' | '));
    reported += 1;
  } catch (error) {
    console.log(`${label}: could not read diff (${error.message})`);
  }
}
console.log(`reported ${reported} diff(s)`);
