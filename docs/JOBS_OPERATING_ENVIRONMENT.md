# Jobs operating environment — structural architecture

**Status:** Structural design authority for the Jobs rebuild  
**Baseline:** `main` at `430dbc6701a1de3d59e9585199eb8b6eedf802b5`  
**Scope:** Jobs register and canonical Job workspace, using existing domain records and mutation paths.  
**Explicitly out of scope:** Visual polish, motion design, new scoring systems, new database entities, new AI services, changes to Today capacity mathematics, or a Jobs-only copy of task/meeting/travel records.

## 1. Product decision

Jobs is the durable work-context lens of Dokkit. It answers:

1. What work exists across my jobs?
2. Which jobs need attention, and why?
3. What is happening on a particular job?
4. What work, conversations, site activity and evidence belong to it?
5. What is the next useful action?
6. How does this job connect to my day?

A Job is not a project-management mini-app and not merely a folder of tasks. It is the canonical context that brings together existing work and evidence across time.

The Job remains a lightweight domain object. Its status, progress, urgency and remaining work are derived from its canonical related records; do not add persisted duplicate status or progress fields. The existing `Job` type explicitly defines this boundary.

**Governing rule:** one canonical record, many contextual views. Jobs may expose a task, meeting, observation, file or travel activity, but must never create a parallel copy to make the Job screen convenient.

## 2. Repository findings — current state, not target

The current implementation has useful capabilities but they are distributed across a register page, a large Job detail route and independently loading panels.

### Jobs register (`app/jobs/page.tsx`)
- Loads user-owned jobs and related tasks, job media, meetings, meeting observations and travel activities.
- Derives task progress and evidence counts in the page.
- Provides open/done/all filters, date filtering, text search, create flow and Job cards.
- Card summaries show status, next task, completion, today's task count and evidence counts.
- It does not yet provide a first-class work portfolio model, explicit workload/attention reasoning, or a coherent interaction model for organising work between jobs.
- Register query orchestration, derived domain facts and presentation are coupled in one route.

### Job workspace (`app/jobs/[jobId]/page.tsx`)
- Loads the canonical Job, sibling Jobs, its tasks, linked meetings, completed-task history, surface events and entity aliases.
- Loads subtasks after the task query.
- Owns task create/edit/complete/start/stop/delete, task-to-job movement, Capture, Job edit/delete and task detail.
- Renders evidence through `JobObservationsPanel` and `JobFilesPanel`, site activity through `JobSiteDays`, and linked meetings as separate sections.
- Desktop shows multiple sections simultaneously; mobile splits them into Tasks / Evidence / More tabs.
- The route contains a large amount of domain mutation and presentation code, while panels independently query their own related data.
- The source comment still describes the Job detail page as a lens over the same Tasks Today shows. That is too narrow for the target.

### Existing related-record owners
- Tasks remain canonical task records and retain their scheduling/time semantics when assigned to a Job.
- Meetings remain canonical meeting records. Observations belong to meetings; the Job surfaces them through its linked meetings.
- Job media/files are attached through the existing Job media/file capability.
- Travel site activity is represented by activities linked to a Job and trip day; it must navigate back to the canonical Travel object.
- Historical completed tasks inform existing duration/task intelligence; history is not a new Job activity feed.
- Existing Today, Meetings and Travel routes remain the owners of their respective primary workflows.

### Interaction findings
- The Jobs register currently uses navigational Job cards; there is no Job-register drag/drop system to refine.
- Today has a native desktop HTML drag/drop implementation for moving tasks between day periods. It uses browser drag events, stateful hover targets and a placeholder. It is a reference for existing semantics, not a suitable interaction engine to copy blindly.
- Job task assignment/movement exists in the Job detail route and task detail sheet. Its persistence and ownership guards need a deliberate audit before any new bulk or drag interaction is built.
- A Job move must not change a task's date, time, duration, completion state or Today placement. Job is context, not a scheduling constraint.

### Known structural weaknesses to resolve
1. Register data derivation and presentation are coupled to the route.
2. Job detail owns too many unrelated responsibilities and contains inline layout/style logic.
3. The desktop and mobile information architectures are materially different rather than responsive expressions of one hierarchy.
4. Evidence, meeting observations, files and site days load through separate panels, creating fragmented loading/error/empty-state behaviour.
5. The Job does not yet have one coherent, chronological account of its work and related events.
6. Cross-surface relationships exist but are not consistently surfaced as first-class context.
7. Some related loaders suppress errors or collapse them into empty states; this must not misrepresent missing data as no data.
8. There is no complete, tested move/assignment interaction contract for organising tasks across Jobs.

## 3. Canonical information architecture

The Jobs experience has two levels: **Portfolio** and **Job workspace**. Both use the same object and context grammar.

### 3.1 Portfolio — `/jobs`

The portfolio is an operational overview, not a gallery of independent cards.

**A. Portfolio identity**
- Jobs title and concise purpose.
- One primary action: New job.
- Compact, truthful summary of the register.
- No invented health score, AI score, arbitrary ranking or decorative KPI dashboard.

**B. Work outlook**
- A derived view of what needs attention, grounded in actual task and meeting dates/status.
- Distinguish: active work, work scheduled ahead, unstarted jobs, and completed jobs.
- Surface reasons, not opaque severity: overdue task, work due today, upcoming linked meeting, no next action, or no activity where the underlying data supports it.
- Do not label a job blocked, at risk or delayed unless a deterministic rule and source data justify that statement.
- Users must be able to understand why an item appears in a group.

**C. Job register**
- A consistent, scannable row/object representation with job identity, client/place context, derived state, next meaningful action and connected-record indicators.
- The register must support search and useful filters without losing the portfolio's primary hierarchy.
- Completed work remains discoverable but does not compete with active work.
- A Job with no tasks is an unstarted job, not a completed job and not a broken/empty card.
- Date filters must state what they filter and include the existing Job scheduled date and relevant task dates without conflating them.

**D. Organising work**
- Task-to-Job assignment and movement is an explicit action.
- A user can move a task between Jobs or detach it without changing its time placement.
- Bulk or drag interactions are not introduced until the same operation is reliable through a clear, accessible non-drag action.
- The register must never imply that dragging a Job card changes task ownership or scheduling unless that operation is explicitly implemented and confirmed.

### 3.2 Canonical Job workspace — `/jobs/[jobId]`

The workspace is the complete context for one real-world job. Its hierarchy is:

**A. Job identity and controls**
- Job name is the dominant identity.
- Client, site/location and scheduled date are contextual metadata, not competing headings.
- Clear current derived state: unstarted, active or complete, with the reason/evidence available.
- One primary action appropriate to state (normally Add task while work remains; no competing primary actions).
- Edit, delete and other secondary operations remain in predictable tools.
- Job switching and return to Jobs preserve context and do not become a second navigation system.

**B. Work plan**
- Canonical tasks are the primary operational content.
- Grouping and ordering must explain temporal/work state, not create a separate Job calendar.
- Task detail, subtasks, duration, completion and scheduling use the same canonical task interactions as Today.
- Completed work remains accessible without overwhelming current work.
- A task's Job relationship is visible and editable, but its scheduling remains owned by the existing time/task model.

**C. Activity and chronology**
- One coherent chronological account of relevant Job events, built from existing records only.
- Include, where present: task creation/completion and meaningful task changes, linked meetings, meeting observations, job media/files and linked Travel/site activity.
- Every entry identifies its source object and opens that canonical object.
- Do not manufacture events from derived counts or infer events that are not persisted.
- If a source has no reliable event timestamp, show it in its appropriate contextual section rather than inventing chronology.
- Activity must be filterable or progressively disclosed if volume makes the default view noisy.

**D. Meetings and people**
- Show linked meetings with date/time and clear past/upcoming state.
- Meeting observations remain owned by their meeting and retain their media and capture timestamps.
- Opening a meeting or observation navigates to the canonical meeting/observation context.
- Do not create Job-specific copies of meeting notes, attendees, decisions or actions.

**E. Site and travel context**
- Show linked work-site activity and site days with date, stop/presence context and trip identity.
- Open the canonical Trip/Travel detail.
- Do not duplicate route planning, stop editing or travel-time calculations inside Jobs.
- Preserve the relationship to Today and the day on which the movement occurs.

**F. Evidence and files**
- Provide one discoverable evidence area for Job media/files and meeting observations.
- Distinguish direct Job files/media from meeting-owned observations.
- Preserve upload, capture, preview, export, ownership and storage semantics.
- Organise evidence by source/date/type where useful; do not make folders or categories that imply a new storage model.
- Empty, loading and failed states must be distinct.

**G. Contextual connections**
- Show meaningful links to Today/time, Meetings and Travel where the relationship exists.
- These are contextual links to canonical records, not duplicate embedded mini-apps.
- Returning to the originating surface should restore its relevant date, filter, search and open-object state where supported.

### 3.3 Responsive hierarchy

Mobile and desktop use the same information architecture.

- Mobile may use progressive disclosure and focused section navigation to manage space.
- Desktop may place work and supporting context side by side.
- Neither platform may hide a core capability simply because it is in a different tab.
- Section order, labels, state semantics and object identity remain consistent.
- The active task/object and its primary action must remain visible and unobscured.
- Mobile is not a reduced desktop with arbitrary tabs; desktop is not a separate dashboard.

## 4. Domain ownership and relationship map

| Information | Canonical owner | Job workspace responsibility |
|---|---|---|
| Job identity, client, location, scheduled date | `jobs` / `Job` | Display and edit through existing owner-scoped Job operations |
| Task text, status, estimate, actual time, subtasks, due/surface dates | `tasks` / task domain | Display and invoke canonical task actions; never duplicate task state |
| Meeting time, title, people, decisions and actions | `meetings` / meeting domain | Show linked meeting context and open canonical Meeting |
| Meeting observations and attached media | `meeting_observations`, `meeting_media` | Surface as meeting-owned evidence, retaining source identity |
| Direct Job media and files | Existing Job media/file implementation | Display, capture, upload and open through existing storage/authorization paths |
| Site presence and work-stop activity | `activities`, `trip_days`, `trips` | Show Job-linked site history and navigate to canonical Trip |
| Duration/task intelligence | Existing history and thinking modules | Use only as advisory/derived context; never invent persisted Job facts |
| Day placement and capacity | Today/task/day model | Link to the relevant day/task; do not recompute or override capacity |

No new table, duplicated event store, Job status column, Job health score, or new AI dependency is authorised by this architecture. If an implementation genuinely requires new persistence, stop and produce a separate data-contract proposal with migration, RLS, backfill and rollback analysis.

## 5. Core workflows and invariants

### Create a Job
- Create through the existing reviewed New Job flow.
- Preserve current required/optional fields and entitlement gating.
- On success, open the canonical Job workspace.
- On failure, retain entered values and show a recoverable error.

### Add or capture work into a Job
- Use the shared deterministic Capture pipeline and existing commit path.
- Job context may be preselected, but proposals remain reviewable and user-confirmed.
- Capture must not silently attach ambiguous work to a Job.
- Preserve typed/speech parity and per-item failure/retry semantics as the shared Capture contract evolves.

### Assign, move or detach a task
- Use one canonical task mutation path, with explicit user confirmation where context is ambiguous or the move is consequential.
- Scope every read and write to the authenticated owner, and rely on RLS as defence in depth.
- Moving a task changes only `job_id`; it does not change task date, surface date, due date, duration, status, order, logged time or subtasks.
- Optimistic UI must either confirm persistence or restore the exact prior relationship and explain failure.
- Repeated submission must not duplicate or corrupt the relationship.

### Edit or delete a Job
- Edit only the authenticated user's Job.
- Before deletion, detach related tasks through a successful, owner-scoped operation; if detachment fails, do not delete the Job.
- Never silently cascade-delete tasks, meetings, files, observations or travel activity.
- State clearly what remains after deletion and preserve all unrelated records.

### Move a task between time and Job context
- Time placement and Job assignment are independent dimensions.
- Moving between Jobs must not move the task between Today periods.
- Moving between Today periods must not silently change its Job.
- Any combined operation must be explicit and show both consequences before commit.

## 6. Direct manipulation contract — drag/drop is a later interaction layer

Drag-and-drop is not a substitute for sound information architecture or accessible controls. It is a high-precision interaction and must be built only after the underlying move operation is stable.

Required contract before enabling it:
1. A single tested move command owns validation, owner scoping, persistence and rollback.
2. The drag source has a stable identity and a non-drag accessible alternative.
3. Drag activation uses a deliberate threshold so normal click, scroll and touch remain reliable.
4. The dragged object is rendered in a stable overlay; it must not resize or disappear in a way that causes the page to reflow.
5. Drop targets reserve their geometry before hover. Hover changes appearance, not layout.
6. Target selection uses stable measured bounds and does not remount/reorder the entire workspace on pointer movement.
7. A single release path commits exactly once; leaving a target, dropping outside, Escape and pointer cancellation are handled explicitly.
8. The UI announces the destination before release and the confirmed result after persistence.
9. Failure restores the source relationship and leaves the task in its prior time/order state.
10. Keyboard and touch alternatives provide equivalent outcomes.
11. Reduced-motion preference is respected; animation never determines correctness.
12. Tests cover rapid entry/exit, nested targets, release at boundaries, scroll during drag, cancellation, double-drop, failed persistence and repeated attempts.

Native HTML drag events may remain appropriate for simple desktop transfers, but the current Today implementation is not assumed to satisfy this stronger contract. Evaluate a shared interaction primitive only after mapping all current drag/drop use cases.

## 7. Loading, error and state model

Every section that loads independent data must represent:
- loading;
- loaded with records;
- loaded with no records;
- recoverable query failure;
- stale/refreshing state where relevant.

A failed secondary query must not silently render an empty success state. Related data must be owner-scoped in application queries as well as protected by RLS. A stale response from a previous Job route must never overwrite the current Job. Mutations must distinguish pending from persisted success.

## 8. Implementation sequence — structure before polish

### Phase 0 — Architecture and source audit
- This document records the current production-tree findings and target boundaries.
- Reconcile any discrepancy with the existing Whole Day Model, experience reconstruction blueprint and production parity audit.
- No visual/motion work in this phase.

### Phase 1 — Domain boundary and data orchestration
- Extract typed, owner-scoped Job portfolio and workspace read models from route components.
- Make data dependencies explicit; parallelise independent reads and isolate dependent reads.
- Consolidate error/loading/empty semantics without swallowing secondary failures.
- Keep existing tables and mutation authority.
- Add unit tests for derived Job state, grouping, attention reasons and relationship aggregation.
- Audit every task-to-Job write for owner scope and exact-field mutation.

### Phase 2 — Canonical Job workspace structure
- Decompose the route into explicit sections with stable props and ownership:
  JobIdentity, WorkPlan, Activity, Meetings, SiteActivity, Evidence, ContextLinks, JobTools.
- Keep task details, Capture, edit and delete as domain workflows, not embedded copies.
- Make desktop and mobile two responsive compositions of the same section model.
- Preserve all existing capabilities and return-state behaviour.

### Phase 3 — Portfolio structure
- Extract portfolio summary/attention derivation from JSX.
- Establish explicit group/filter semantics and stable Job object rows.
- Add clear, accessible task-to-Job assignment flows before direct manipulation.
- Avoid ungrounded scores and opaque ranking.

### Phase 4 — Cross-lens integration
- Verify Job ↔ Today, Job ↔ Meeting and Job ↔ Travel transitions.
- Preserve canonical IDs and originating context.
- Test real journeys, not only component/source contracts.

### Phase 5 — Direct manipulation
- Implement and test the shared move command first.
- Add drag/drop only where it materially improves a repeated workflow.
- Meet the complete direct manipulation contract above.

### Phase 6 — Structural acceptance
- Full typecheck, all relevant offline suites and production build.
- Test ownership/RLS, deletion failure, move rollback, stale route loads, empty/error states, responsive navigation, keyboard, touch and reduced motion.
- Validate actual authenticated production-tree screenshots and user journeys on mobile and desktop.
- No visual polish sign-off until all structural criteria pass.

### Phase 7 — Visual and motion refinement
Only after Phases 1–6 are accepted: establish the Jobs visual expression, interaction feedback, tactile movement, transitions, density and responsive detail. This phase must not hide structural defects.

## 9. Acceptance criteria

The Jobs system is structurally complete only when:

- The portfolio communicates what work exists and what needs attention with traceable reasons.
- Every Job opens one coherent workspace with identity, work plan, chronology, meetings, site activity, evidence and cross-lens context.
- Each record remains canonical and retains its owner and source identity.
- A task can be assigned, moved or detached without changing its time/task state.
- Job deletion cannot strand tasks or silently delete related records.
- Loading, empty, error and pending states are truthful across every section.
- Mobile and desktop share the same hierarchy and capabilities.
- All cross-lens links open canonical records and return to the prior context.
- Every consequential mutation is user-controlled and recoverable.
- Keyboard/touch alternatives exist for direct manipulation.
- Structural behaviour is tested end to end on the production route tree.
- No cosmetic refinement is used to mask incomplete architecture.

## 10. Decision log

- **No schema expansion:** the current lightweight Job object remains the context anchor; derived state stays derived.
- **No opaque health metric:** surface evidence and reasons, not invented scores.
- **No Jobs-only time model:** Today remains authoritative for day placement and capacity.
- **No duplicate records:** meetings, observations, files, activities and tasks keep their canonical owners.
- **No drag-first design:** reliable explicit moves precede drag/drop.
- **No premature polish:** structural acceptance precedes visual and motion refinement.
