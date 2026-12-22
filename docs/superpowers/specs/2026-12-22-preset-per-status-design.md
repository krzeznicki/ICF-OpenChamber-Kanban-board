# Preset per status

## Intent

A session's start preset is picked from the task's type only (`presetByType`). The task's state is
ignored, so a task that is still `needs-triage` starts with Implement (or Diagnose, or Plan) instead
of Triage, and the skills of the preset set (Matt Pocock's `/triage`, for one) never run for the
states they were written for. The preset should follow the task's state as well as its type.

## Goals

- A setting **Preset per status**: state → preset id, in the same three layers as Preset per type
  (defaults, Global, This project).
- A state with a preset set wins over the type's preset. A state with none falls through to the type.
- The preset follows the state: after a state change, the next start (and the "Default (…)" shown
  in the task modal and in Add task) uses the new state's preset.

## Non-goals

- No type × status matrix and no per-pair exceptions.
- No change to preset texts or to the preset sets.
- No change to which states the board lets a session start from.

## Anti-goals

- A preset chosen by hand on a card must not be changed or cleared by a state change.
- Existing behaviour for `ready-for-agent` tasks must not change: with the defaults they still go by
  type (`bug` → Diagnose, and so on).

## Approaches

- **A. Status before type (picked).** One more map beside `presetByType`. Six fields in Settings,
  one extra step in `resolveStart`. Picked for being the smallest thing that fixes the mismatch.
- **B. Full type × status matrix.** A preset per pair. Full control, but 4 types × 6 states = 24
  fields per layer, most of them empty.
- **C. A plus per-pair exceptions.** As flexible as B without the wall of fields, but more UI and
  logic than the problem needs today. Can be added on top of A later.

## Design

Resolution order in `resolveStart` (`src/panel/settings.ts`):

1. the card's preset
2. `orchestrate`, when the task has sub-tasks
3. **`presetByState[task.state]`** (new)
4. `presetByType[task.type]`
5. `defaults.presetId`

An id that the project's preset set does not have still becomes `implement`, as today.

- `Settings.presetByState: Record<string, string>`, parsed and merged exactly like `presetByType`
  (field by field across defaults, Global, This project); keys that are not a `TaskState` are dropped.
- Defaults, the same in all three preset sets (every set has the same preset ids, so one map
  serves them all and each set runs its own text for that id):

  | State | Default preset | Matt Pocock's | Superpowers | Plain |
  |---|---|---|---|---|
  | `needs-triage` | Triage | `/triage` | plain triage text | plain triage text |
  | `needs-info` | Triage | `/triage` (re-evaluates once the reporter replied) | plain triage text | plain triage text |
  | `ready-for-agent` | unset: by type | `/implement`, `/diagnosing-bugs`, `/grill-with-docs` | TDD, systematic-debugging, brainstorming | plain texts |
  | `ready-for-human` | Plan | `/grill-with-docs`, `/to-spec`, `/to-tickets` | brainstorming, writing-plans | plain plan text |
  | `wontfix`, `done` | unset: by type | as above | as above | as above |
- `StartSubject` gains `state`. The three callers pass it: the start itself (`starter.ts`), the task
  modal and Add task (`edit.ts`), where Add task uses the state chosen in the form.
- Nothing is stored on the card, so the preset follows the state by itself.
- Settings sheet: a section **Preset per status** under Preset per type, one inherit-select per
  state in `TASK_STATES` order, with the hint "Used when a card sets no preset. Wins over the
  type's preset; unset statuses go by type."
- Docs: a row in `docs/settings.md`, an entry in `CHANGELOG.md`.

## My calls (not discussed)

- Sub-tasks still win over the state: a `needs-triage` parent with sub-tasks starts with Orchestrate.
- `wontfix` and `done` get a field like the others (unset by default), for simplicity.
- `ready-for-human` defaults to Plan (changed after review with the user): the state means the task
  needs a person's judgement or design decisions, and Plan settles those with them before any code.
  A task held back only for external access or manual testing gets its preset on the card.
- No per-set default maps: the defaults do not differ between the sets, so a mechanism for that
  would have nothing to hold.
- A claimed sub-task counts as `ready-for-agent`, as it does everywhere else.

## Left to the builder

- Tests for `resolveStart` (order, fall-through, unknown id), the layer parsing and merging, and
  the settings section, alongside the existing ones for `presetByType`.
- The version bump, by the repo's release habit.
