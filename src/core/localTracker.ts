// Tracker over Matt Pocock's local format: `.scratch/<feature>/spec.md` is the parent,
// `.scratch/<feature>/issues/NN-slug.md` are its tickets. Ids are POSIX paths relative to root.
import type { Dirent } from 'node:fs';
import { mkdir, readdir, readFile, rmdir, stat, unlink, writeFile } from 'node:fs/promises';
import { join, posix } from 'node:path';
import { blockersValue, issueFileName, padNumber, parseIssue, parseSpec, patchLine, renderIssue, renumberIssue, setTitle, specFromIssue, withDescription } from './localFormat.ts';
import type { NewTask, Task, TaskEdit, TaskState, Tracker } from './types.ts';
import { TrackerError } from './types.ts';

const SCRATCH = '.scratch';
const DONE_WINDOW_MS = 30 * 24 * 3600 * 1000;
const ID = /^\.scratch\/([^/]+)\/(spec\.md|issues\/([^/]+\.md))$/;
const NN = /^(\d+)/;

type Ref = { feature: string; kind: 'parent' | 'ticket'; file: string | null };

const specId = (feature: string): string => `${SCRATCH}/${feature}/spec.md`;
const ticketId = (feature: string, file: string): string => `${SCRATCH}/${feature}/issues/${file}`;
const statusWord = (state: TaskState): string => (state === 'done' ? 'resolved' : state);

const parseId = (id: string): Ref => {
  if (typeof id !== 'string' || id.includes('\\') || id.includes('\0') || posix.isAbsolute(id)) {
    throw new TrackerError('INVALID', `Invalid task id: ${String(id)}`);
  }
  const m = ID.exec(posix.normalize(id));
  if (!m || m[1] === '.' || m[1] === '..' || m[3] === '.md') {
    throw new TrackerError('INVALID', `Task id must be .scratch/<feature>/spec.md or .scratch/<feature>/issues/<file>.md: ${id}`);
  }
  return m[3] === undefined
    ? { feature: m[1]!, kind: 'parent', file: null }
    : { feature: m[1]!, kind: 'ticket', file: m[3] };
};

/**
 * A blocker as it is written in the file of `feature`: the bare number of a ticket of that feature,
 * else the local task's full id (a feature's spec.md, or a ticket of another feature).
 */
const tokenOf = (feature: string, id: string): string => {
  const ref = parseId(id);
  const n = ref.kind === 'ticket' ? fileNumber(ref.file!) : Number.NaN;
  return ref.kind === 'ticket' && ref.feature === feature && Number.isFinite(n) ? padNumber(n) : posix.normalize(id);
};

const isNotFound = (e: unknown): boolean =>
  typeof e === 'object' && e !== null && (e as { code?: unknown }).code === 'ENOENT';

const readText = async (path: string): Promise<{ text: string; mtime: number } | null> => {
  try {
    const [text, s] = await Promise.all([readFile(path, 'utf8'), stat(path)]);
    return { text, mtime: s.mtimeMs };
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
};

const dirNames = async (path: string): Promise<string[]> => {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort();
  } catch (e) {
    if (isNotFound(e)) return [];
    throw e;
  }
};

const issueFiles = async (path: string): Promise<string[]> => {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries
      .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.md'))
      .map((e) => e.name)
      .sort((a, b) => fileNumber(a) - fileNumber(b) || a.localeCompare(b));
  } catch (e) {
    if (isNotFound(e)) return [];
    throw e;
  }
};

const fileNumber = (file: string): number => {
  const m = NN.exec(file);
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
};

const isRecent = (t: Task, now: number): boolean => t.state !== 'done' || now - t.updatedAt <= DONE_WINDOW_MS;

export const createLocalTracker = (root: string): Tracker => {
  const abs = (id: string): string => join(root, ...id.split('/'));
  const featureDir = (feature: string): string => join(root, SCRATCH, feature);
  const issuesDir = (feature: string): string => join(featureDir(feature), 'issues');

  const featureExists = async (feature: string): Promise<boolean> => {
    try {
      return (await stat(featureDir(feature))).isDirectory();
    } catch (e) {
      if (isNotFound(e)) return false;
      throw e;
    }
  };

  /**
   * The id a blocker token names: a bare number is a ticket of `feature` (`files`: its issue files);
   * a full id is a local task whose file exists. Null when nothing matches (the blocker is dangling).
   */
  const resolveToken = async (feature: string, token: string, files: string[]): Promise<string | null> => {
    if (/^\d+$/.test(token)) {
      const file = files.find((f) => fileNumber(f) === Number(token));
      return file === undefined ? null : ticketId(feature, file);
    }
    try {
      parseId(token);
    } catch {
      return null;
    }
    const id = posix.normalize(token);
    return (await readText(abs(id))) === null ? null : id;
  };

  /** The ids of the blockers that resolve, in order, each once; dangling tokens are left out. */
  const resolveBlockers = async (feature: string, tokens: string[], files: string[]): Promise<string[]> => {
    const out: string[] = [];
    for (const token of tokens) {
      const id = await resolveToken(feature, token, files);
      if (id !== null && !out.includes(id)) out.push(id);
    }
    return out;
  };

  const loadParent = async (feature: string): Promise<Task | null> => {
    const file = await readText(abs(specId(feature)));
    if (file === null) {
      if (!(await featureExists(feature))) return null;
      const s = await stat(featureDir(feature));
      return {
        id: specId(feature),
        kind: 'parent',
        title: feature,
        body: '',
        state: 'needs-triage',
        type: null,
        parentId: null,
        blockedBy: [],
        url: null,
        updatedAt: s.mtimeMs,
        claimed: false,
        source: 'local',
      };
    }
    const p = parseSpec(file.text, feature);
    return {
      id: specId(feature),
      kind: 'parent',
      title: p.title,
      body: file.text,
      state: p.state,
      type: p.type,
      parentId: null,
      blockedBy: await resolveBlockers(feature, p.blockedBy, await issueFiles(issuesDir(feature))),
      url: null,
      updatedAt: file.mtime,
      claimed: false,
      source: 'local',
    };
  };

  const loadTicket = async (feature: string, file: string, files?: string[]): Promise<Task | null> => {
    const id = ticketId(feature, file);
    const data = await readText(abs(id));
    if (data === null) return null;
    const p = parseIssue(data.text, file);
    const siblings = files ?? (await issueFiles(issuesDir(feature)));
    return {
      id,
      kind: 'ticket',
      title: p.title,
      body: data.text,
      state: p.state,
      type: p.type,
      parentId: specId(feature),
      blockedBy: await resolveBlockers(feature, p.blockedBy, siblings),
      url: null,
      updatedAt: data.mtime,
      claimed: p.claimed,
      source: 'local',
    };
  };

  const get = async (id: string): Promise<Task> => {
    const ref = parseId(id);
    const task =
      ref.kind === 'parent' ? await loadParent(ref.feature) : await loadTicket(ref.feature, ref.file!);
    if (task === null) throw new TrackerError('NOT_FOUND', `Task not found: ${id}`);
    return task;
  };

  const patch = async (id: string, field: 'Status' | 'Type' | 'Blocked by', value: string): Promise<Task> => {
    const task = await get(id);
    const ref = parseId(task.id);
    // A synthesized parent (no spec.md yet) is written on its first edit.
    const base = task.body === '' && ref.kind === 'parent' ? `# ${task.title}\n\n` : task.body;
    await writeFile(abs(task.id), patchLine(base, field, value));
    return get(task.id);
  };

  const setState = (id: string, state: TaskState): Promise<Task> => patch(id, 'Status', statusWord(state));

  /** Rewrites the file in place: the id (path) stays even when the title changes, so links and queue entries keep pointing at it. */
  const edit = async (id: string, changes: TaskEdit): Promise<Task> => {
    if (changes.title !== undefined && (typeof changes.title !== 'string' || changes.title.trim() === '')) {
      throw new TrackerError('INVALID', 'Title is required');
    }
    const task = await get(id);
    const ref = parseId(task.id);
    let text = task.body === '' && ref.kind === 'parent' ? `# ${task.title}\n` : task.body;
    if (changes.title !== undefined) text = setTitle(text, changes.title, ref.kind === 'ticket');
    if (changes.body !== undefined) {
      if (typeof changes.body !== 'string') throw new TrackerError('INVALID', 'The description must be a string');
      text = withDescription(text, changes.body);
    }
    if (text !== task.body) await writeFile(abs(task.id), text);
    return get(task.id);
  };

  const slugOf = (title: string): string => issueFileName(0, title).slice(3, -3);

  /** Makes a new, empty feature folder named after `title` (`-2`, `-3`... when taken); returns its name. */
  const newFeature = async (title: string): Promise<string> => {
    const slug = slugOf(title);
    await mkdir(join(root, SCRATCH), { recursive: true });
    for (let i = 1; ; i++) {
      const feature = i === 1 ? slug : `${slug}-${i}`;
      try {
        await mkdir(featureDir(feature));
        return feature;
      } catch (e) {
        if ((e as { code?: unknown }).code === 'EEXIST') continue;
        throw e;
      }
    }
  };

  /**
   * Each blocker must be an existing local task, of any feature; returns them as normalized ids.
   * Anything else would become a silent wrong dependency.
   */
  const checkBlockers = async (blockers: readonly string[]): Promise<string[]> => {
    const out: string[] = [];
    for (const b of blockers) {
      parseId(b);
      const id = posix.normalize(b);
      if ((await readText(abs(id))) === null) throw new TrackerError('INVALID', `Blocker does not exist: ${b}`);
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };

  const createParent = async (input: NewTask): Promise<Task> => {
    const blockers = await checkBlockers(input.blockedBy ?? []);
    const feature = await newFeature(input.title);
    const parts = [`# ${input.title.trim()}`];
    const fields: string[] = [];
    if (input.type !== undefined && input.type.trim() !== '') fields.push(`**Type:** ${input.type.trim()}`);
    if (input.state !== undefined) fields.push(`**Status:** ${statusWord(input.state)}`);
    if (blockers.length > 0) fields.push(`**Blocked by:** ${blockersValue(blockers.map((b) => tokenOf(feature, b))).trim()}`);
    if (fields.length > 0) parts.push(fields.join('\n'));
    const body = (input.body ?? '').replace(/\r\n/g, '\n').trim();
    if (body !== '') parts.push(body);
    await writeFile(abs(specId(feature)), parts.join('\n\n') + '\n', { flag: 'wx' });
    return get(specId(feature));
  };

  const createTicket = async (input: NewTask, parentId: string): Promise<Task> => {
    const ref = parseId(parentId);
    if (ref.kind !== 'parent') throw new TrackerError('INVALID', `Parent must be a spec.md id: ${parentId}`);
    if (!(await featureExists(ref.feature))) throw new TrackerError('NOT_FOUND', `Parent not found: ${parentId}`);
    const checked = await checkBlockers(input.blockedBy ?? []);
    // A sub-task blocked by its own parent would never be unblocked: the parent waits for it.
    if (checked.includes(specId(ref.feature))) throw new TrackerError('INVALID', `A sub-task cannot be blocked by its parent: ${parentId}`);
    const blockers = checked.map((b) => tokenOf(ref.feature, b));
    await mkdir(issuesDir(ref.feature), { recursive: true });
    for (;;) {
      const files = await issueFiles(issuesDir(ref.feature));
      const highest = files.map(fileNumber).filter(Number.isFinite).reduce((a, b) => Math.max(a, b), 0);
      const n = highest + 1;
      const file = issueFileName(n, input.title);
      try {
        await writeFile(join(issuesDir(ref.feature), file), renderIssue(n, { ...input, blockedBy: blockers }), { flag: 'wx' });
      } catch (e) {
        if ((e as { code?: unknown }).code === 'EEXIST') continue;
        throw e;
      }
      return get(ticketId(ref.feature, file));
    }
  };

  /** Writes `text` as the feature's next ticket (`NN-<slug of title>.md`, heading renumbered); returns its id. */
  const writeNextTicket = async (feature: string, title: string, text: string): Promise<string> => {
    await mkdir(issuesDir(feature), { recursive: true });
    for (;;) {
      const files = await issueFiles(issuesDir(feature));
      const n = files.map(fileNumber).filter(Number.isFinite).reduce((a, b) => Math.max(a, b), 0) + 1;
      const file = issueFileName(n, title);
      try {
        await writeFile(join(issuesDir(feature), file), renumberIssue(text, n, title), { flag: 'wx' });
      } catch (e) {
        if ((e as { code?: unknown }).code === 'EEXIST') continue;
        throw e;
      }
      return ticketId(feature, file);
    }
  };

  /**
   * Every local task (any feature) that is blocked by `oldId` now is blocked by `newId`, or loses
   * that blocker when `newId` is null (the task is deleted). A token is compared by the id it names,
   * so this runs while `oldId`'s file still exists; other tokens stay as written, dangling ones too.
   */
  const repoint = async (oldId: string, newId: string | null): Promise<void> => {
    for (const feature of await dirNames(join(root, SCRATCH))) {
      const files = await issueFiles(issuesDir(feature));
      const holders = [
        { id: specId(feature), path: join(featureDir(feature), 'spec.md') },
        ...files.map((f) => ({ id: ticketId(feature, f), path: join(issuesDir(feature), f) })),
      ];
      for (const holder of holders) {
        const data = await readText(holder.path);
        if (data === null) continue;
        const tokens = holder.id === specId(feature)
          ? parseSpec(data.text, feature).blockedBy
          : parseIssue(data.text, holder.id.split('/').pop()!).blockedBy;
        const next: string[] = [];
        let touched = false;
        for (const token of tokens) {
          if ((await resolveToken(feature, token, files)) !== oldId) {
            next.push(token);
            continue;
          }
          touched = true;
          if (newId !== null) next.push(tokenOf(feature, newId));
        }
        if (!touched) continue;
        await writeFile(holder.path, patchLine(data.text, 'Blocked by', blockersValue([...new Set(next)])));
      }
    }
  };

  /** What a feature's folder holds besides spec.md and an empty issues/ (folders end in "/"), sorted. */
  const extraFiles = async (feature: string): Promise<string[]> => {
    const list = async (path: string): Promise<Dirent[]> => {
      try {
        return await readdir(path, { withFileTypes: true });
      } catch (e) {
        if (isNotFound(e)) return [];
        throw e;
      }
    };
    const out: string[] = [];
    for (const d of await list(featureDir(feature))) {
      if (d.name === 'spec.md' && d.isFile()) continue;
      if (d.name === 'issues' && d.isDirectory()) {
        for (const i of await list(issuesDir(feature))) out.push(`issues/${i.name}${i.isDirectory() ? '/' : ''}`);
        continue;
      }
      out.push(`${d.name}${d.isDirectory() ? '/' : ''}`);
    }
    return out.sort();
  };

  /** Removes a folder only when it is empty; anything left in it (notes, other files) keeps it. */
  const removeIfEmpty = async (path: string): Promise<void> => {
    try {
      await rmdir(path);
    } catch (e) {
      const c = (e as { code?: unknown }).code;
      if (c !== 'ENOENT' && c !== 'ENOTEMPTY' && c !== 'EEXIST') throw e;
    }
  };

  const unlinkIfThere = (path: string): Promise<void> =>
    unlink(path).catch((e: unknown) => {
      if (!isNotFound(e)) throw e;
    });

  /**
   * Moves a ticket of another feature, or a feature with no tickets, into `parentId`'s feature as its
   * next ticket. Its blockers are kept (by full id, or by number when they are in the new feature);
   * tasks blocked by it now name its new id.
   */
  const setParent = async (id: string, parentId: string): Promise<Task> => {
    const ref = parseId(id);
    const to = parseId(parentId);
    if (to.kind !== 'parent') throw new TrackerError('INVALID', `A parent must be a feature (spec.md), not a ticket: ${parentId}`);
    if (ref.kind === 'parent' && ref.feature === to.feature) throw new TrackerError('INVALID', `A task cannot be its own parent: ${id}`);
    const task = await get(id);
    if (!(await featureExists(to.feature))) throw new TrackerError('NOT_FOUND', `Parent not found: ${parentId}`);
    if (ref.kind === 'ticket' && ref.feature === to.feature) throw new TrackerError('INVALID', `${id} is already a ticket of ${parentId}`);
    if (ref.kind === 'parent' && (await issueFiles(issuesDir(ref.feature))).length > 0) {
      throw new TrackerError('INVALID', `${id} has tickets of its own; a feature with tickets cannot become a ticket (two levels only)`);
    }
    if (ref.kind === 'parent') {
      // The folder is removed after the move; anything else in it would stay and list as a feature.
      const extra = await extraFiles(ref.feature);
      if (extra.length > 0) {
        throw new TrackerError('INVALID', `${id} cannot become a ticket: its folder also holds ${extra.join(', ')}; move or remove those first`);
      }
    }
    // A synthesized parent (no spec.md) has no text yet.
    const text = task.body === '' ? `# ${task.title}\n` : task.body;
    // Its blockers stay, rewritten from the new feature (a number there, else the full id); its new
    // parent is dropped from them, since a sub-task blocked by its parent would never be unblocked.
    const kept = task.blockedBy.filter((b) => b !== parentId).map((b) => tokenOf(to.feature, b));
    const newId = await writeNextTicket(to.feature, task.title, patchLine(text, 'Blocked by', blockersValue(kept)));
    await repoint(task.id, newId);
    await unlinkIfThere(abs(task.id));
    if (ref.kind === 'parent') {
      await removeIfEmpty(issuesDir(ref.feature));
      await removeIfEmpty(featureDir(ref.feature));
    }
    return get(newId);
  };

  /**
   * A ticket: its file goes and its feature's tickets that listed it lose that blocker. A feature:
   * spec.md, every ticket and the folder go; a folder that holds anything else (notes, a map) is
   * refused before anything is deleted, since what is left would still list as a feature.
   */
  const remove = async (id: string, opts: { withChildren: boolean }): Promise<string[]> => {
    const task = await get(id);
    const ref = parseId(task.id);
    if (ref.kind === 'ticket') {
      await repoint(task.id, null);
      await unlinkIfThere(abs(task.id));
      await removeIfEmpty(issuesDir(ref.feature));
      return [task.id];
    }
    const tickets = await issueFiles(issuesDir(ref.feature));
    if (tickets.length > 0 && !opts.withChildren) {
      throw new TrackerError('INVALID', `${id} has ${tickets.length} sub-task${tickets.length === 1 ? '' : 's'}; delete them with it (withChildren) or move them first`);
    }
    const ticketEntries = new Set(tickets.map((f) => `issues/${f}`));
    const extra = (await extraFiles(ref.feature)).filter((f) => !ticketEntries.has(f));
    if (extra.length > 0) {
      throw new TrackerError('INVALID', `${id} cannot be deleted: its folder also holds ${extra.join(', ')}; move or remove those first`);
    }
    const deleted: string[] = [];
    for (const file of [...tickets.map((f) => ticketId(ref.feature, f)), task.id]) {
      await repoint(file, null);
      await unlinkIfThere(abs(file));
      deleted.push(file);
    }
    await removeIfEmpty(issuesDir(ref.feature));
    await removeIfEmpty(featureDir(ref.feature));
    return deleted;
  };

  /**
   * Moves a ticket out of its feature into a new feature of its own (`.scratch/<slug>/spec.md`).
   * Tasks blocked by it now name the new spec.md; its own blockers are kept by full id, and a
   * feature cannot be claimed, so `claimed` becomes ready-for-agent.
   */
  const removeParent = async (id: string): Promise<Task> => {
    const ref = parseId(id);
    if (ref.kind === 'parent') throw new TrackerError('INVALID', `${id} is a feature; it has no parent to remove`);
    const task = await get(id);
    const feature = await newFeature(task.title);
    const keep = task.blockedBy.length > 0;
    let text = specFromIssue(task.body, task.title, keep);
    if (keep) text = patchLine(text, 'Blocked by', blockersValue(task.blockedBy.map((b) => tokenOf(feature, b))));
    if (task.claimed) text = patchLine(text, 'Status', 'ready-for-agent');
    // The new spec.md is written before the ticket goes: a failure in between leaves the task twice
    // (one copy to delete), never lost. setParent moves files in the same order.
    await writeFile(abs(specId(feature)), text, { flag: 'wx' });
    await repoint(task.id, specId(feature));
    await unlinkIfThere(abs(task.id));
    await removeIfEmpty(issuesDir(ref.feature));
    return get(specId(feature));
  };

  return {
    remove,

    async list() {
      const now = Date.now();
      const out: Task[] = [];
      for (const feature of await dirNames(join(root, SCRATCH))) {
        const files = await issueFiles(issuesDir(feature));
        const parent = await loadParent(feature);
        if (parent !== null && isRecent(parent, now)) out.push(parent);
        for (const file of files) {
          const t = await loadTicket(feature, file, files);
          if (t !== null && isRecent(t, now)) out.push(t);
        }
      }
      return out;
    },

    get,

    create(input) {
      if (typeof input.title !== 'string' || input.title.trim() === '') {
        return Promise.reject(new TrackerError('INVALID', 'Title is required'));
      }
      return input.parentId === undefined ? createParent(input) : createTicket(input, input.parentId);
    },

    setState,

    edit,

    setParent,

    removeParent,

    setType(id, type) {
      return patch(id, 'Type', type.trim());
    },

    async changeLabel() {
      throw new TrackerError('UNSUPPORTED', 'Local tasks do not support labels');
    },

    async addBlocker(id, blockerId) {
      const task = await get(id);
      const blocker = await get(blockerId);
      if (task.id === blocker.id) throw new TrackerError('INVALID', 'A task cannot block itself');
      // A sub-task blocked by its own parent would never be unblocked: the parent waits for it.
      if (task.parentId === blocker.id) throw new TrackerError('INVALID', 'A sub-task cannot be blocked by its parent');
      // Nor the other way round: a feature waits for its tickets to be done anyway.
      if (blocker.parentId === task.id) throw new TrackerError('INVALID', 'A feature cannot be blocked by its own sub-task');
      const seen = new Set<string>();
      const visit = async (at: string): Promise<void> => {
        if (at === task.id) throw new TrackerError('INVALID', 'This dependency would create a cycle');
        if (seen.has(at)) return;
        seen.add(at);
        for (const b of (await get(at)).blockedBy) await visit(b);
      };
      await visit(blocker.id);
      const ids = [...new Set([...task.blockedBy, blocker.id])];
      return patch(task.id, 'Blocked by', blockersValue(ids.map((b) => tokenOf(parseId(task.id).feature, b))));
    },

    async claim(id) {
      if (parseId(id).kind !== 'ticket') throw new TrackerError('INVALID', `Only a ticket can be claimed, not a feature: ${id}`);
      if ((await get(id)).state !== 'ready-for-agent') throw new TrackerError('INVALID', `Only a ready-for-agent task can be claimed: ${id}`);
      return patch(id, 'Status', 'claimed');
    },

    async close(id, opts) {
      const task = await get(id);
      const closed = [await setState(task.id, 'done')];
      if (opts.withChildren && task.kind === 'parent') {
        const { feature } = parseId(task.id);
        for (const file of await issueFiles(issuesDir(feature))) {
          const child = await loadTicket(feature, file);
          if (child !== null && child.state !== 'done') closed.push(await setState(child.id, 'done'));
        }
      }
      return closed;
    },
  };
};
