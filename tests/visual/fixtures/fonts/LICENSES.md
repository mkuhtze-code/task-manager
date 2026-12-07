# Vendored font licences

These `.woff2` files are byte-identical copies of what the app requests from Google
Fonts, kept here so the visual baselines do not depend on a CDN being reachable. They
are unmodified and are served only to the test browser — the application itself still
loads its fonts normally.

All three families are under the SIL Open Font License 1.1. The full licence text,
including each project's own copyright line, is next to the files it covers:

| Family | Files | Licence |
| --- | --- | --- |
| Inter | `*.woff2` served for `Inter` | [OFL-Inter.txt](OFL-Inter.txt) — Copyright 2020 The Inter Project Authors |
| JetBrains Mono | `*.woff2` served for `JetBrains Mono` | [OFL-JetBrainsMono.txt](OFL-JetBrainsMono.txt) — Copyright 2020 The JetBrains Mono Project Authors |
| Space Mono | `*.woff2` served for `Space Mono` | [OFL-SpaceMono.txt](OFL-SpaceMono.txt) — Copyright 2016 The Space Mono Project Authors |

`fonts.css` is the stylesheet Google Fonts returns for the app's own `<link>`, with
only the `@font-face` `src` URLs rewritten to local paths. That rewrite is the "modified
version" the OFL permits, provided the fonts keep their names and stay under the OFL —
both true here. Do not rename the files or subset them without re-reading the licence.

If a family is updated, take the matching `OFL.txt` from the same Google Fonts release
as the `.woff2` files and replace the notice here; the copyright line, not the slug in
this table, is what the licence requires you to keep.
