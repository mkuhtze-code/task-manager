# Universal commitments reconstruction

## Architectural decision

Dokkit has two legitimate commitment authorities today:

- The meetings table owns Dokkit-created commitments and their conversation record.
- The calendar_events table mirrors provider-owned calendar events and preserves the provider event identity used for sync.

Do not collapse these into duplicate copies of one event. A provider event remains provider-owned and read-only in Dokkit unless a future explicit provider-write workflow is added. A Dokkit-created appointment or meeting remains an editable Dokkit record. Both are projected into one shared commitment read model for Today and the Meetings experience.

Legacy meetings with source outlook are migration residue and must not appear alongside the corresponding calendar_events record.

## Commitment categories

The intended Dokkit-owned categories are appointment, meeting, call, inspection, event, booking and other.

Category is not source. Source describes provenance (manual, Claude, imported calendar); category describes the nature of the commitment.

## Lifecycle

The intended explicit lifecycle is scheduled, tentative, completed, cancelled and no_show. Provider tentative/cancelled state is mapped into the shared read model without rewriting provider-owned rows.

A missing time remains missing. Unscheduled commitments must not acquire a fabricated clock time. All-day provider events remain all-day commitments.

## Shared Today contract

Today and Meetings consume the same projection fields:

- stable namespaced projection id and original source record id
- origin and category
- title, start/end, all-day and lifecycle state
- location and optional Job relationship
- source-aware navigation and editability

Today remains the operational day view. It displays the same commitment identity, exposes a path to its canonical detail, and must eventually support confirmed rescheduling/revision from the day surface. A Dokkit revision must update the canonical record and refresh the day's availability and task placement. Provider-owned calendar events must not display Dokkit edit controls.

## Follow-through

Meeting observations and decisions remain evidence. A meeting action is promoted through the existing task writer and then linked by meeting_actions.task_id; it must never be copied into a second task-like record. The resulting task is the one item that appears in Today, Jobs and Travel.

## Implementation sequence

1. Establish and test the shared commitment projection while preserving both source authorities.
2. Add category and lifecycle fields to Dokkit-owned commitments with a forward-only, backward-compatible migration.
3. Rebuild Meetings as a mixed view of Dokkit commitments and read-only external calendar commitments.
4. Add first-party revision/rescheduling to the meeting API and detail experience; expose the same confirmed operation from Today.
5. Complete action-to-task promotion and expose the meeting's outcomes in Jobs and Today.
6. Expand calendar sync coverage to match the planning horizon, then connect commitment location/time changes to Travel and Today replanning.

## Safety and compatibility

- No parallel calendar/event identity is introduced.
- No provider event is mutated by Dokkit.
- No permanent-delete or account/security/preferences capability is added to MCP.
- All machine writes remain explicit, confirmed and version-checked.
- Migrations are additive and must preserve existing meeting, participant, observation, decision, action and media records.


## Commitment categories and lifecycle (first implementation slice)

The canonical Dokkit-owned commitment row carries:

- `kind`: appointment, meeting, call, inspection, event, booking or other
- `status`: scheduled, tentative, completed, cancelled or no_show

Both fields are additive with safe defaults (`meeting` and `scheduled`) for existing records. Source remains provenance and is not overloaded to represent category. The create form and MCP create/revise contracts use the same enumerations. Today reads the category and lifecycle fields from the same record; cancelled commitments do not consume Today capacity, and completed/no-show records are classified as earlier work.

External calendar events remain provider-owned and read-only. This pass does not mutate provider records or change their sync identity.
