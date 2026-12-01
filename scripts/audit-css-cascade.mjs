#!/usr/bin/env node
/**
 * C0 CSS foundation guard.
 *
 * The root cascade is intentionally limited to five owned files. This audit
 * verifies the import contract, token ownership, stylesheet balance and the
 * absence of the retired monolith / transitional layers.
 */
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const layoutPath = path.join(root, "app/layout.tsx");
const layout = fs.readFileSync(layoutPath, "utf8");
const expectedImports = [
  "./tokens.css",
  "./reset/base.css",
  "./shell.css",
  "./components.css",
  "./surfaces.css",
];
const imports = [...layout.matchAll(/import\s+['"]([^'"]+\.css)['"]/g)].map((match) => match[1]);
let failed = false;

function report(label, passed) {
  console.log(`CSS C0: ${passed ? "PASS" : "FAIL"} — ${label}`);
  if (!passed) failed = true;
}

report("root layout imports exactly the five foundation files in order",
  imports.length === expectedImports.length && imports.every((value, index) => value === expectedImports[index]));

const retiredNames = [
  "globals.css",
  "ux-design-tokens.css",
  "instrument-tokens.css",
  "desktop-legacy.css",
  "desktop-phase-2.css",
  "experience-navigation.css",
  "instrument-shell.css",
  "instrument-today.css",
  "surface-system.css",
  "today-header.css",
  "phase-d-motion.css",
  "phase-f-wayfinding.css",
];
report("no retired stylesheet is imported by the root layout",
  retiredNames.every((name) => !imports.some((value) => value.endsWith(name))));
report("globals.css monolith is deleted", !fs.existsSync(path.join(root, "app/globals.css")));
report("desktop-legacy.css is deleted", !fs.existsSync(path.join(root, "app/desktop-legacy.css")));

const foundation = [
  "app/tokens.css",
  "app/reset/base.css",
  "app/shell.css",
  "app/components.css",
  "app/surfaces.css",
];
for (const relativePath of foundation) {
  const absolutePath = path.join(root, relativePath);
  if (!fs.existsSync(absolutePath)) {
    report(`${relativePath} exists`, false);
    continue;
  }
  const source = fs.readFileSync(absolutePath, "utf8");
  let depth = 0;
  let minDepth = 0;
  for (const char of source) {
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      minDepth = Math.min(minDepth, depth);
    }
  }
  report(`${relativePath} has balanced blocks`, depth === 0 && minDepth === 0);
  const importantDeclarations = [...source.matchAll(/([^{}]+)\{([^{}]*)\}/gs)].flatMap(([, selector, body]) => {
    const normalizedSelector = selector.replace(/\s+/g, " ").trim();
    return body.split(";").map((declaration) => {
      const match = declaration.trim().match(/^([a-z-]+):\s*(.*?)\s*!important\s*$/i);
      return match ? { selector: normalizedSelector, property: match[1].toLowerCase(), value: match[2].trim().toLowerCase() } : null;
    }).filter(Boolean);
  });
  const allowedBaseImportant = [
    { selector: "[hidden]", property: "display", value: "none" },
    { selector: "*, *::before, *::after", property: "scroll-behavior", value: "auto" },
    { selector: "*, *::before, *::after", property: "animation-duration", value: "0.01ms" },
    { selector: "*, *::before, *::after", property: "animation-iteration-count", value: "1" },
    { selector: "*, *::before, *::after", property: "transition-duration", value: "0.01ms" },
  ];
  const allowed = relativePath === "app/reset/base.css" ? allowedBaseImportant : [];
  const unreviewed = importantDeclarations.filter((declaration) =>
    !allowed.some((entry) => entry.selector === declaration.selector &&
      entry.property === declaration.property && entry.value === declaration.value));
  report(`${relativePath} has no unreviewed cascade override declarations`, unreviewed.length === 0 &&
    (relativePath !== "app/reset/base.css" || importantDeclarations.length === allowedBaseImportant.length));
}

const tokens = fs.readFileSync(path.join(root, "app/tokens.css"), "utf8");
const requiredTokens = [
  "--paper", "--ink", "--ink-muted", "--line", "--steel",
  "--space-1", "--space-2", "--space-3", "--space-4", "--space-5", "--space-6",
  "--radius-sm", "--radius-md",
  "--z-sheet", "--z-nav", "--z-player",
  "--font-sans",
  "--text-sm", "--text-md", "--text-lg", "--text-title",
];
for (const token of requiredTokens) {
  report(`canonical token ${token} is defined`, tokens.includes(`${token}:`));
}
report("legacy parallel token namespaces are absent from foundation",
  !/--(?:ins|ux|brand|text-primary|text-secondary)-[a-z0-9-]+\s*:|--surface-(?!strong\s*:)[a-z0-9-]+\s*:/i.test(foundation.map((file) => fs.readFileSync(path.join(root, file), "utf8")).join("\n")));

report("shell owns SystemDock and desktop shell structure",
  /\.ins-system-dock\s*\{/.test(fs.readFileSync(path.join(root, "app/shell.css"), "utf8")) &&
  /\.desk-shell\s*\{/.test(fs.readFileSync(path.join(root, "app/shell.css"), "utf8")));
report("components own sheet and form structure",
  /\.sheet-overlay,\s*\.sheet-backdrop/.test(fs.readFileSync(path.join(root, "app/components.css"), "utf8")) &&
  /input,\s*select,\s*textarea/.test(fs.readFileSync(path.join(root, "app/components.css"), "utf8")));
report("surfaces own the four lens instrument containers",
  ["ins-today-instrument", "ins-jm-instrument", "ins-travel-instrument"].every((name) =>
    fs.readFileSync(path.join(root, "app/surfaces.css"), "utf8").includes(name)));

if (failed) process.exit(1);
