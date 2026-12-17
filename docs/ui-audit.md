# Dokkit UI audit

Status: active. Batches 1–4 cover the mobile gear, Preferences, Account and security, Calendar/Connections/Incoming/Feedback/Contact, and Today with its sheets. Later batches add their own routes and controls to this document.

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


## Batch 3 — Calendar, Connections, Incoming, Feedback and Contact

Routes: `/app/calendar`, `/app/connections`, `/app/incoming`, `/app/contact`, `/app/feedback` (redirects to `/app/contact`), `/app/integrations/claude`, `/app/integrations/claude/review/[proposalId]`. Files: `app/calendar/calendar.css`, `app/calendar/page.tsx`, `components/calendar/CalendarViews.tsx`, `components/calendar/CalendarDetail.tsx`, `components/calendar/LayerBar.tsx`, `components/calendar/ClashStrip.tsx`, `app/surfaces.css`, `app/contact/contact.css`, `app/contact/page.tsx`, `components/ConnectionsWorkspace.tsx`, `components/GoogleDriveWorkspaceSettings.tsx`, `components/IncomingWorkspace.tsx`, `components/IncomingAttention.tsx`, `components/ClaudeIntegrationSettings.tsx`, `components/ClaudeProposalReview.tsx`, `app/components.css`.

Checked at 360 × 800, 360 × 640 and 1440 × 900, light and dark. States: default, focus, open detail, hidden and solo calendar layers, move notice, QuickActions and TeamActionSheet, CaptureSheet, calendar error and partial reads, Incoming empty and error, Connections empty, connected and error, Contact default, thread open, error, sent and anonymous, Claude key empty, error and token, Claude review review, blocked, approved, committed, expired and missing, and the `/feedback` redirect.

| Where | Control | Looks like now | Meant to do | Result |
| --- | --- | --- | --- | --- |
| Calendar header and views (`app/calendar/calendar.css`, `components/calendar/LayerBar.tsx`) | Today link, Day / Week / Month, Previous / Go to today / Next | 44px bordered or filled controls; active view has fill plus an inset ring; inactive views sit inside the bordered pill. | Change the calendar period or return to Today. | Fail → Pass (fixed). View buttons were 36px, nav 38px, link 20px; now 44px. Active view no longer depends on fill alone. |
| Calendar layer bar and clash strip (`components/calendar/LayerBar.tsx`, `components/calendar/ClashStrip.tsx`) | Tasks / Meetings / Jobs / External, All on, Solo, View | 44px layer pills and action buttons; disabled All on uses a muted style and `not-allowed`; clash View is 44px. | Show, hide or solo a layer, or open a clash. | Fail → Pass (fixed). Layer pills were 34–36px, actions 32px and clash View 32px; now 44px. Hidden, solo and disabled states stay legible in both themes. |
| Calendar day, week and month drawings (`components/calendar/CalendarViews.tsx`, `app/calendar/calendar.css`) | Day rail, event blocks, markers, date bands, all-day items, week day headers, month dates and chips | Events and bands meet 44px height; day rail and week headers are 44px or taller; markers have 44px hit areas; title wraps instead of clipping; phone month cells keep their existing 44px pseudo hit areas. | Read commitments and open one from the drawing. | Fail → Pass (fixed). Short events, all-day items and week bands were 19–42px; markers were 14–18px; marker titles clipped. Dense desktop month cells stay compact to keep the month grid readable. Week columns scroll inside their own container, not the page. |
| Calendar detail, move notice and sheets (`components/calendar/CalendarDetail.tsx`, `app/calendar/calendar.css`, `components/QuickActions.tsx`, `components/teams/TeamActionSheet.tsx`, `components/CaptureSheet.tsx`, `app/surfaces.css`) | Close details, actions, Undo / Dismiss, QuickActions, Team actions, Capture | Dialog fits inside 360 × 800, 360 × 640 and 1440 × 900; close and actions are 44px; sheet close controls are 44px; reveal buttons in Capture are 44px bordered buttons. | Read details, move a meeting, open quick actions, send work to a team or capture a task. | Fail → Pass (fixed). Detail close was 36px and actions 38px; move buttons 32px; Team actions close shrank to 43px; Capture reveal buttons were 30px and used default browser styling. |
| Incoming (`components/IncomingWorkspace.tsx`, `components/IncomingAttention.tsx`, `app/surfaces.css`, `app/components.css`) | Back to Today, Refresh, proposal checkboxes and labels, attachment links, Approve & add, attention bar | 44px back link with underline, 44px Refresh and Approve buttons, 44px checkbox labels, 44px attachment links, 44px attention bar; blocked proposal labels and checkboxes show muted `not-allowed`. | Review incoming proposals, open attachments or refresh. | Fail → Pass (fixed). Back link was 32px without underline; Refresh was 40px; attachment links were 16–33px; checkbox labels were only 17px tall; blocked labels still showed a pointer. |
| Connections — email intake (`components/ConnectionsWorkspace.tsx`, `app/surfaces.css`) | Create / Save address, Copy address, Rotate address, Save sender rule | Labelled bordered inputs and 44px buttons; Rotate uses danger border, tint and text with confirmation. | Create, copy, rotate or save inbound email settings. | Fail → Pass (fixed). Inputs and buttons were 43px; Rotate was not styled as danger. |
| Connections — Google Drive (`components/GoogleDriveWorkspaceSettings.tsx`, `app/surfaces.css`) | Connect / Connect another account, Disconnect, folder select, Add existing Drive folder, folder tree inputs / Add subfolder / Remove, folder layout, routing rules | Drive sections now use the shared bordered cards with headings, labels, help text and status; controls are 44px; Disconnect, Rotate and folder Remove use danger styling; Remove asks for confirmation. | Connect Drive, choose a folder, edit folder layouts and routing rules. | Fail → Pass (fixed). Drive headings and inputs were unstyled plain text because `.prefs-section` and `.settings-panel` were scoped to Preferences; buttons and tree inputs were 27–40px; Remove had no danger style or confirmation. |
| Connections — notices and Claude link (`components/ConnectionsWorkspace.tsx`, `app/surfaces.css`) | Incoming link, Manage Claude & MCP, notices and errors | Underlined 44px Incoming link; 44px bordered Claude button; status and error messages wrap inside their cards. | Open Incoming or Claude, or read a status message. | Fail → Pass (fixed). Inline Incoming link was 15px; now a 44px hit area. Error state fits inside the screen. |
| Contact (`app/contact/page.tsx`, `app/contact/contact.css`) | Support email, Topic, Name, Email, Message, Send anonymously, Send message | Support email is an underlined 44px link; all inputs have visible labels and borders; checkbox label is 44px; disabled inputs use muted fill/opacity and `not-allowed`; Send is 44px. | Read the support address, send a message or send anonymously. | Fail → Pass (fixed). Support link was 15px; anonymous label was 17px tall; Send was 40px; disabled inputs had no disabled style. |
| Contact — your messages (`app/contact/page.tsx`, `app/contact/contact.css`) | Thread summary, Open / Hide indicator, replies, Reply textarea, Reply, Sign in | Summary is at least 44px with a visible Open/Hide label and rotating chevron; Reply textarea has a visible Reply label; Reply and Sign in are 44px; Sign in is an underlined link. | Open a past thread, read replies and reply, or sign in. | Fail → Pass (fixed). Summary had no open/close indicator or focus ring; Reply textarea had no visible label; Sign in was a bare text button. |
| Claude settings (`components/ClaudeIntegrationSettings.tsx`, `app/surfaces.css`) | Open Incoming, key name, expiry, Create Claude key, token, Copy, Refresh, Revoke / Confirm revoke / Cancel | Open Incoming is an underlined 44px link; inputs, select and buttons are 44px; Revoke is danger-styled and asks for confirmation with a danger Confirm revoke and neutral Cancel. | Open Incoming, create or copy a key, refresh keys or revoke a key. | Fail → Pass (fixed). Open Incoming was 15px; controls were 40–43px; Revoke had no danger style and no confirmation. |
| Claude review (`components/ClaudeProposalReview.tsx`, `app/surfaces.css`) | Proposed items, Approve these exact changes, blocked disabled button, approved / committed / expired states, missing proposal | Items wrap long evidence and warnings; blocked review shows a muted disabled Approve button with `not-allowed`; approved, committed, expired and missing states stay inside the screen. | Review and approve a proposal, or read its state. | Pass after wrapping and disabled checks. Approve is 48px; long text uses `overflow-wrap: anywhere`; all states fit at 360px and 1440px. |

### Rule summary for Batch 3

| Rule | Result | Evidence |
| --- | --- | --- |
| 1. Buttons look like buttons | Pass after fixes | Calendar views, layers, nav, move and detail actions; Incoming Refresh/Approve; Connections and Drive buttons; Claude key buttons. |
| 2. Links look like links, not ordinary actions | Pass after fixes | Today/Back links, support email, Incoming, Open Incoming, attachment links and Sign in are underlined; Drive Remove/Disconnect, Rotate and Revoke are buttons. |
| 3. Danger actions use danger styling and confirm | Pass after fixes | Rotate address, Disconnect, Drive folder Remove (with confirmation) and Claude Revoke (inline Confirm revoke / Cancel) use `--danger` border/tint/text. |
| 4. Toggles show state | Pass | Calendar layer and solo buttons expose `aria-pressed`/`data-on` plus border/fill/inset ring; eye-ready/open states use text and chevrons. |
| 5. Tap targets at least 44 × 44 and inside the screen edge | Pass after fixes | Browser audit found no short target at 360 × 800, 360 × 640 or 1440 × 900 after checkbox labels and pseudo hit areas were counted. Dense desktop month cells keep compact marks; phone month cells use 44px pseudo hit areas. Week columns scroll internally without page overflow. |
| 6. Nothing cut off or outside the screen | Pass after fixes | No page horizontal overflow at any checked size; marker titles wrap; long Drive, Claude and Contact text wraps; dialogs fit inside the viewport. |
| 7. Inputs have visible label and border | Pass after fixes | Calendar, Incoming, Connections, Drive, Contact and Claude fields report labels and borders; Reply textarea now has a visible label. |
| 8. Menus, dropdowns and sheets open inside and have a close route | Pass after fixes | Detail panel, QuickActions, TeamActionSheet and CaptureSheet fit at 360 × 640; close controls are 44px; Escape closes the detail panel. |
| 9. Focus and disabled states are visible | Pass after fixes | Keyboard Tab checks pass on every main route in both themes; disabled All on, blocked proposals, anonymous Contact inputs, Drive tree buttons and blocked Claude approval show muted style and `not-allowed`. |
| 10. No gesture-only action | Pass | Every long-press action has a visible detail button; drag move has Alt + arrow keys and a visible Undo / Dismiss; month cells have date buttons. |
| 11. Selected, active and locked states not by colour alone | Pass after fixes | Active calendar view has fill plus inset ring; active layers use shape/border; open Contact threads show Open/Hide and a chevron; Ready/Pending/Danger states use labels, borders and icons. |

## Batch 4 — Today and its sheets

Routes: `/app` (Today and every sheet, prompt and popup it opens). Files: `app/today.css`, `app/components.css`, `app/surfaces.css`, `components/today/DayDial.tsx`, `components/today/DayDial.css`, `components/today/DayDialLauncher.tsx`, `components/today/TodayInstrument.tsx`, `components/today/TodayHeader.tsx`, `components/today/DailyMobilityPanel.css`, `components/task-detail.css`, `components/CaptureSheet.tsx`, `components/TaskDetailSheet.tsx`, `components/TaskInfo.tsx`, `components/MeetingSheets.tsx`, `components/meetings/MeetingEditSheet.tsx`, `components/JobSheets.tsx`, `components/transitions/TransitionImpactReviewDialog.tsx`, `components/MapView.tsx`, `components/PostStopPrompt.tsx`, `components/SurfaceDatePicker.tsx`.

Checked at 360 × 800, 360 × 640 and 1440 × 900, light and dark. States: Today default and selected day, task action sheet, quick actions, team actions, Task detail with sub-tasks, Day dial live, Committed, Workday left, Room/Over, preview and all six states (available, full, over, clear, outside and ended), Daily mobility, Capture empty, Capture review and discard confirmation, email drop review with missing body and choices, New job, New meeting and Job edit sheets, Meeting edit sheet with transition review, post-stop prompt, duration prompt, Reality Check with partial row, date picker and map handoff.

| Where | Control | Looks like now | Meant to do | Result |
| --- | --- | --- | --- | --- |
| Today page, Day dial and Daily mobility (`app/today.css`, `app/components.css`, `components/today/DayDial.css`, `components/today/DailyMobilityPanel.css`) | Date navigation, close-day, task and meeting rows, dial, mobility actions and order buttons | Bordered or filled 44px controls; links in the hero, next commitment, task identity and facets are underlined with 44px hit areas; active day and selected rows show border and fill, not colour alone. | Read the day, change the date, start a task or meeting, or reorder mobility. | Fail → Pass (fixed). Several actions were 32–42px; hero and dial icon buttons had no visible border; inline links were bare text without a 44px hit area. |
| Day dial ring and handle (`components/today/DayDial.tsx`, `components/today/DayDial.css`, `components/today/DayDialLauncher.tsx`, `components/today/TodayInstrument.tsx`, `components/today/TodayHeader.tsx`) | Ring tap and drag area, slider handle, Close, Back to now, desktop capacity ring button | Read-only ring: the bright arc is committed work and the track is time left. The handle starts at Now (top) and sits in a 44px ring band with a 44px handle. Tap or drag previews a clock time; arrow keys move 5 minutes, Page Up/Down 15 minutes, Home resets and End goes to work end. The desktop Today capacity ring is a bordered button that opens the same sheet. Light and dark use theme colours; reduced motion stops the arc animation. | Preview how much workday time is left at a chosen time without moving work. | Pass. All six states tested: available, full, over, clear, outside (day off) and ended. Preview clamps to the real workday, clears when now passes it, and never moves work. |
| Day dial stat boxes and panels (`components/today/DayDial.tsx`, `components/today/DayDial.css`) | Committed, Workday left, Room / Over by buttons; panel close; task and meeting rows; Add work; Open map; Review Today | Three 44px stat buttons show their values and pressed state. One panel opens under the boxes at a time. Committed lists real tasks, meetings/fixed time and travel, and its task and meeting rows open the existing sheets. Room lists only real open tasks that fit. Add work opens Capture. Over by explains the shortfall and hides Add work. Outside and ended explain that no preview is available. | See what makes up each number and act on real work. | Pass. Every panel and preview audited at 360 × 800, 360 × 640 and 1440 × 900 in light and dark. Focus returns to the stat or trigger when the sheet closes. |
| Task action sheet, Quick actions, Team actions and map handoff (`app/components.css`, `components/MapView.tsx`) | Action rows, close buttons, team choices, Open in Maps / Cancel | 44px bordered rows and buttons; sheet close control is 44px; Cancel is a ghost button and Open uses steel fill. | Choose a task action, run a quick action, notify a team or open a location in Maps. | Fail → Pass (fixed). Actions were below 44px and map handoff buttons used an unrelated strip style. |
| Capture sheet and review (`components/CaptureSheet.tsx`, `app/surfaces.css`, `app/components.css`) | Text area, dictation button, review checkboxes, editable action text, Date / Time fields, Split action, Remove, Discard capture, Apply selected | 44px labelled controls and 44px checkbox label; mic button is bordered and shows its icon in both themes; Split action is a ghost button; Remove and Discard use danger styling and ask with `window.confirm`; Apply stays a full-width primary button. | Type or dictate a day dump, review proposals, split one, remove one after confirmation, discard after confirmation or apply the selected actions. | Fail → Pass (fixed). The review checkbox label was 20px; review fields and buttons were 38–42px; Split/Remove/Discard were bare text; Remove and Discard had no confirmation; the mic button had no base styling and appeared as a blank white square. |
| Reality Check (`app/surfaces.css`, `app/components.css`) | Close, suggested and remaining inputs, Save what happened, Commit close-out, Return without closing | Inputs are 44px with labels and borders; footer buttons are 44px; close is 44px; partial rows show a visible partial state and text. | Record what happened, confirm or change suggestions, or leave without closing. | Fail → Pass (fixed). Inputs were 40–42px; the partial state and remaining controls met touch sizing and wrapping checks. |
| Date picker (`components/SurfaceDatePicker.tsx`) | Jump to date, date chips, All dates, Calendar, Done | Jump input is 44px; date chips are 66px wide and keep the 44px target; All dates and Calendar are 44px underlined links; Done is a filled 44px button. | Move to another day or open the full calendar. | Fail → Pass (fixed). Jump input and text buttons were below 44px and the chips clipped their three-line labels. |
| Email drop review (`app/surfaces.css`, `app/components.css`) | Close, attachment link, suggested job, Task or actions, Meeting, New job / work order | 44px close control; attachment link is underlined with a 44px hit area; choice cards are bordered and wrap long text. | Choose what an inbound email represents before opening its review form. | Fail → Pass (fixed). The attachment link was 16px tall without an underline; choice and evidence text wrapped inside the sheet. |
| New meeting, Meeting edit, New job and Job edit (`components/MeetingSheets.tsx`, `components/meetings/MeetingEditSheet.tsx`, `components/JobSheets.tsx`, `app/components.css`) | Title, Type, Date, Time, Duration, Where, Notes, job name, Site / location, commitment pills, Delete job | Inputs have visible labels, borders and 44px height; context strips in the sheets stack label and value with spacing; commitment pills are underlined 44px links; Delete job uses danger styling and confirms; transition review has a 44px close button, Keep editing ghost and Continue and save primary. | Create or edit a meeting or job, or review the day impact before saving. | Fail → Pass (fixed). Job name labels were hidden; LocationAutocomplete had a visible label that was not associated with the input; meeting date/time/duration labels were missing; the context strip style was missing on Today so label and value ran together; commitment links suppressed underlines and were short; Delete job was bare text; the transition review had no visible close control and its Cancel wording did not match Keep editing. |
| Task detail and sub-tasks (`components/TaskDetailSheet.tsx`, `components/TaskInfo.tsx`, `components/task-detail.css`, `app/components.css`) | Close, Done, Start, Delete task, title, notes, place, later day, sub-task check, edit, tag, delete, add, desktop detail fields | 44px checks, rows, tags, inputs and action buttons; title and notes have labels; Delete task and Delete sub-task use danger styling and ask for confirmation; desktop pane uses the same bordered 44px controls. | Edit a task, tick or edit sub-tasks, or delete a task or sub-task after confirmation. | Fail → Pass (fixed). Sub-task checks and buttons were 23–36px; the sub-task edit control was an unlabeled icon button; Delete task was a danger-coloured text button; Delete sub-task had no confirmation; the notes field had no accessible label; desktop detail fields lost the mobile labels and borders. |
| Post-stop, duration prompt and completion confirmation (`components/PostStopPrompt.tsx`, `components/CaptureSheet.tsx`) | Still going, Done, duration choices, close | Buttons are 44px, bordered or filled; prompts fit inside the viewport; closing keeps the current state. | Keep the timer running, finish it or choose a duration. | Pass after 44px button fixes. Prompt buttons were 40px; dialogs fit at 360 × 640 and 1440 × 900. |

### Rule summary for Batch 4

| Rule | Result | Evidence |
| --- | --- | --- |
| 1. Buttons look like buttons | Pass after fixes | Today, task detail, Capture, review, date picker, email drop, meeting and job sheets and transition review use bordered or filled controls with labels or visible icons. Mic buttons now render as bordered icon buttons. |
| 2. Links look like links, not ordinary actions | Pass after fixes | Today hero, next commitment, task identity and facet links, email attachment and job commitment pills are underlined; Remove, Split, Delete and Cancel actions are buttons. |
| 3. Danger actions use danger styling and confirm | Pass after fixes | Delete task, Delete sub-task, Remove proposed action, Discard capture and Delete job use the shared danger button style and ask for confirmation. |
| 4. Toggles show state | Pass | Checkboxes, day choices, selected date chips, review selection and sub-task checks expose checked/pressed state plus visual shape or border; no toggle relies on colour alone. |
| 5. Tap targets at least 44 × 44 and inside the screen edge | Pass after fixes | Browser audit found no short or off-screen target in any checked Today state or sheet at 360 × 800, 360 × 640 or 1440 × 900. |
| 6. Nothing cut off or outside the screen | Pass after fixes | No page horizontal overflow, clipped text or off-screen dialog found at any checked size; sheet context strips stack label and value; long choice and proposal text wraps. |
| 7. Inputs have visible label and border | Pass after fixes | Today task detail, Capture review, Reality Check, date picker, email drop, meeting edit, new meeting, new job and job edit inputs report a visible label and at least a 1px border. |
| 8. Menus, dropdowns and sheets open inside and have a close route | Pass after fixes | Task, Capture, Reality Check, date picker, email drop, meeting, job, transition review and map dialogs fit inside 360 × 640; every dialog has a visible 44px close or cancel route. |
| 9. Focus and disabled states are visible | Pass after fixes | Browser keyboard checks show a focus outline in both themes; disabled Capture, task detail and disclosure controls use muted styling and blocked cursor. |
| 10. No gesture-only action | Pass | Every action has a visible button or link, including task rows, day dial, mobility ordering, map handoff and sub-task editing. |
| 11. Selected, active and locked states not by colour alone | Pass after fixes | Active date, selected task/meeting, selected review action, completed sub-task, blocked Capture proposals and active Day dial states use borders, fills, checks or text in addition to colour. |

## Batch 6 — Meetings

Route: `/app/meetings/[meetingId]`. Files: `app/meetings/[meetingId]/page.tsx`, `app/meetings/meetings.css`, `components/meetings/MeetingRecordHero.tsx`, `CommitmentFacts.tsx`, `CommitmentOutcomes.tsx`, `CommitmentRecordPanel.tsx`, `CommitmentActionButton.tsx`, `MeetingEditSheet.tsx`, `MeetingNextStep.tsx`, `components/MeetingCaptureDock.tsx`, `components/MeetingObservations.tsx`, `components/MeetingObservationTile.tsx`, `lib/meetings/commitmentDetail.ts`, `lib/meetings/commitmentDetails.ts`, `lib/meetings/nextStep.ts`, `app/api/meetings/[meetingId]/route.ts`, `supabase/migrations/20261223120000_commitment_details.sql`.

Checked at 360 × 800, 360 × 640 and 1440 × 900, light and dark. States: all seven kinds (appointment, meeting, call, inspection, event, booking, other), upcoming, happening now, ended and not closed, done, no-show, tentative, unscheduled and cancelled, Notes failure and success, Copy reference, Log and Edit sheets, More sheets and desktop inspector tabs, and inline delete confirmation.

| Where | Control | Looks like now | Meant to do | Result |
| --- | --- | --- | --- | --- |
| Commitment Brief (`MeetingRecordHero.tsx`, `meetings.css`) | Kind, clock state, title, facts, Next step, Edit | One framed Brief for every kind: kind kicker and clock state chip, title, at most three compact facts, then the next step with its primary and secondary actions. Edit keeps its label on one line. | Tell the owner what this commitment is and the single next step. | Fail → Pass (fixed). Edit wrapped to two lines on 360px; fixed with a non-shrinking button. The phone sticky next-step bar showed while the Brief was visible and sat behind the dock; now it waits until the Brief leaves view and clears the dock, with page bottom padding to match. |
| Kind facts (`CommitmentFacts.tsx`) | Where, Job, Who, Phone, Join link, Booking reference, Provider, Cost, Booking link, Brief, Arrival window, Travel, Access, Agenda, Reference | Each kind shows only its table facts. Links and Copy/Manage people/On this trip actions are 44px. Only `http/https` links render as clickable; phone uses `tel:`. | Read kind facts and take the related action. | Pass. |
| Outcome preview (`CommitmentOutcomes.tsx`) | Notes, decisions and actions preview, Capture, View all outcomes | Phone keeps at most two preview rows and points to View all outcomes; desktop opens the outcomes tab. Capture and edit controls meet 44px. | Preview the outcome and open the full record. | Pass. |
| Phone sheets (`CommitmentRecordPanel.tsx`, `MeetingObservations.tsx`, `MeetingObservationTile.tsx`) | More rows: Notes & media / Call notes / Follow-ups / Connections & files / Free notes / Share & export / Delete commitment; people rows where applicable | Full-height sheets stay inside 360px and 360 × 640; headers and sections wrap; every button, input, chip and speaker chip is at least 44px. Observation delete uses an inline danger confirmation. | Reach every part of the record from the phone. | Fail → Pass (fixed). The speaker chip in the Log sheet was 42px wide; now at least 44px. Free notes keep the failed save error next to the textarea and show Notes saved on success. |
| Desktop navigator and inspector (`page.tsx`, `CommitmentRecordPanel.tsx`) | Navigator section links, inspector tabs, More tab, Edit, delete | Centre column, related conversations navigator and inspector tabs per kind (for example Call notes, Follow-ups, On the call, More when done; On the call, Call notes, Follow-ups, More when upcoming). Tabs keep their kind labels; People is a tab on desktop and a More row on phone when it is not part of the kind facts. | Keep the full record beside the Brief on desktop. | Pass. |
| Edit sheet and API (`MeetingEditSheet.tsx`, `MeetingPATCH route`, `commitmentDetails.ts`) | Title, Type, Status, Date and time, Duration, Related job, Location, kind fields, Save commitment, Cancel | Kind-specific inputs are labelled and 44px; hidden fields stay in the single `meetings.details` object when Type changes. Server validates allowed keys, lengths and link schemes, and keeps the same revision check. | Correct the commitment and save without losing hidden kind facts. | Pass. |
| Capture Log sheet (`MeetingCaptureDock.tsx`) | Capture action, Site / Table, observation kind buttons, textarea, Photo, Voice, Save | Capture opens with the kind preset (Call and Meeting start in Table; others in Site). Site and Table stay inside the full Log sheet; call labels use What was said and Person. | Log what happened with the right preset without leaving the sheet. | Pass. |
| Share, export and delete (`CommitmentRecordPanel.tsx`, `MeetingExport.tsx`, `JobFilesPanel.tsx`) | Export, Job files, Copy, Delete commitment, Delete permanently, Cancel | Share & export keeps Export reachable; connections keeps Job files; Copy shows an inline status; delete uses danger styling and an inline confirmation instead of a browser dialog. | Use existing capabilities and delete safely. | Pass. |
| Meetings list (`app/meetings/page.tsx`) | List rows, sections and register | Unchanged. Existing phone and wide list baselines still match. | Keep the list contract intact. | Pass. |

### Rule summary for Batch 6

| Rule | Result | Evidence |
| --- | --- | --- |
| 1. Buttons look like buttons | Pass after fixes | Brief actions, kind facts actions, sheet actions, copy, capture and Edit use bordered or filled controls at 44px; Edit no longer wraps. |
| 2. Links look like links, not ordinary actions | Pass | Meeting back link and job links are underlined; phone, join, booking and directions links use button styling with link targets where appropriate. |
| 3. Danger actions use danger styling and confirm | Pass | Observation delete and commitment delete use danger styling and inline confirmation; commitment delete requires Delete permanently. |
| 4. Toggles show state | Pass | Segmented capture controls and inspector tabs expose pressed and selected state with fill, border and `aria-pressed` / `aria-selected`; clock states use text labels. |
| 5. Tap targets at least 44 × 44 and inside the screen edge | Pass after fixes | Browser audit found no target under 44px in the main column, phone chrome, sheets or desktop navigator/inspector after the speaker chip was fixed. |
| 6. Nothing cut off or outside the screen | Pass after fixes | No horizontal overflow at 360 × 800, 360 × 640 or 1440 × 900; titles, facts and sheet text wrap; the phone sticky bar clears the dock and the page has bottom clearance. |
| 7. Inputs have visible label and border | Pass | Edit fields, Free notes, capture textarea and kind inputs have visible labels, borders and focus rings. |
| 8. Menus, dropdowns and sheets open inside and have a close route | Pass after fixes | More, record, Log and Edit sheets fit at 360 × 800 and 360 × 640; every sheet has a 44px Close control and Escape closes it. |
| 9. Focus and disabled states are visible | Pass | Focus rings pass on the Brief controls in light and dark; disabled save and busy states use muted styling and correct labels. |
| 10. No gesture-only action | Pass | Every swipe or carousel action has visible Previous / Next buttons; every More row is a button. |
| 11. Selected, active and locked states not by colour alone | Pass | Clock states, tentative and cancelled tags use words; active tabs and segmented controls use shape plus border/fill; links and destructive actions use text labels. |

## Remaining routes

These routes are queued for the later batches. No result is recorded for them yet.

- Batch 2: complete (see above).
- Batch 3: complete (see above).
- Batch 4: complete (see above).
- Batch 5: Jobs.
- Batch 6: complete (see above).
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

Batch 3 is covered by:

- Browser tests in `tests/visual/calendar-connections-incoming.spec.ts` (`calendar-connections-incoming` project): every control checked at 360 × 800, 360 × 640 and 1440 × 900 in light and dark for 44 × 44 size, screen-edge fit, overflow, clipped text, labels, borders, focus indicators, disabled styles, danger styling and confirmations; checks for Calendar layers, move notice, QuickActions, TeamActionSheet, CaptureSheet, error and partial reads, Incoming empty/error, Connections empty/connected/error and Drive cards, Contact thread open/error/sent/anonymous, Claude key empty/error/token/revoke confirmation, Claude review blocked/approved/committed/expired/missing, and the `/feedback` redirect.
- Visual baselines in `tests/visual/__screenshots__/calendar-connections-incoming.spec.ts/`: Calendar day, Calendar detail, Incoming, Connections, Contact thread, Claude settings and Claude review at 360px and 1440px in light and dark (28 images, reviewed at both widths and themes). Existing Calendar and Incoming baselines were updated and reviewed.
- Typecheck, unit tests, production build and repository CI checks.

Batch 4 is covered by:

- Browser tests in `tests/visual/today-capture.spec.ts` (`today-capture` project): every control checked at 360 × 800, 360 × 640 and 1440 × 900 in light and dark for 44 × 44 size, screen-edge fit, overflow, clipped text, labels, borders, focus indicators, disabled styles, danger styling and confirmations; checks for Today, Day dial live, Committed, Workday left, Room/Over and preview panels, all six Day dial states, keyboard and ring-tap preview, desktop ring trigger, Daily mobility, task action sheet, quick actions, team sheet, Task detail with sub-tasks, Capture empty/review/discard confirmation, Reality Check and partial row, date picker, selected day, email drop review with missing body and choices, New job, New meeting, Job edit, Meeting edit, transition review, post-stop prompt, duration prompt and map handoff.
- Focused Day dial tests: `lib/today/__tests__/dayDial.test.ts`, `components/today/__tests__/dayDial.test.tsx`, `todayPhoneLayout.test.ts` and `todayHeaderCompact.test.tsx` cover the state model, copy, keyboard steps, drag, preview, stat panels, real actions and trigger focus return.
- Visual baselines in `tests/visual/__screenshots__/today-capture.spec.ts/`: Today, Task action sheet, Task detail, Capture review, Reality Check, Date picker, Email drop, New meeting and Transition review at 360px and 1440px in light and dark, plus the Day dial live, Committed and preview at 360px and 1440px in light and dark (48 images, reviewed at both widths and themes). Existing Today baselines in `tests/visual/__screenshots__/surfaces.spec.ts/` were updated and reviewed at 360px in light and dark.
- Typecheck, unit tests, production build and repository CI checks.

Batch 6 is covered by:

- Unit, API and component tests: `lib/meetings/commitmentDetail.test.ts`, `commitmentDetails.test.ts`, `nextStep.test.ts`, `app/api/meetings/[meetingId]/__tests__/route.test.ts`, `components/meetings/__tests__/commitmentDetail.test.tsx`, `captureDockPreset.test.tsx`, `meetingsLayer.test.tsx`, plus the existing meeting observation and object suites.
- Browser tests in `tests/visual/meetings-layer.spec.ts` (`meetings-layer` project): 22 tests checking all seven kinds at 360 × 800, 360 × 640 and 1440 × 900 in light and dark for 44 × 44 targets, overflow, sheet fit, focus rings, labels, clock states, tentative/unscheduled/cancelled, capture presets, capability reachability, Notes failure and success, Copy reference, inline delete confirmation, sticky phone next step and desktop tabs; existing phone and wide list checks and baselines remain unchanged.
- Visual baselines in `tests/visual/__screenshots__/meetings-layer.spec.ts/`: 46 new baselines covering seven kinds at phone/wide in light and dark (28), five clock states for Call and Appointment (10) and Log/Edit sheets for Call and Booking in light and dark (8), plus the two unchanged list baselines.
- Migration checks: `node scripts/check-migrations.mjs --static`.
- Typecheck, full build validation, unit tests, production build and repository CI checks.
