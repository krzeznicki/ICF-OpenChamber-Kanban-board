# Preset per status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The start preset follows the task's state (`presetByState`) before its type (`presetByType`).

**Architecture:** One more map in the layered settings (`src/panel/settings.ts`), one more step in
`resolveStart`, the task's state passed by every caller, one more section in the Settings sheet.

**Tech Stack:** TypeScript, node:test (`npm test`), `npm run check`.

**Spec:** `docs/superpowers/specs/2026-12-22-preset-per-status-design.md`

## Global Constraints

- Order: card → `orchestrate` (sub-tasks) → `presetByState[state]` → `presetByType[type]` → `defaults.presetId`; an id not in the set → `implement`.
- Defaults: `{ 'needs-triage': 'triage', 'needs-info': 'triage' }`; every other state unset.
- Only keys in `TASK_STATES` are kept in `presetByState`.
- Nothing new is stored on a card.

## Review Focus

- A stored layer with `presetByState: { bogus: 'plan', 'ready-for-agent': '' }` → both dropped, no throw.
- Add task with State "Let the model pick" → state counts as unknown (null), the type decides.
- A project that unsets nothing but sets `presetByState['needs-triage']` to `implement` → needs-triage goes by that, not Triage.
- A `needs-triage` parent with sub-tasks → `orchestrate`.
- A set without `triage` (a custom set) → `implement`, as for any missing id.

---

### Task 1: `presetByState` in settings and `resolveStart`

**Files:** Modify `src/panel/settings.ts`; Test `test/settings.test.ts`

**Interfaces:**
- Produces: `Settings.presetByState: Record<string, string>`; `StartSubject = { type: string | null; state: TaskState | null; subtasks: boolean }`.

- [ ] Tests: defaults equal `{ 'needs-triage': 'triage', 'needs-info': 'triage' }`; layers merge field by field; parse drops unknown states and blank ids; resolveStart: needs-triage bug → triage, ready-for-agent bug → diagnose, state null → by type, needs-triage with sub-tasks → orchestrate, card wins, missing id → implement.
- [ ] Run `npm test`, expect the new tests to fail.
- [ ] Implement: parse like `presetByType` filtered by `TASK_STATES`, merge in `resolveSettings`, step in `resolveStart`; update existing test helper `task()` to pass `state`.
- [ ] `npm test` passes. Commit.

### Task 2: callers pass the state

**Files:** Modify `src/panel/starter.ts:356`, `src/panel/edit.ts:233,729`, `src/panel/ui/addModal.ts` (inherited gets the draft state, redraw on State change), `src/panel/addTask.ts` (`draftState(d): TaskState | null`, MODEL_PICK → null); Test `test/addTask.test.ts`.

- [ ] Test `draftState`. Implement. `npm run typecheck && npm test`. Commit.

### Task 3: Settings sheet section and docs

**Files:** Modify `src/panel/ui/settingsView.ts` (section "Preset per status" after "Preset per type", one inherit-select per `TASK_STATES` entry, hint from the spec), `docs/settings.md`, `CHANGELOG.md`, version bump 1.2.0.

- [ ] Implement. `npm run check` passes. Commit.
