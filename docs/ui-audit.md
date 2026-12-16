# Dokkit UI audit

Status: active. Batch 1 covers the mobile gear and the Preferences page. Batch 2 covers Account, account billing, change password and Teams. Later batches add their own routes and controls to this document.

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

## Batch 2 — Account and security

Routes: `/account` (Profile, Teams, Plan & billing, Security, Storage, Data), `/account/billing`, `/account/change-password`, `/teams`, `/teams/[teamId]`. Files: `app/account/page.tsx`, `app/account/billing/page.tsx`, `app/account/change-password/page.tsx`, `app/account/account.css`, `app/teams/page.tsx`, `app/teams/[teamId]/page.tsx`, `app/teams/[teamId]/team.css`, `app/teams/teams-home.css`, `components/teams/TeamHomeView.tsx`, `components/TeamDetailView.tsx`, `components/TeamInvites.tsx`, `components/YourTeams.tsx`, `components/CreateTeamForm.tsx`, `components/InviteMemberForm.tsx`, `app/shell.css`, `app/components.css`, `app/surfaces.css`.

Checked at 360 × 800, 360 × 640 and 1440 × 900, light and dark. States: default, focus, open confirmations and disclosures, disabled inputs and buttons, loading labels, empty Teams, Teams load error, free and paid billing, invoice list, long account email and long member names.

| Where | Control | Looks like now | Meant to do | Result |
| --- | --- | --- | --- | --- |
| Shared AppHeader on Account, Billing, Change password and Team detail (`app/shell.css`) | Done | Shared filled primary button with border, 44 × 44 minimum. | Return to the parent page. | Fail → Pass (fixed). Was a plain 40px text link on Account, Teams home and Team detail; now the shared filled button, 44px, border and contrast in both themes. |
| Account section navigation (`app/surfaces.css`) | Profile, Teams, Plan & billing, Security, Storage, Data | Horizontally scrollable row of 44px bordered tabs; active tab has a steel fill, border and inset left bar. | Open an Account section and show the current one. | Fail → Pass (fixed). Was 37px mobile and 42px desktop; now 44px on all widths, scrolls when wider than the phone, and keeps an active shape plus `aria-current`. |
| Account profile (`app/account/account.css`) | Account hero and profile details | Wrapping email heading and readable cards; no horizontal overflow. | Read the signed-in email, plan and member details. | Fail → Pass (fixed). Long email used ellipsis/nowrap; now wraps with `overflow-wrap: anywhere` and stays inside the screen. |
| Account Data — Support (`app/account/account.css`) | `support@dokkit.space`, Privacy, Terms | Underlined inline links with a 44px touch area without changing text flow. | Open email or public site pages. | Fail → Pass (fixed). Links were 15px high; now 44px hit areas with 44px minimum width, no overlap or overflow. |
| Account Data — Delete account (`app/account/page.tsx`, `app/account/account.css`, `app/components.css`) | Delete account…, Type DELETE input, Delete permanently, Cancel | Bordered danger trigger and confirmation; input has label and border; Cancel is a neutral bordered button. | Ask for typed confirmation, delete only after confirmation, or cancel. | Fail → Pass (fixed). Danger classes had no styling and Cancel looked like a text link; now shared danger button border/tint/text with `--danger`, 44px controls, and neutral Cancel. |
| Account Teams section (`components/YourTeams.tsx`, `components/CreateTeamForm.tsx`, `app/account/account.css`) | Team row link, invite Decline / Confirm decline / Keep invite, Accept, Create team | 44px bordered rows; Decline is neutral bordered; confirmation text turns danger with border/tint; form fields are labelled and 44px. | Open a team, respond to an invitation, or create a team. | Fail → Pass (fixed). Team link was 37.9px; Decline 36px and Accept 40px; input 43px; long names clipped. Now 44px targets, wrapping names, visible labels/borders and theme-aware danger confirmation. |
| Account Billing — plan cards (`app/account/billing/page.tsx`, `app/surfaces.css`) | Manage billing, Upgrade to Dokkit, Update payment method | Bordered buttons; Update payment method now uses the same `.account-actions` row and fits its label. | Open Stripe billing or upgrade. | Fail → Pass (fixed). Update payment method was a `.btn-text` text link; now a 44px bordered ghost button. |
| Account Billing — free plan (`app/account/billing/page.tsx`, `app/surfaces.css`) | Highlighted feature, Learn more on dokkit.space | Highlighted feature row has a 3px left accent bar plus existing tint; Learn more is an underlined link with 44px hit area. | Show why the free plan stopped and link to details. | Fail → Pass (fixed). Highlight relied on colour alone; now has a left bar. Learn more was 15px high; now 44px touch area without overflow. |
| Account Billing — invoices (`app/account/billing/page.tsx`, `app/account/account.css`) | View invoice | Underlined 44px link. | Open the invoice PDF. | Fail → Pass (fixed). Was below target height; now 44px hit area and visibly underlined. |
| Change password (`app/account/change-password/page.tsx`, `app/account/account.css`) | Current password, New password, Confirm password, Update Password | Labelled bordered inputs, 44px high; filled primary button; disabled inputs use muted tint, reduced opacity and blocked cursor; focus ring visible. | Validate and update the password. | Fail → Pass (fixed). Inputs were 43px and disabled inputs looked active; now 44px, explicit disabled style and visible focus ring. Error alert stays inside the card. |
| Teams home (`components/teams/TeamHomeView.tsx`, `app/teams/teams-home.css`) | Done, Setup and invites, fold summaries, Report back, file/status/note inputs, empty Setup link, Try again | 44px filled Done; underlined 44px text links; fold rows show a chevron that rotates when open; member form controls and file input 44px; disabled controls muted. | Review team dashboard, open work details or report back. | Fail → Pass (fixed). Setup link was 18px, member buttons/inputs 42px, file input 40px; fold summaries hid their marker; no explicit focus style. Now 44px targets, visible rotating chevron, focus outline and disabled input style. |
| Team detail (`components/TeamDetailView.tsx`, `components/TeamInvites.tsx`, `components/InviteMemberForm.tsx`, `app/teams/[teamId]/team.css`) | Open Teams tab, Remove, Make admin, Confirm remove, email, role, Send invite, Resend, Cancel invite | 44px controls on all widths; Remove and Cancel invite use danger border/tint/text; pending and confirm buttons stack safely; fields labelled with borders and disabled style. | Manage members and invites, with confirmation before removal or cancellation. | Fail → Pass (fixed). Open Teams tab was 15px; desktop team actions 30px and inputs/Send invite 38px; danger actions were bare text; names/emails clipped. Now 44px targets, shared danger style, wrapping text and visible focus/disabled states. |

### Rule summary for Batch 2

| Rule | Result | Evidence |
| --- | --- | --- |
| 1. Buttons look like buttons | Pass after fixes | Same-size/height bordered or filled controls for Done, Delete, invite, billing, team and form actions. |
| 2. Links look like links, not ordinary actions | Pass after fixes | Inline `support@dokkit.space`, Privacy, Terms, Back to account, Setup and learn-more links stay underlined; Update payment method and Cancel are now buttons. |
| 3. Danger actions use danger styling and confirm | Pass after fixes | Delete account, Remove Jamie, Cancel invite and Decline confirmation use `--danger` border/tint/text and ask before acting. |
| 4. Toggles show state | Pass (no toggles in this area) | No toggle controls on these routes. |
| 5. Tap targets at least 44 × 44 and inside the screen edge | Pass after fixes | Browser audit found no target under 44 × 44; account navigation scrolls internally without page overflow. |
| 6. Nothing cut off or outside the screen | Pass after fixes | No horizontal page overflow at 360 × 800, 360 × 640 or 1440 × 900; long email and names wrap; no clipped text found. |
| 7. Inputs have visible label and border | Pass after fixes | Account, password, create-team, invite and member inputs report a label and at least a 1px border in the browser checks. |
| 8. Menus, dropdowns and sheets open inside and have a close route | Pass (no new menus in this area) | Existing native selects fit inside the screen; confirmations have Cancel/Keep invite; team members use inline confirmations. |
| 9. Focus and disabled states are visible | Pass after fixes | Keyboard Tab checks show an outline or focus ring in both themes; disabled inputs use muted tint, reduced opacity and `not-allowed`; team detail/portal focus rules added. |
| 10. No gesture-only action | Pass | All actions have a visible button or link. |
| 11. Active/selected/locked state not by colour alone | Pass after fixes | Account active tab has fill plus border and inset bar; open team folds show a rotated chevron; billing highlight has a left bar; disabled controls show opacity and cursor. |

## Remaining routes

These routes are queued for the later batches. No result is recorded for them yet.

- Batch 2: complete (see above).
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

Batch 2 is covered by:

- Browser tests in `tests/visual/account-security.spec.ts` (`account-security` project): every control checked at 360 × 800, 360 × 640 and 1440 × 900 in light and dark for 44 × 44 size, screen-edge fit, overflow, clipped text, labels, borders, focus indicators and disabled styles; checks for Done styling, danger styling and confirmations, active Account tab, fold chevron/open state, billing highlight and invoices, free/paid billing, empty/error Teams states and long email wrapping.
- Visual baselines in `tests/visual/__screenshots__/account-security.spec.ts/`: Account profile, Account delete confirmation, Billing portal, Change password, Teams home and Team detail at 360px and 1440px in light and dark (24 images, reviewed at both widths and themes).
- Typecheck, unit tests, production build and repository CI checks.
