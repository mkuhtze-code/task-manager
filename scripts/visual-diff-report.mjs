/**
 * Summarise Playwright visual failures for a CI log.
 *
 * A pixel ratio tells you a surface moved; it never tells you what moved. For each
 * failed screenshot this compares the expected and actual images pixel by pixel and
 * prints the bounding box of what changed, with the colours on each side. That is
 * usually enough to name the culprit without downloading the report artifact.
 *
 * The `-diff.png` Playwright writes is not usable for this: it paints the whole
 * canvas, so trimming it reports the entire image.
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

/** Per-channel distance below which two pixels are treated as equal. */
const CHANNEL_TOLERANCE = 12;

/** Bounding box of the pixels that differ between two same-sized images. */
function diffBox(expected, actual) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -1;
  let maxY = -1;
  let count = 0;
  const points = [];
  for (let y = 0; y < expected.height && y < actual.height; y += 1) {
    for (let x = 0; x < expected.width && x < actual.width; x += 1) {
      const i = (expected.width * y + x) * 4;
      const delta = Math.max(
        Math.abs(expected.data[i] - actual.data[i]),
        Math.abs(expected.data[i + 1] - actual.data[i + 1]),
        Math.abs(expected.data[i + 2] - actual.data[i + 2]),
      );
      if (delta <= CHANNEL_TOLERANCE) continue;
      count += 1;
      if (points.length < 20000) points.push(i);
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
  if (count === 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, count, points };
}

/** The few colours that cover most of the changed pixels, on one side. */
function dominantColours(png, points, limit = 3) {
  const tally = new Map();
  for (const i of points) {
    const key = `${png.data[i]},${png.data[i + 1]},${png.data[i + 2]}`;
    tally.set(key, (tally.get(key) ?? 0) + 1);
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
  const expectedName = files.find((f) => f.endsWith('-expected.png'));
  const actualName = files.find((f) => f.endsWith('-actual.png'));
  if (!expectedName || !actualName) continue;
  const label = path.basename(dir);
  try {
    const expected = readPng(path.join(dir, expectedName));
    const actual = readPng(path.join(dir, actualName));
    const box = diffBox(expected, actual);
    if (!box) {
      console.log(`${label}: images match within tolerance`);
      continue;
    }
    console.log(
      `${label}: ${box.w}x${box.h}+${box.x}+${box.y} (${box.count} px) | ` +
        `expected ${dominantColours(expected, box.points).join(' ')} | ` +
        `actual ${dominantColours(actual, box.points).join(' ')}`,
    );
    reported += 1;
  } catch (error) {
    console.log(`${label}: could not compare (${error.message})`);
  }
}
console.log(`reported ${reported} diff(s)`);
