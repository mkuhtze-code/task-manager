# Dokkit UI audit

Status: active. Batch 1 covers the mobile gear and the Preferences page. Later batches add their own routes and controls to this document.

## How the audit is done

Each user-facing route is checked from `app/**/page.tsx` and the components it renders. Playwright (the browser test tool) opens the route with fixed test data, lists every visible interactive element, and opens menus, sheets and popups to list their controls.

Every entry records:

- **Where:** route, card or sub-card, overlay, component and file.
- **Looks like now:** label, icon, shape, size and visible state.
- **Meant to do:** the action and the result the user expects.
- **Result:** pass or fail, with the rule number and evidence.

Screens checked for each entry: 360 × 800, 360 × 640, and 1440 × 900, in light and dark themes. States checked where relevant: default, focus, pressed/open, disabled, loading, empty and error.

## Rules

1. A button looks like a button, and its word or icon says what it does.
2. Text links look like links and are not used for ordinary actions.
3. Delete, Remove and Discard use danger styling, are not bare text, and ask for confirmation.
4. Toggles look like toggles and show a clear on and off state, not by colour alone.
5. Tap targets are at least 44 × 44px and do not touch the screen edge.
6. Nothing is cut off or outside the screen.
7. Text inputs have a visible label and border.
8. Menus, dropdowns and sheets open fully inside the screen and have a visible close route.
9. Focus and disabled states are visible.
10. No action depends only on a gesture; a visible control does the same thing.
11. Selected, active and locked states are clear without relying on colour alone.

## Batch 1 — mobile gear

| Where | Looks like now | Meant to do | Result |
| --- | --- | --- | --- |
| Shared mobile gear, bottom-right of every signed-in page (`components/AppChrome.tsx`, `components/instrument/SystemDock.tsx`, `app/shell.css`) | 44px bordered gear button, fixed at the bottom-right. Pages with the bottom dock use the last dock slot; other pages use the same fixed slot. | Open the settings menu from the same screen position on every page. | Pass. One visible gear on Preferences, Account and Today, at the same x/y position. |
| Gear menu on a 360px screen (`components/GearMenu.tsx`) | 248px menu above or below the gear, kept 8px inside every screen edge. | Show Analytics (where relevant), Preferences, Connections, Account, Feedback, Admin (if allowed) and Log out without leaving the screen. | Pass. Position calculation clamps the left, right, top and bottom edges. |
| Old per-page gear placement (`components/AppHeader.tsx`, `components/GearMenu.tsx`, `app/components.css`) | AppHeader and the Patterns header could place a second gear on the left. The shared menu aligned its right edge to the gear and had no left limit. | One gear, one position. | Pass. Extra mobile gears are hidden; the menu no longer aligns past the left edge. |

## Batch 1 — Preferences page

Route: `/preferences`. Files: `app/preferences/page.tsx`, `app/preferences/preferences.css`, `components/SavedPlacesPanel.tsx`, `components/LearnedCapturePanel.tsx`, `components/NextTaskRulesPanel.tsx`.

| Where | Control | Looks like now | Meant to do | Result |
| --- | --- | --- | --- | --- |
| Page header | Done | Filled primary button, 44px high, rounded border and visible label. | Return to Today. | Pass. |
| Page header | Section navigation links | Bordered navigation card; 44px rows on mobile. | Jump to a Preferences section. | Pass for size and label. |
| Appearance card | Light / Dark / System | Segmented buttons; active choice has a filled steel background and border. | Change the theme and save it. | Pass. |
| Work hours card | Start time, end time | Labelled time inputs with borders and 44px height on mobile. | Set the work window. | Pass. |
| Work hours card | Work days | Real toggle buttons in a grid; active days are filled steel, inactive days are outlined; 44px minimum. | Choose working days. | Pass. |
| Work hours card | Usual work location dropdowns | Labelled native select per working day. | Set the default location for that day. | Pass. |
| Work hours card | Save | Bordered button. | Save and apply work hours. | Pass. |
| Home & work card | Home and Work address inputs | Labelled inputs with borders. | Find and confirm base addresses. | Pass. |
| Home & work card | Save | Bordered button. | Save base locations. | Pass. |
| Task order card | Six sort options | Choosing an option marks the active row with a steel border, tint and left bar. | Choose how Today orders tasks. | Pass. |
| End-of-day fit card | Two fit options | Choosing an option marks the active row with a steel border, tint and left bar. | Choose the end-of-day fit rule. | Pass. |
| Meetings — Export defaults | Export type, PDF photo quality | Segmented buttons with a filled active state. | Save export defaults. | Pass. |
| Meetings — Include by default | Participants, Observations, Decisions, Actions, Notes, Photos, Voice notes | Each row is a switch with a track, knob and visible On/Off word. | Include or exclude each item by default. | Pass. |
| Meetings — Transcripts | Write transcripts of voice notes | Switch with track, knob and On/Off word. | Save the transcript default. | Pass. |
| Calendar card | Calendars for Today rows | Each calendar is a switch with a track, knob and On/Off word. | Include or exclude a calendar. | Pass. |
| Calendar card | Connect Microsoft Calendar | Filled primary button. | Start the calendar connection. | Pass. |
| Calendar card | Retry calendar sync | Bordered button. | Retry a failed sync. | Pass. |
| Calendar card | Disconnect calendar | Danger button with danger border and tint, plus a confirmation. | Disconnect the calendar after confirmation. | Pass. |
| Saved places | Add destination | Filled button. | Open the saved-place form. | Pass. |
| Saved places | Edit / Delete on each place | Edit is a bordered button. Delete is a danger button with a trash icon and a confirmation. | Edit a place, or delete it after confirmation. | Pass. |
| Saved places form | Name, type, address, keywords, note, Save destination, Cancel | Labelled fields and bordered buttons; 44px mobile targets. | Save or cancel the place. | Pass. |
| Learned from your corrections | Remove on each rule/time | Danger button with trash icon and a confirmation. | Stop using that learned rule after confirmation. | Pass. |
| Learned work order | Reverse / Remove | Reverse keeps a bordered text action; Remove is a danger button with trash icon and a confirmation. | Reverse or remove an order rule. | Pass. |
| Notifications | Enable notifications, Send test | Primary button and bordered quiet button. | Request permission or send a test. | Pass. |
| Notifications | Default / Silent | Segmented buttons with a filled active state. | Save the notification style. | Pass. |

## Remaining routes

These routes are queued for the later batches. No result is recorded for them yet.

- Batch 2: Account, account billing, change password, teams.
- Batch 3: Calendar, Connections, Incoming, Feedback, Contact.
- Batch 4: Today and Capture.
- Batch 5: Jobs.
- Batch 6: Meetings.
- Batch 7: Travel.
- Batch 8: Analytics, Welcome, reset password, OAuth consent, admin pages, development previews.

## Checks

Batch 1 is covered by:

- Unit tests for menu edge limits and confirm-before-delete/remove.
- Browser tests at 360px for one gear position, an in-screen menu, Done styling, switch state and 44px targets.
- Updated 360/900/1440 light and dark screenshots for affected surfaces.
- Typecheck, full test suite, production build, and the repository CI checks.
