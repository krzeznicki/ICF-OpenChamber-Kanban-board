// What the Add task modal (ui/addModal.ts) and the task modal's "Add sub-task" may offer, and how a
// filled form becomes service calls. Pure: no DOM, no host, so it runs under node:test.
// Local tracker: a task without a parent is a feature (spec.md) and its sub-tasks are tickets under
// it; a ticket takes no sub-tasks, and blockers must be open tickets of the same feature (the
// local tracker rejects any other). GitHub: any open issue may be a blocker, and any open issue can
// take sub-tasks (it becomes a parent).
import { errorMessage, type NewTask, type SourceId, type Task, type TaskState } from '../core/types.ts';
import type { SourceInfo } from './api.ts';
import { newChildCandidates } from './link.ts';
import type { CardOptions } from './settings.ts';

export type Choice = { id: string; label: string; hint?: string };

/**
 * "Let the model pick" in the Type and State selects (suggest.ts): the task is created as
 * needs-triage with no type, and the Small Model's suggestion fills in these fields afterwards.
 * A type literally named ":model" is not offered in the add form, so the two never clash.
 */
export const MODEL_PICK = ':model';
export type ModelPick = typeof MODEL_PICK;

/** The add form's values; '' means "none" for type and parent, MODEL_PICK "let the model pick". */
export type AddDraft = {
  title: string;
  type: string;
  parentId: string;
  state: TaskState | ModelPick;
  blockedBy: string[];
  body: string;
  /** Raw sub-task rows as typed (empty rows are ignored). */
  subtasks: string[];
  /** Existing tasks picked to be linked under the new task, in the order picked. */
  existing: string[];
  /** The card's start options, saved under card:<projectId>:<taskId> once the task exists. */
  start: CardOptions;
  /** The source the task is created in (addSource); '' = the primary. A parent's source wins. */
  source: SourceId | '';
};

/** `suggest`: Type and State start on "Let the model pick" (the setting is on and a model may answer). */
export const emptyDraft = (suggest = false): AddDraft => ({
  title: '',
  type: suggest ? MODEL_PICK : '',
  parentId: '',
  state: suggest ? MODEL_PICK : 'needs-triage',
  blockedBy: [],
  body: '',
  subtasks: [],
  existing: [],
  start: {},
  source: '',
});

/**
 * True when closing the form would lose something: text typed (blank text does not count), a
 * blocker or start option set, or a choice changed from what the form opened with (`initial`).
 */
export const isDirty = (draft: AddDraft, initial: AddDraft = emptyDraft()): boolean =>
  draft.title.trim() !== '' ||
  draft.body.trim() !== '' ||
  draft.subtasks.some((row) => row.trim() !== '') ||
  draft.type !== initial.type ||
  draft.source !== initial.source ||
  draft.parentId !== initial.parentId ||
  draft.state !== initial.state ||
  draft.blockedBy.length > 0 ||
  draft.existing.length > 0 ||
  Object.values(draft.start).some((v) => v !== undefined);

/**
 * Where Add task creates (ADR 0001): with several sources that can create, the form always shows a
 * picker of them, starting on the source the board shows (`view`); in All, or when the shown source
 * cannot create, on the primary (or the first one that can). One such source: no picker.
 */
export const addSource = (
  view: SourceId | 'all' | null,
  sources: readonly SourceInfo[],
  primary: SourceId,
): { source: SourceId; picker: Choice[] | null } => {
  const creatable = sources.filter((s) => s.capabilities.create);
  const can = (id: SourceId | 'all' | null): id is SourceId => creatable.some((s) => s.id === id);
  if (creatable.length === 0) return { source: view !== null && view !== 'all' ? view : primary, picker: null };
  const source = can(view) ? view : can(primary) ? primary : creatable[0]!.id;
  return { source, picker: creatable.length > 1 ? creatable.map((s) => ({ id: s.id, label: s.label })) : null };
};

/** The tasks of `source`: Add task offers parents, blockers and existing sub-tasks only from it. */
export const sourceTasks = (tasks: readonly Task[], source: SourceId | ''): Task[] => tasks.filter((t) => t.source === source);

/**
 * The draft once `source` is chosen: a parent, blockers and existing sub-tasks of another source go
 * (tasks of different sources are never linked), and so does what `capabilities` say the source
 * cannot do (a parent and sub-tasks without `subtasks`, blockers without `blockedBy`).
 */
export const withSource = (d: AddDraft, source: SourceId, tasks: readonly Task[], capabilities: SourceInfo['capabilities']): AddDraft => {
  const own = new Set(sourceTasks(tasks, source).map((t) => t.id));
  const subtasks = capabilities.subtasks;
  return {
    ...d,
    source,
    parentId: subtasks && own.has(d.parentId) ? d.parentId : '',
    blockedBy: capabilities.blockedBy ? d.blockedBy.filter((id) => own.has(id)) : [],
    existing: subtasks ? d.existing.filter((id) => own.has(id)) : [],
    subtasks: subtasks ? d.subtasks : [],
  };
};

/** States a new task may start in: the open ones (done and wontfix are reached by moving it). */
export const CREATE_STATES: readonly TaskState[] = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human'];

const choice = (t: Task): Choice => ({ id: t.id, label: t.title, hint: t.id });

/** Open parents a new task may belong to. */
export const parentChoices = (tasks: readonly Task[]): Choice[] =>
  tasks.filter((t) => t.kind === 'parent' && t.state !== 'done').map(choice);

/**
 * Open tasks the new task may be blocked by, from any feature (local) or any open issue (GitHub),
 * given the chosen parent ('' = none). Not the parent itself: a sub-task blocked by its own parent
 * would never be unblocked, since the parent waits for it.
 */
export const blockerChoices = (tasks: readonly Task[], _tracker: SourceId, parentId: string): Choice[] =>
  tasks.filter((t) => t.state !== 'done' && t.id !== parentId).map(choice);

/** The selected ids still offered, in the order they were picked (after a parent change). */
export const keepOffered = (selected: readonly string[], offered: readonly Choice[]): string[] => {
  const ids = new Set(offered.map((c) => c.id));
  return selected.filter((id) => ids.has(id));
};

/** Whether the new task may list sub-tasks to create under it. */
export const canHaveSubtasks = (tracker: SourceId, parentId: string): boolean => tracker === 'github' || parentId === '';

/** Whether the task modal offers "Add sub-task" for this task. */
export const canAddSubtask = (task: Task, tracker: SourceId): boolean =>
  task.state !== 'done' && (tracker === 'github' || task.kind === 'parent');

export type SubtaskMode = 'new' | 'existing';

/**
 * What the task modal's "Add sub-task" offers: typing a new one (`canAdd`, canAddSubtask) and/or
 * picking one of the `existing` tasks that may be linked (link.ts childCandidates). Empty: no button.
 */
export const subtaskModes = (canAdd: boolean, existing: number): SubtaskMode[] => [
  ...(canAdd ? (['new'] as const) : []),
  ...(existing > 0 ? (['existing'] as const) : []),
];

export const subtaskTitles = (rows: readonly string[]): string[] => rows.map((r) => r.trim()).filter((r) => r !== '');

/** The sub-task titles to create under the new task: none when it may not have any (rows hidden, not cleared). */
export const subtasksToCreate = (d: AddDraft, tracker: SourceId): string[] =>
  canHaveSubtasks(tracker, d.parentId) ? subtaskTitles(d.subtasks) : [];

/** Open existing tasks the new task may take as sub-tasks, given the chosen parent ('' = none). */
export const existingSubtaskChoices = (tasks: readonly Task[], tracker: SourceId, parentId: string): Choice[] =>
  canHaveSubtasks(tracker, parentId) ? newChildCandidates(tracker, parentId === '' ? null : parentId, tasks).map(choice) : [];

/**
 * The picked existing tasks to link under the new task, re-checked against what is offered now
 * (a pick that went stale, e.g. done since, is dropped): none when it may not have sub-tasks.
 */
export const existingToLink = (d: AddDraft, tracker: SourceId, tasks: readonly Task[]): string[] =>
  keepOffered(d.existing, existingSubtaskChoices(tasks, tracker, d.parentId));

/**
 * Whether the new task will have sub-tasks, so its inherited start preset can be shown
 * (orchestrate with sub-tasks, else its type's). A local sub-task cannot have sub-tasks.
 */
export const draftSubtasks = (d: AddDraft, tracker: SourceId): boolean =>
  !(tracker === 'local' && d.parentId !== '') && (subtaskTitles(d.subtasks).length > 0 || d.existing.length > 0);

/** The type the task is created with: none for "No type" and for "Let the model pick". */
export const draftType = (d: Pick<AddDraft, 'type'>): string | null => (d.type === '' || d.type === MODEL_PICK ? null : d.type);

/** The state for the inherited start preset: none yet for "Let the model pick" (the type decides then). */
export const draftState = (d: Pick<AddDraft, 'state'>): TaskState | null => (d.state === MODEL_PICK ? null : d.state);

export const validateDraft = (d: AddDraft): { title?: string } => (d.title.trim() === '' ? { title: 'A title is required' } : {});

export const toNewTask = (d: AddDraft, _tracker: SourceId): NewTask => {
  const body = d.body.trim();
  const blockers = d.blockedBy;
  const type = draftType(d);
  return {
    title: d.title.trim(),
    state: d.state === MODEL_PICK ? 'needs-triage' : d.state,
    ...(type !== null ? { type } : {}),
    ...(body !== '' ? { body } : {}),
    ...(d.parentId !== '' ? { parentId: d.parentId } : d.source !== '' ? { source: d.source } : {}),
    ...(blockers.length > 0 ? { blockedBy: [...blockers] } : {}),
  };
};

/** `create`: a sub-task not created; `link`: an existing task that could not be linked under the new one. */
export type SubtaskFailure = { title: string; message: string; kind: 'create' | 'link' };


/** Existing tasks to link under the new task, and the tracker operation that does it. */
export type LinkExisting = {
  existing: readonly Choice[];
  setParent: (id: string, parentId: string) => Promise<Task>;
};

/**
 * Creates the task, then each sub-task under it, one after another (local numbering and GitHub's
 * `--parent` both want that order), then links each picked existing task under it. The task
 * failing rejects; a failing sub-task or link is collected and the task stays.
 */
export const createWithSubtasks = async (
  create: (input: NewTask) => Promise<Task>,
  input: NewTask,
  subtasks: readonly string[],
  link?: LinkExisting,
): Promise<{ task: Task; failed: SubtaskFailure[] }> => {
  const task = await create(input);
  const failed: SubtaskFailure[] = [];
  for (const title of subtasks) {
    try {
      await create({ title, state: 'needs-triage', parentId: task.id });
    } catch (e) {
      failed.push({ title, message: errorMessage(e), kind: 'create' });
    }
  }
  for (const c of link?.existing ?? []) {
    try {
      await link!.setParent(c.id, task.id);
    } catch (e) {
      failed.push({ title: c.label, message: errorMessage(e), kind: 'link' });
    }
  }
  return { task, failed };
};

export const partialMessage = (taskId: string, failed: readonly SubtaskFailure[]): string => {
  const part = (kind: SubtaskFailure['kind'], noun: string, what: string): string[] => {
    const fs = failed.filter((f) => f.kind === kind);
    const n = fs.length;
    if (n === 0) return [];
    return [`${n} ${noun}${n === 1 ? ' was' : 's were'} ${what}: ${fs.map((f) => `“${f.title}” (${f.message})`).join('; ')}`];
  };
  const parts = [...part('create', 'sub-task', 'not created'), ...part('link', 'existing task', 'not linked under it')];
  return `Created ${taskId}, but ${parts.join('; ')}.`;
};
