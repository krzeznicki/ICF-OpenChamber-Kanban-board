// Which existing task may be linked under which existing parent (tracker setParent): shared by the
// task detail's pickers, the add form's "existing sub-tasks" and dropping a card onto a card.
// Pure: no DOM, so it runs under node:test. Mirrors what the trackers accept, so the UI never
// offers a link the service would refuse.
// Local tracker: a parent is a feature (spec.md); a ticket, or a feature without tickets, may move
// under another feature. GitHub: any issue may take any other, but never one of its own ancestors.
// Tasks of different sources are never linked; `tracker` is the kind of the tasks' source.
import type { Task } from '../core/types.ts';
import type { SourceId } from '../core/types.ts';

/** True when `id` is `from` or one of its ancestors (following parentId through `tasks`). */
const isOrAbove = (id: string, from: string | null, tasks: readonly Task[]): boolean => {
  const seen = new Set<string>();
  for (let up = from; up !== null && !seen.has(up); up = tasks.find((t) => t.id === up)?.parentId ?? null) {
    if (up === id) return true;
    seen.add(up);
  }
  return false;
};

/** Local: what may become a ticket of another feature, a ticket or a feature without tickets (two levels only). */
const movableLocally = (child: Task, tasks: readonly Task[]): boolean =>
  child.kind === 'ticket' || !tasks.some((t) => t.parentId === child.id);

/** True when `child` may become a sub-task of `parent` (both open, not already linked so). */
export const canLinkUnder = (tracker: SourceId, child: Task, parent: Task, tasks: readonly Task[]): boolean => {
  if (child.id === parent.id || child.state === 'done' || parent.state === 'done') return false;
  if (child.parentId === parent.id) return false;
  // No links across sources (ADR 0001): a public issue never points at a private file.
  if (child.source !== parent.source) return false;
  if (tracker === 'local') return parent.kind === 'parent' && movableLocally(child, tasks);
  // GitHub: linking under a descendant would make a cycle.
  return !isOrAbove(child.id, parent.parentId, tasks);
};

/** Open parents `child` may be linked under, in board order. */
export const parentTargets = (tracker: SourceId, child: Task, tasks: readonly Task[]): Task[] =>
  tasks.filter((p) => canLinkUnder(tracker, child, p, tasks));

/** Existing tasks that may be linked under `parent` as its sub-tasks, in board order. */
export const childCandidates = (tracker: SourceId, parent: Task, tasks: readonly Task[]): Task[] =>
  tasks.filter((c) => canLinkUnder(tracker, c, parent, tasks));

/**
 * True when existing `child` may become a sub-task of a task not created yet (the add form), which
 * will go under `parentId` (null: none). Local: only a new feature (no parent) takes sub-tasks.
 * GitHub: the chosen parent and its ancestors would make a cycle.
 */
export const canLinkUnderNew = (tracker: SourceId, child: Task, parentId: string | null, tasks: readonly Task[]): boolean => {
  if (child.state === 'done') return false;
  if (tracker === 'local') return parentId === null && movableLocally(child, tasks);
  return !isOrAbove(child.id, parentId, tasks);
};

/** Existing tasks that may be linked under a task not created yet, in board order. */
export const newChildCandidates = (tracker: SourceId, parentId: string | null, tasks: readonly Task[]): Task[] =>
  tasks.filter((c) => canLinkUnderNew(tracker, c, parentId, tasks));

export type LinkChoice = { id: string; label: string; hint: string };

const linkChoice = (t: Task): LinkChoice => ({ id: t.id, label: t.title, hint: t.id });

/**
 * The task detail's two pickers: `parents` for "Parent" (move this task under one) and `children`
 * for "Link existing task" (make one a sub-task of this task). Empty hides the picker.
 */
export const linkChoices = (
  tracker: SourceId,
  task: Task,
  tasks: readonly Task[],
): { parents: LinkChoice[]; children: LinkChoice[] } => ({
  parents: parentTargets(tracker, task, tasks).map(linkChoice),
  children: childCandidates(tracker, task, tasks).map(linkChoice),
});

/**
 * The task detail's "Link selected": links each picked task under this one, one after another
 * (a local move renumbers tickets, so never at once). `link` resolves to null or the error. Null
 * when every link went through, else a message naming the tasks that did not.
 */
export const linkChildren = async (
  picked: readonly { id: string; label: string }[],
  link: (id: string) => Promise<string | null>,
): Promise<string | null> => {
  const failed: string[] = [];
  for (const c of picked) {
    const error = await link(c.id);
    if (error !== null) failed.push(`“${c.label}” (${error})`);
  }
  const n = failed.length;
  return n === 0 ? null : `${n} task${n === 1 ? ' was' : 's were'} not linked: ${failed.join('; ')}`;
};

/**
 * Every link or unlink from the panel goes through this: the api call (`setParent`, `removeParent`),
 * then, when the task came back with a new id (local: its file moved), `onMoved(from, to)` so
 * whatever the panel keeps under the old id follows it. The change stands even when that follow-up
 * fails: `onError` reports it.
 */
export const followingMove =
  <A extends unknown[]>(
    op: (id: string, ...rest: A) => Promise<Task>,
    onMoved: (from: string, to: string) => Promise<void>,
    onError: (from: string, to: string, error: unknown) => void,
  ) =>
  async (id: string, ...rest: A): Promise<Task> => {
    const task = await op(id, ...rest);
    if (task.id !== id) {
      try {
        await onMoved(id, task.id);
      } catch (e) {
        onError(id, task.id, e);
      }
    }
    return task;
  };

/** The confirm before unlinking a sub-task from its parent (the parent's sub-task list); locally the task becomes a feature. */
export const unlinkConfirm = (tracker: SourceId, child: Task, parentTitle: string): { title: string; body: string } => ({
  title: `Remove “${child.title}” from “${parentTitle}”?`,
  body:
    tracker === 'local'
      ? `${child.id} moves out into its own feature (spec.md): it gets a new id, its own blockers are dropped, and tasks it blocks now wait for the new id.`
      : `${child.id} stops being a sub-task; the issue keeps its number.`,
});

/** The confirm before linking (dropping a card onto a card): names both tasks; locally the move changes the id and drops blockers. */
export const linkConfirm = (tracker: SourceId, child: Task, parent: Task): { title: string; body: string } => ({
  title: `Make “${child.title}” a sub-task of “${parent.title}”?`,
  body:
    tracker === 'local'
      ? `${child.id} moves into the feature ${parent.id} as its next ticket: it gets a new id, its own blockers are dropped, and tasks it blocks now wait for the new id.`
      : `${child.id} becomes a sub-task of ${parent.id}, replacing its current parent if it has one.`,
});
