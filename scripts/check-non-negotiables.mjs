#!/usr/bin/env node
/**
 * Lightweight guard for high-risk user-facing copy.
 * Scans app/, components/, and lib/ source; ignores comments and test files.
 * This is a copy guard only, not a proof of mutation-authority correctness.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const roots = ['app', 'components', 'lib'];
const extensions = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs']);
const patterns = [
  ['guilt language', /\b(?:you(?:'|’)re|you are) behind\b/gi],
  ['guilt language', /\byou failed\b/gi],
  ['productivity score', /\bproductivity\s+score\b/gi],
  ['gamification', /\bstreaks?\b/gi],
  ['gamification', /\bleaderboards?\b/gi],
  ['celebration theatre', /\bcongratulat(?:e|es|ed|ing|ions?)\b/gi],
  ['celebration theatre', /\bconfetti\b/gi],
  ['first-person product voice', /\bI(?:['’]ve| have)\s+(?:scheduled|moved|optimised|optimized|created|saved|synced|completed|decided)\b/gi],
  ['soliciting agent voice', /\bWould you like me\b/gi],
  ['agent persona', /\bAI assistant\b/gi],
  ['agent persona', /\bcopilot\b/gi],
];

function removeComments(source) {
  // Preserve quoted strings while stripping JS/TS comments.
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (s) => '\n'.repeat((s.match(/\n/g) || []).length))
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')
    .replace(/<!--([\s\S]*?)-->/g, '');
}

async function walk(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch { return []; }
  const files = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next', '__tests__', '__mocks__', 'fixtures'].includes(entry.name)) continue;
      files.push(...await walk(full));
    } else if (extensions.has(path.extname(entry.name)) && !/(?:\.test|\.spec)\.[^.]+$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const violations = [];
for (const root of roots) {
  for (const file of await walk(root)) {
    const raw = await readFile(file, 'utf8');
    const source = removeComments(raw);
    for (const [category, pattern] of patterns) {
      pattern.lastIndex = 0;
      for (const match of source.matchAll(pattern)) {
        const line = source.slice(0, match.index).split('\n').length;
        violations.push({ file, line, category, match: match[0] });
      }
    }
  }
}

if (violations.length) {
  console.error('Non-negotiables copy guard found possible user-facing violations:');
  for (const item of violations) {
    console.error(`- ${item.file}:${item.line} [${item.category}] “${item.match}”`);
  }
  console.error('\nUse neutral, impersonal copy or add a narrowly scoped, documented exception.');
  process.exitCode = 1;
} else {
  console.log('Non-negotiables copy guard passed.');
}

// Design-token guard: every var(--token) without a fallback must resolve to a
// definition in a shipped stylesheet. A missing token silently drops its whole
// declaration, which is how error colours and raised surfaces went missing.
const cssFiles = [];
async function walkCss(dir) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); }
  catch { return; }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', '.next'].includes(entry.name)) continue;
      await walkCss(full);
    } else if (path.extname(entry.name) === '.css') {
      cssFiles.push(full);
    }
  }
}
for (const root of ['app', 'components']) await walkCss(root);

const cssSources = new Map();
for (const file of cssFiles) {
  const raw = await readFile(file, 'utf8');
  // Strip block comments but keep line numbers stable.
  cssSources.set(file, raw.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, '')));
}
const definedTokens = new Set();
for (const text of cssSources.values()) {
  for (const match of text.matchAll(/(--[a-zA-Z0-9-]+)\s*:/g)) definedTokens.add(match[1]);
}
const unresolved = [];
for (const [file, text] of cssSources) {
  text.split('\n').forEach((line, index) => {
    for (const match of line.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)\s*(,)?/g)) {
      const [, token, fallback] = match;
      if (fallback || definedTokens.has(token)) continue;
      unresolved.push({ file, line: index + 1, token });
    }
  });
}

if (unresolved.length) {
  console.error('CSS token guard found undefined custom properties:');
  for (const item of unresolved) console.error(`- ${item.file}:${item.line} ${item.token}`);
  console.error('\nDefine the token in app/tokens.css (including a dark-theme value) or give the use a fallback.');
  process.exitCode = 1;
} else {
  console.log('CSS token guard passed.');
}
