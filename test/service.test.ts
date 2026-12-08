import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { withAdditionalSources, writeConfig } from '../src/core/config.ts';
import type { Exec, Task } from '../src/core/types.ts';
import { handle } from '../src/service/routes.ts';
import { planBulk, runBulk } from '../src/panel/bulkEdit.ts';
import type { TaskState } from '../src/core/types.ts';

type T = { after: (fn: () => Promise<void>) => void };
type Err = { error: { code: string; message: string } };

const noExec: Exec = async () => {
  throw new Error('exec must not be called');
};
const deps = { exec: noExec };

const tmp = async (t: T): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'icf-service-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};

const local = async (t: T): Promise<string> => {
  const root = await tmp(t);
  await writeConfig(root, 'local');
  return root;
};

test('GET /health answers 200 {}', async () => {
  assert.deepEqual(await handle('GET', '/health', undefined, deps), { status: 200, json: {} });
});

test('add blocker is additive, idempotent, validates cycles and keeps the local body', async t => {
  const directory = await local(t);
  const create = async (input: Record<string, unknown>) => ((await handle('POST', '/tasks/create', { directory, input }, deps)).json as { task: Task }).task;
  const p = await create({ title: 'Group' });
  const a = await create({ title: 'A', parentId: p.id });
  const b = await create({ title: 'B', parentId: p.id });
  const c = await create({ title: 'C', parentId: p.id, blockedBy: [a.id], body: 'Keep this description.' });
  const add = (id: string, blockerId: string) => handle('POST', '/tasks/blocker', { directory, id, blockerId }, deps);
  assert.equal((await add(c.id, b.id)).status, 200);
  assert.equal((await add(c.id, b.id)).status, 200);
  const got = ((await handle('POST', '/tasks/get', { directory, id: c.id }, deps)).json as { task: Task }).task;
  assert.deepEqual(got.blockedBy, [a.id, b.id]);
  assert.match(got.body, /Keep this description/);
  assert.equal((await add(a.id, c.id)).status, 422);
  assert.equal((await add(c.id, c.id)).status, 422);
  const other = await create({ title: 'Other' });
  const elsewhere = await create({ title: 'Elsewhere', parentId: other.id });
  assert.equal((await add(c.id, elsewhere.id)).status, 200); // a ticket of another feature
  assert.equal((await add(c.id, p.id)).status, 422); // its own parent
  assert.equal((await add(c.id, '#1')).status, 422);
  const label = await handle('POST', '/tasks/label', { directory, id: c.id, label: 'urgent', mode: 'add' }, deps);
  assert.equal((label.json as Err).error.code, 'UNSUPPORTED');
});

test('create, list, get, state, type round trip on a local project', async (t) => {
  const directory = await local(t);
  const spec = await handle('POST', '/tasks/create', { directory, input: { title: 'Feature', body: 'Spec.' } }, deps);
  assert.equal(spec.status, 200, JSON.stringify(spec.json));
  const parent = (spec.json as { task: Task }).task;
  assert.equal(parent.kind, 'parent');

  const created = await handle(
    'POST',
    '/tasks/create',
    { directory, input: { title: 'Ticket', parentId: parent.id, state: 'ready-for-agent' } },
    deps,
  );
  assert.equal(created.status, 200, JSON.stringify(created.json));
  const ticket = (created.json as { task: Task }).task;
  assert.equal(ticket.state, 'ready-for-agent');

  const listed = await handle('POST', '/tasks/list', { directory }, deps);
  assert.equal(listed.status, 200);
  assert.deepEqual((listed.json as { tasks: Task[] }).tasks.map((x) => x.id).sort(), [parent.id, ticket.id].sort());

  const moved = await handle('POST', '/tasks/state', { directory, id: ticket.id, state: 'needs-info' }, deps);
  assert.equal(moved.status, 200, JSON.stringify(moved.json));
  assert.equal((moved.json as { task: Task }).task.state, 'needs-info');

  const typed = await handle('POST', '/tasks/type', { directory, id: ticket.id, type: 'bug' }, deps);
  assert.equal(typed.status, 200, JSON.stringify(typed.json));

  const got = await handle('POST', '/tasks/get', { directory, id: ticket.id }, deps);
  assert.equal(got.status, 200);
  const task = (got.json as { task: Task }).task;
  assert.equal(task.state, 'needs-info');
  assert.equal(task.type, 'bug');
});

test('close with children closes the feature and its tickets', async (t) => {
  const directory = await local(t);
  const parent = (
    (await handle('POST', '/tasks/create', { directory, input: { title: 'Feature' } }, deps)).json as { task: Task }
  ).task;
  await handle('POST', '/tasks/create', { directory, input: { title: 'One', parentId: parent.id } }, deps);
  const closed = await handle('POST', '/tasks/close', { directory, id: parent.id, withChildren: true }, deps);
  assert.equal(closed.status, 200, JSON.stringify(closed.json));
  const tasks = (closed.json as { tasks: Task[] }).tasks;
  assert.equal(tasks.length, 2);
  assert.ok(tasks.every((x) => x.state === 'done'));
});

test('bulk state/type writes round trip without closing unselected children or dropping links and queue', async (t) => {
  const directory = await local(t);
  const files = await tmp(t);
  const d = { exec: noExec, linksFile: join(files, 'links.json'), queueFile: join(files, 'queue.json') };
  const call = async (path: string, body: object): Promise<Task> => {
    const result = await handle('POST', path, { directory, ...body }, d);
    if (result.status !== 200) throw new Error(JSON.stringify(result.json));
    return (result.json as { task: Task }).task;
  };
  const parent = await call('/tasks/create', { input: { title: 'Feature', type: 'enhancement' } });
  const child = await call('/tasks/create', { input: { title: 'Child', parentId: parent.id } });
  assert.equal((await handle('POST', '/links/add', { directory, taskId: parent.id, sessionId: 'ses_bulk' }, d)).status, 200);
  assert.equal((await handle('POST', '/queue/add', { directory, entry: { taskId: parent.id, title: 'Feature', prompt: 'p', location: 'project' } }, d)).status, 200);
  let refuseState = true;
  const api = {
    get: (id: string) => call('/tasks/get', { id }),
    setType: (id: string, type: string) => call('/tasks/type', { id, type }),
    setState: (id: string, state: TaskState) => call('/tasks/state', { id, state: refuseState ? 'invalid' : state }),
  };
  const plan = planBulk([parent, child], [parent.id], { type: 'bug', state: 'done', withChildren: false });
  const failed = await runBulk(plan, api, () => {});
  assert.deepEqual(failed.failures.map(f => f.field), ['state']);
  assert.equal((await api.get(parent.id)).type, 'bug');
  refuseState = false;
  assert.equal((await runBulk(plan, api, () => {}, [parent.id])).failures.length, 0);
  assert.equal((await api.get(parent.id)).state, 'done');
  assert.equal((await api.get(child.id)).state, 'needs-triage');
  const links = (await handle('POST', '/links/list', { directory }, d)).json as { links: { taskId: string }[] };
  const queue = (await handle('POST', '/queue/list', { directory }, d)).json as { queue: { taskId: string }[] };
  assert.deepEqual(links.links.map(l => l.taskId), [parent.id]);
  assert.deepEqual(queue.queue.map(q => q.taskId), [parent.id]);
});

test('relative or missing directory is 400 INVALID', async (t) => {
  for (const body of [{ directory: 'relative/dir' }, {}, { directory: 42 }, null, 'text']) {
    const r = await handle('POST', '/tasks/list', body, deps);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal((r.json as Err).error.code, 'INVALID');
  }
  const root = await tmp(t);
  const file = join(root, 'file.txt');
  await writeFile(file, 'x');
  for (const directory of [join(root, 'nope'), file]) {
    const r = await handle('POST', '/tasks/list', { directory }, deps);
    assert.equal(r.status, 400, directory);
    assert.equal((r.json as Err).error.code, 'INVALID');
  }
});

test('unconfigured project: tasks routes are 422 NOT_CONFIGURED, /config/read is 200 with the error', async (t) => {
  const directory = await tmp(t);
  const listed = await handle('POST', '/tasks/list', { directory }, deps);
  assert.equal(listed.status, 422);
  assert.equal((listed.json as Err).error.code, 'NOT_CONFIGURED');

  const read = await handle('POST', '/config/read', { directory }, deps);
  assert.equal(read.status, 200);
  assert.equal((read.json as Err).error.code, 'NOT_CONFIGURED');
});

test('/config/read reports UNSUPPORTED with 200', async (t) => {
  const directory = await tmp(t);
  await handle('POST', '/config/init', { directory, tracker: 'local' }, deps);
  await writeFile(join(directory, 'docs/agents/issue-tracker.md'), '# Issue tracker: Jira\n');
  const read = await handle('POST', '/config/read', { directory }, deps);
  assert.equal(read.status, 200);
  assert.equal((read.json as Err).error.code, 'UNSUPPORTED');
});

test('/config/init writes the config and /config/read returns it', async (t) => {
  const directory = await tmp(t);
  const init = await handle('POST', '/config/init', { directory, tracker: 'local' }, deps);
  assert.equal(init.status, 200, JSON.stringify(init.json));
  assert.equal((init.json as { config: { primary: string } }).config.primary, 'local');
  const read = await handle('POST', '/config/read', { directory }, deps);
  assert.equal(read.status, 200);
  const config = (read.json as { config: { primary: string; labels: Record<string, string> } }).config;
  assert.equal(config.primary, 'local');
  assert.equal(config.labels['ready-for-agent'], 'ready-for-agent');

  const other = await handle('POST', '/config/init', { directory, tracker: 'github' }, deps);
  assert.equal(other.status, 422);
  assert.equal((other.json as Err).error.code, 'INVALID');
});

test('bad parameters are 400 INVALID', async (t) => {
  const directory = await local(t);
  const cases: Array<[string, unknown]> = [
    ['/config/init', { directory, tracker: 'jira' }],
    ['/tasks/get', { directory }],
    ['/tasks/get', { directory, id: '' }],
    ['/tasks/create', { directory }],
    ['/tasks/create', { directory, input: { title: '  ' } }],
    ['/tasks/create', { directory, input: { title: 'x', state: 'doing' } }],
    ['/tasks/create', { directory, input: { title: 'x', blockedBy: 'a' } }],
    ['/tasks/state', { directory, id: 'x', state: 'in-progress' }],
    ['/tasks/type', { directory, id: 'x', type: '' }],
    ['/tasks/close', { directory, id: 'x', withChildren: 'yes' }],
  ];
  for (const [path, body] of cases) {
    const r = await handle('POST', path, body, deps);
    assert.equal(r.status, 400, `${path} ${JSON.stringify(body)}`);
    assert.equal((r.json as Err).error.code, 'INVALID');
  }
});

test('TrackerError is 422, anything else 500', async (t) => {
  const directory = await local(t);
  const missing = await handle('POST', '/tasks/get', { directory, id: '.scratch/nope/issues/01-x.md' }, deps);
  assert.equal(missing.status, 422);
  assert.equal((missing.json as Err).error.code, 'NOT_FOUND');

  const gh = await tmp(t);
  await writeConfig(gh, 'github');
  const boom: Exec = async () => {
    throw new Error('boom');
  };
  const failed = await handle('POST', '/tasks/list', { directory: gh }, { exec: boom });
  assert.equal(failed.status, 500);
  assert.equal((failed.json as Err).error.code, 'FAILED');
  assert.match((failed.json as Err).error.message, /boom/);
});

test('unknown route is 404, wrong method 405', async () => {
  assert.equal((await handle('GET', '/nope', undefined, deps)).status, 404);
  assert.equal((await handle('GET', '/tasks/list', undefined, deps)).status, 405);
  assert.equal((await handle('POST', '/health', {}, deps)).status, 405);
});

test('GET /cli answers an absolute path to the built CLI; deps can override it', async () => {
  const r = await handle('GET', '/cli', undefined, deps);
  assert.equal(r.status, 200);
  const path = (r.json as { path: string }).path;
  assert.ok(isAbsolute(path));
  assert.match(path, /build[\\/]cli[\\/]task-board\.mjs$/);
  const o = await handle('GET', '/cli', undefined, { exec: noExec, cliPath: '/opt/x/task-board.mjs' });
  assert.deepEqual(o.json, { path: '/opt/x/task-board.mjs' });
});

// --- Setup wizard: /config/detect and /config/init for GitHub ---

const gitExec = (stdout: string, code = 0): { exec: Exec; calls: string[][] } => {
  const calls: string[][] = [];
  const exec: Exec = async (cmd, args) => {
    calls.push([cmd, ...args]);
    return { code, stdout, stderr: code === 0 ? '' : 'fatal: not a git repository' };
  };
  return { exec, calls };
};

test('/config/detect prefers origin, falls back to the first github.com remote, else null', async (t) => {
  const directory = await tmp(t);
  const cases: Array<[string, number, string | null]> = [
    [
      'upstream\thttps://github.com/up/r.git (fetch)\nupstream\thttps://github.com/up/r.git (push)\n' +
        'origin\tgit@github.com:me/r.git (fetch)\norigin\tgit@github.com:me/r.git (push)\n',
      0,
      'git@github.com:me/r.git',
    ],
    [
      'origin\thttps://gitlab.com/me/r.git (fetch)\nfork\tssh://git@github.com/me/fork.git (fetch)\n',
      0,
      'ssh://git@github.com/me/fork.git',
    ],
    ['origin\thttps://gitlab.com/me/r.git (fetch)\n', 0, null],
    ['', 0, null],
    ['', 128, null],
    ['origin\thttps://notgithub.com/me/r.git (fetch)\n', 0, null],
    ['origin\thttps://user:ghp_secret@github.com/o/r.git (fetch)\n', 0, 'https://github.com/o/r.git'],
    ['origin\thttps://ghp_token@github.com/o/r (fetch)\n', 0, 'https://github.com/o/r'],
  ];
  for (const [stdout, code, remote] of cases) {
    const { exec, calls } = gitExec(stdout, code);
    const r = await handle('POST', '/config/detect', { directory }, { exec });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, { remote }, stdout);
    assert.deepEqual(calls, [['git', 'remote', '-v']]);
  }
});

test('/config/detect on a real repo with and without a remote', async (t) => {
  const { realExec } = await import('../src/core/exec.ts');
  const real = { exec: realExec };
  const plain = await tmp(t);
  assert.deepEqual((await handle('POST', '/config/detect', { directory: plain }, real)).json, { remote: null });

  const repo = await tmp(t);
  assert.equal((await realExec('git', ['init', '-q'], { cwd: repo })).code, 0);
  assert.deepEqual((await handle('POST', '/config/detect', { directory: repo }, real)).json, { remote: null });
  await realExec('git', ['remote', 'add', 'origin', 'https://github.com/o/r.git'], { cwd: repo });
  assert.deepEqual((await handle('POST', '/config/detect', { directory: repo }, real)).json, {
    remote: 'https://github.com/o/r.git',
  });
});

test('/project/of: the project a worktree was made from, also through a symlink and for a project inside the repository', async (t) => {
  const { realExec } = await import('../src/core/exec.ts');
  const { realpath, symlink } = await import('node:fs/promises');
  const real = { exec: realExec };
  const root = await realpath(await tmp(t));
  const repo = join(root, 'repo');
  const other = join(root, 'other');
  const worktree = join(root, 'elsewhere', 'wt');
  await mkdir(join(repo, 'packages', 'x'), { recursive: true });
  await mkdir(join(repo, 'packages', 'y'), { recursive: true });
  await mkdir(other);
  const git = async (...args: string[]): Promise<void> => {
    const r = await realExec('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: repo });
    assert.equal(r.code, 0, r.stderr);
  };
  await git('init', '-q');
  await git('commit', '-q', '--allow-empty', '-m', 'init');
  await git('worktree', 'add', '-q', '-b', 'side', worktree);
  await mkdir(join(worktree, 'src'));
  const link = join(root, 'link');
  await symlink(repo, link);
  const of = async (directory: string, candidates: string[]): Promise<unknown> =>
    (await handle('POST', '/project/of', { directory, candidates }, real)).json;

  assert.deepEqual(await of(worktree, [other, repo]), { project: repo });
  assert.deepEqual(await of(join(worktree, 'src'), [other, repo]), { project: repo });
  assert.deepEqual(await of(repo, [other, repo]), { project: repo });
  assert.deepEqual(await of(worktree, [other, link]), { project: link }, 'a symlinked project is answered as given');
  assert.deepEqual(await of(worktree, [other, join(repo, 'packages', 'x')]), { project: join(repo, 'packages', 'x') });
  assert.deepEqual(await of(worktree, [join(repo, 'packages', 'x'), join(repo, 'packages', 'y')]), { project: null }, 'two projects inside: no guess');
  assert.deepEqual(await of(worktree, [other, join(root, 'missing')]), { project: null });
  assert.deepEqual(await of(other, [other, repo]), { project: null }, 'outside git');
  assert.equal((await handle('POST', '/project/of', { directory: worktree, candidates: ['relative'] }, real)).status, 400);
});

test('/project/of: a bare repository has no main checkout', async (t) => {
  const directory = await tmp(t);
  const { exec, calls } = gitExec('/srv/repo.git\n');
  assert.deepEqual((await handle('POST', '/project/of', { directory, candidates: [directory] }, { exec })).json, { project: null });
  assert.deepEqual(calls, [['git', 'rev-parse', '--path-format=absolute', '--git-common-dir']]);
});

test('/config/init github: a failed gh preflight is 422 and writes nothing', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const cases: Array<[Parameters<typeof fakeGh>[1], string, RegExp]> = [
    [{ version: null }, 'GH_MISSING', /brew install gh/],
    [{ version: '2.50.0' }, 'GH_OLD', /brew upgrade gh/],
    [{ authed: false }, 'GH_AUTH', /gh auth login/],
  ];
  for (const [options, code, fix] of cases) {
    const directory = await tmp(t);
    const gh = fakeGh([], options);
    const r = await handle('POST', '/config/init', { directory, tracker: 'github' }, { exec: gh.exec });
    assert.equal(r.status, 422, code);
    assert.equal((r.json as Err).error.code, code);
    assert.match((r.json as Err).error.message, fix);
    const read = await handle('POST', '/config/read', { directory }, deps);
    assert.equal((read.json as Err).error.code, 'NOT_CONFIGURED', code);
    assert.ok(!gh.calls.some((c) => c[1] === 'label'), `${code}: no label calls`);
  }
});

test('/config/init github without a github.com remote is 422 INVALID and writes nothing', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  for (const remote of [null, 'https://gitlab.com/me/r.git']) {
    const directory = await tmp(t);
    const gh = fakeGh([], { remote });
    const r = await handle('POST', '/config/init', { directory, tracker: 'github' }, { exec: gh.exec });
    assert.equal(r.status, 422, String(remote));
    assert.equal((r.json as Err).error.code, 'INVALID');
    assert.equal((r.json as Err).error.message, 'This folder has no GitHub remote; add one or choose Local');
    const read = await handle('POST', '/config/read', { directory }, deps);
    assert.equal((read.json as Err).error.code, 'NOT_CONFIGURED');
    assert.ok(!gh.calls.some((c) => c[0] === 'gh' && c[1] === 'label'), 'no label calls');
  }
});

test('/config/init github writes the config and creates only the missing labels', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const directory = await tmp(t);
  const gh = fakeGh([], { labels: ['bug', 'needs-info'] });
  const r = await handle('POST', '/config/init', { directory, tracker: 'github' }, { exec: gh.exec });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal((r.json as { config: { primary: string } }).config.primary, 'github');
  const created = gh.calls.filter((c) => c[1] === 'label' && c[2] === 'create').map((c) => c[3]);
  assert.deepEqual(created.sort(), ['enhancement', 'needs-triage', 'ready-for-agent', 'ready-for-human', 'wontfix']);
  assert.equal(gh.calls.filter((c) => c[1] === '--version').length, 1, 'one preflight');
  assert.deepEqual(
    [...gh.labels].sort(),
    ['bug', 'enhancement', 'needs-info', 'needs-triage', 'ready-for-agent', 'ready-for-human', 'wontfix'],
  );
});

test('/config/init github uses the label strings from triage-labels.md', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const { mkdir } = await import('node:fs/promises');
  const directory = await tmp(t);
  await mkdir(join(directory, 'docs/agents'), { recursive: true });
  await writeFile(join(directory, 'docs/agents/triage-labels.md'), '| Role | Label |\n|---|---|\n| ready-for-agent | agent-ready |\n');
  const gh = fakeGh([]);
  const r = await handle('POST', '/config/init', { directory, tracker: 'github' }, { exec: gh.exec });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.ok(gh.labels.has('agent-ready'));
  assert.ok(!gh.labels.has('ready-for-agent'));
});

test('/config/init github on a project already set up for local is 422 INVALID without calling gh', async (t) => {
  const directory = await local(t);
  const r = await handle('POST', '/config/init', { directory, tracker: 'github' }, deps);
  assert.equal(r.status, 422);
  assert.equal((r.json as Err).error.code, 'INVALID');
  assert.match((r.json as Err).error.message, /local/);
});

test('POST /tasks/state changes exactly one line of a local issue file', async (t) => {
  const directory = await local(t);
  const id = '.scratch/feature/issues/01-thing.md';
  const before = [
    '# 01: Thing',
    '',
    '**What to build:** a thing, with *markdown* that must survive.',
    '',
    '**Blocked by:** None (can start immediately)',
    '',
    '**Status:** needs-triage',
    '',
    '- [ ] Criterion one',
    '- [ ] Criterion two',
    '',
  ].join('\n');
  await mkdir(join(directory, '.scratch', 'feature', 'issues'), { recursive: true });
  await writeFile(join(directory, ...id.split('/')), before);

  const moved = await handle('POST', '/tasks/state', { directory, id, state: 'ready-for-agent' }, deps);
  assert.equal(moved.status, 200, JSON.stringify(moved.json));

  const a = before.split('\n');
  const b = (await readFile(join(directory, ...id.split('/')), 'utf8')).split('\n');
  assert.equal(b.length, a.length);
  const changed = a.map((line, i) => i).filter((i) => a[i] !== b[i]);
  assert.deepEqual(changed, [6]);
  assert.equal(b[6], '**Status:** ready-for-agent');
});

test('POST /tasks/edit changes the title and description; bad parameters are 400', async (t) => {
  const directory = await local(t);
  const spec = (await handle('POST', '/tasks/create', { directory, input: { title: 'Feature' } }, deps)).json as { task: Task };
  const edited = await handle('POST', '/tasks/edit', { directory, id: spec.task.id, title: 'Renamed', body: 'Now with text.' }, deps);
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  const task = (edited.json as { task: Task }).task;
  assert.equal(task.id, spec.task.id);
  assert.equal(task.title, 'Renamed');
  assert.match(task.body, /Now with text\./);
  const none = await handle('POST', '/tasks/edit', { directory, id: spec.task.id }, deps);
  assert.equal(none.status, 400);
  const bad = await handle('POST', '/tasks/edit', { directory, id: spec.task.id, body: 3 }, deps);
  assert.equal(bad.status, 400);
  const blank = await handle('POST', '/tasks/edit', { directory, id: spec.task.id, title: ' ' }, deps);
  assert.equal(blank.status, 422);
  assert.equal((blank.json as Err).error.code, 'INVALID');
});

test('POST /tasks/delete deletes a feature with its tickets and drops their session links and queue entries', async (t) => {
  const directory = await local(t);
  const files = await tmp(t);
  const d = { exec: noExec, linksFile: join(files, 'links.json'), queueFile: join(files, 'queue.json') };
  const spec = ((await handle('POST', '/tasks/create', { directory, input: { title: 'Feature' } }, d)).json as { task: Task }).task;
  const ticket = ((await handle('POST', '/tasks/create', { directory, input: { title: 'Ticket', parentId: spec.id } }, d)).json as { task: Task }).task;
  const keep = ((await handle('POST', '/tasks/create', { directory, input: { title: 'Other' } }, d)).json as { task: Task }).task;
  for (const taskId of [ticket.id, keep.id]) {
    assert.equal((await handle('POST', '/links/add', { directory, taskId, sessionId: `ses_${taskId.length}` }, d)).status, 200);
    const entry = { taskId, title: 't', prompt: 'p', location: 'project' };
    assert.equal((await handle('POST', '/queue/add', { directory, entry }, d)).status, 200);
  }
  const alone = await handle('POST', '/tasks/delete', { directory, id: spec.id }, d);
  assert.equal(alone.status, 422);
  const r = await handle('POST', '/tasks/delete', { directory, id: spec.id, withChildren: true }, d);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual((r.json as { deleted: string[] }).deleted, [ticket.id, spec.id]);
  const links = (await handle('POST', '/links/list', { directory }, d)).json as { links: { taskId: string }[] };
  assert.deepEqual(links.links.map((l) => l.taskId), [keep.id]);
  const queue = (await handle('POST', '/queue/list', { directory }, d)).json as { queue: { taskId: string }[] };
  assert.deepEqual(queue.queue.map((e) => e.taskId), [keep.id]);
  assert.equal((await handle('POST', '/tasks/delete', { directory, id: keep.id, withChildren: 'yes' }, d)).status, 400);
});

test('POST /tasks/delete: a failing session-link cleanup is logged and the queue entry still goes', async (t) => {
  const directory = await local(t);
  const files = await tmp(t);
  // A folder where the links file should be: reading it fails.
  const linksFile = join(files, 'links.json');
  await mkdir(linksFile);
  const logged: string[] = [];
  const d = { exec: noExec, linksFile, queueFile: join(files, 'queue.json'), log: (m: string) => logged.push(m) };
  const task = ((await handle('POST', '/tasks/create', { directory, input: { title: 'Feature' } }, d)).json as { task: Task }).task;
  const entry = { taskId: task.id, title: 't', prompt: 'p', location: 'project' };
  assert.equal((await handle('POST', '/queue/add', { directory, entry }, d)).status, 200);
  const r = await handle('POST', '/tasks/delete', { directory, id: task.id }, d);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const queue = (await handle('POST', '/queue/list', { directory }, d)).json as { queue: { taskId: string }[] };
  assert.deepEqual(queue.queue, []);
  assert.equal(logged.length, 1);
  assert.match(logged[0]!, /session links/);
});

test('/config/read names the sources, the primary one and their capabilities', async (t) => {
  const directory = await local(t);
  const one = (await handle('POST', '/config/read', { directory }, deps)).json as {
    config: { primary: string; sources: { id: string; label: string; capabilities: Record<string, boolean> }[] };
  };
  assert.equal(one.config.primary, 'local');
  assert.deepEqual(one.config.sources.map((s) => s.id), ['local']);

  const path = join(directory, 'docs/agents/issue-tracker.md');
  await writeFile(path, withAdditionalSources(await readFile(path, 'utf8'), ['github']));
  const two = (await handle('POST', '/config/read', { directory }, deps)).json as typeof one;
  assert.equal(two.config.primary, 'local');
  assert.deepEqual(two.config.sources.map((s) => [s.id, s.label]), [['local', 'Local'], ['github', 'GitHub']]);
  assert.equal(two.config.sources[1]!.capabilities.subtasks, true);
});

test('/config/read lists every supported source as known, and an unknown additional source is a warning, not an error', async (t) => {
  const directory = await local(t);
  const path = join(directory, 'docs/agents/issue-tracker.md');
  await writeFile(path, `${await readFile(path, 'utf8')}\n## Additional sources\n\n- \`jira\`: later\n`);
  const read = await handle('POST', '/config/read', { directory }, deps);
  assert.equal(read.status, 200);
  const { config } = read.json as { config: { sources: { id: string }[]; known: { id: string; label: string }[]; warnings: string[] } };
  assert.deepEqual(config.sources.map((s) => s.id), ['local']);
  assert.deepEqual(config.known.map((s) => [s.id, s.label]), [['local', 'Local'], ['github', 'GitHub']]);
  assert.match(config.warnings[0]!, /jira/);
});

test('/tasks/list returns the tasks of working sources and the errors of failing ones', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const directory = await local(t);
  const path = join(directory, 'docs/agents/issue-tracker.md');
  await writeFile(path, withAdditionalSources(await readFile(path, 'utf8'), ['github']));
  await handle('POST', '/tasks/create', { directory, input: { title: 'Private' } }, deps);

  const ok = await handle('POST', '/tasks/list', { directory }, { exec: fakeGh([{ number: 3, title: 'Public' }]).exec });
  assert.equal(ok.status, 200);
  const both = ok.json as { tasks: Task[]; errors: unknown[] };
  assert.deepEqual(both.tasks.map((x) => x.source).sort(), ['github', 'local']);
  assert.deepEqual(both.errors, []);

  const down = await handle('POST', '/tasks/list', { directory }, { exec: fakeGh([], { authed: false }).exec });
  assert.equal(down.status, 200);
  const partial = down.json as { tasks: Task[]; errors: { source: string; code: string; availability: string }[] };
  assert.deepEqual(partial.tasks.map((x) => x.title), ['Private']);
  assert.deepEqual(partial.errors.map((e) => [e.source, e.code, e.availability]), [['github', 'GH_AUTH', 'needs-login']]);
});

test('/tasks/create takes an optional source; without it the task goes to the primary source', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const directory = await local(t);
  const path = join(directory, 'docs/agents/issue-tracker.md');
  await writeFile(path, withAdditionalSources(await readFile(path, 'utf8'), ['github']));
  const gh = fakeGh([{ number: 3, title: 'Public' }]);
  const ghDeps = { exec: gh.exec };

  const primary = await handle('POST', '/tasks/create', { directory, input: { title: 'Private' } }, ghDeps);
  assert.equal(primary.status, 200, JSON.stringify(primary.json));
  assert.equal((primary.json as { task: Task }).task.source, 'local');

  const shared = await handle('POST', '/tasks/create', { directory, input: { title: 'Shared', source: 'github' } }, ghDeps);
  assert.equal(shared.status, 200, JSON.stringify(shared.json));
  assert.equal((shared.json as { task: Task }).task.source, 'github');

  const clash = await handle('POST', '/tasks/create', { directory, input: { title: 'X', parentId: '#3', source: 'local' } }, ghDeps);
  assert.equal(clash.status, 422, JSON.stringify(clash.json));
  assert.equal((clash.json as Err).error.code, 'INVALID');

  const bad = await handle('POST', '/tasks/create', { directory, input: { title: 'X', source: 42 } }, ghDeps);
  assert.equal(bad.status, 400);
  assert.equal((bad.json as Err).error.code, 'INVALID');
});

test('POST /tasks/publish publishes a local task to GitHub and closes it; a partial failure is 422 naming what was created', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const directory = await local(t);
  const path = join(directory, 'docs/agents/issue-tracker.md');
  await writeFile(path, withAdditionalSources(await readFile(path, 'utf8'), ['github']));
  const gh = fakeGh([], { failCreate: (title) => title === 'Broken' });
  const d = { exec: gh.exec };
  const create = async (input: Record<string, unknown>) =>
    ((await handle('POST', '/tasks/create', { directory, input }, d)).json as { task: Task }).task;

  const spec = await create({ title: 'Feature', body: 'Spec.' });
  await create({ title: 'Ticket', parentId: spec.id });
  const r = await handle('POST', '/tasks/publish', { directory, id: spec.id, to: 'github' }, d);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const out = r.json as { issue: Task; subIssues: { from: string; task: Task }[]; closed: Task[] };
  assert.equal(out.issue.id, '#1');
  assert.deepEqual(out.subIssues.map((s) => s.task.id), ['#2']);
  assert.ok(out.closed.every((x) => x.state === 'done'));

  const broken = await create({ title: 'Other' });
  await create({ title: 'Broken', parentId: broken.id });
  const partial = await handle('POST', '/tasks/publish', { directory, id: broken.id }, d);
  assert.equal(partial.status, 422);
  assert.equal((partial.json as Err).error.code, 'FAILED');
  assert.match((partial.json as Err).error.message, /#3 \(Other\)/);

  assert.equal((await handle('POST', '/tasks/publish', { directory, id: broken.id, to: 'jira' }, d)).status, 400);
});

// --- Settings → Sources: /config/sources ---

type Sourced = { config: { primary: string; sources: Array<{ id: string; label: string }> } };
const trackerText = (directory: string): Promise<string> => readFile(join(directory, 'docs/agents/issue-tracker.md'), 'utf8');

test('/config/sources adds github to a local project: the same file the CLI writes, gh checked and labels made', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const { main } = await import('../src/cli/main.ts');
  const directory = await local(t);
  const gh = fakeGh([], { labels: [] });
  const r = await handle('POST', '/config/sources', { directory, change: { add: 'github' } }, { exec: gh.exec });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const config = (r.json as Sourced).config;
  assert.equal(config.primary, 'local');
  assert.deepEqual(config.sources.map((s) => s.id), ['local', 'github']);
  assert.ok(gh.calls.some((c) => c[1] === 'label' && c[2] === 'create'), 'labels created');

  const viaCli = await local(t);
  const code = await main(['init', '--add', 'github'], { stdout: () => {}, stderr: () => {}, cwd: viaCli, exec: noExec });
  assert.equal(code, 0);
  assert.equal(await trackerText(directory), await trackerText(viaCli));
});

test('/config/sources adding github without a GitHub remote or with gh logged out writes nothing', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  for (const [options, code] of [[{ remote: null }, 'INVALID'], [{ authed: false }, 'GH_AUTH']] as const) {
    const directory = await local(t);
    const before = await trackerText(directory);
    const r = await handle('POST', '/config/sources', { directory, change: { add: 'github' } }, { exec: fakeGh([], options).exec });
    assert.equal(r.status, 422, code);
    assert.equal((r.json as Err).error.code, code);
    assert.equal(await trackerText(directory), before);
  }
});

test('/config/sources: a github project adds local, makes it primary, and removes github without touching any issue', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const directory = await tmp(t);
  await writeConfig(directory, 'github');
  const gh = fakeGh([{ number: 7, title: 'Shared', labels: [] }]);
  const call = (change: unknown) => handle('POST', '/config/sources', { directory, change }, { exec: gh.exec });

  assert.equal((await call({ add: 'local' })).status, 200);
  const primary = await call({ primary: 'local' });
  assert.equal(primary.status, 200, JSON.stringify(primary.json));
  assert.deepEqual((primary.json as Sourced).config.sources.map((s) => s.id), ['local', 'github']);
  const removed = await call({ remove: 'github' });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.deepEqual((removed.json as Sourced).config.sources.map((s) => s.id), ['local']);
  assert.ok(
    !gh.calls.some((c) => c[0] === 'gh' && c[1] === 'issue' && ['close', 'delete', 'edit'].includes(c[2]!)),
    'no issue was changed',
  );
  const listed = await handle('POST', '/tasks/list', { directory }, { exec: gh.exec });
  assert.deepEqual((listed.json as { tasks: Task[] }).tasks, [], 'github tasks are no longer shown');
});

test('/config/sources removing local keeps its .scratch files', async (t) => {
  const { fakeGh } = await import('./fakeGh.ts');
  const directory = await tmp(t);
  await writeConfig(directory, 'github');
  await writeFile(join(directory, 'docs/agents/issue-tracker.md'), withAdditionalSources(await trackerText(directory), ['local']));
  const gh = fakeGh([]);
  await mkdir(join(directory, '.scratch/mine'), { recursive: true });
  await writeFile(join(directory, '.scratch/mine/spec.md'), '# Mine\n');
  const r = await handle('POST', '/config/sources', { directory, change: { remove: 'local' } }, { exec: gh.exec });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(await readFile(join(directory, '.scratch/mine/spec.md'), 'utf8'), '# Mine\n');
});

test('/config/sources over a hand-edited template asks to confirm, and force goes ahead', async (t) => {
  const directory = await local(t);
  const edited = `${(await trackerText(directory)).replace('One feature per directory', 'One feature per folder')}`;
  await writeFile(join(directory, 'docs/agents/issue-tracker.md'), edited);
  const { fakeGh } = await import('./fakeGh.ts');
  const exec = fakeGh([]).exec;
  const asked = await handle('POST', '/config/sources', { directory, change: { primary: 'github' } }, { exec });
  assert.equal(asked.status, 200, JSON.stringify(asked.json));
  assert.match((asked.json as { confirm: string }).confirm, /edited by hand/);
  assert.equal(await trackerText(directory), edited);
  const forced = await handle('POST', '/config/sources', { directory, change: { primary: 'github' }, force: true }, { exec });
  assert.equal(forced.status, 200, JSON.stringify(forced.json));
  assert.equal((forced.json as Sourced).config.primary, 'github');
});

test('/config/sources primary change: the question and the answer name the sections added by hand it keeps', async (t) => {
  const directory = await local(t);
  const text = (await trackerText(directory)).replace('## When a skill says', '## Our numbering\n\nFrom 10.\n\n## When a skill says');
  await writeFile(join(directory, 'docs/agents/issue-tracker.md'), text);
  const { fakeGh } = await import('./fakeGh.ts');
  const exec = fakeGh([]).exec;
  const asked = await handle('POST', '/config/sources', { directory, change: { primary: 'github' } }, { exec });
  const confirm = (asked.json as { confirm: string }).confirm;
  assert.match(confirm, /wherever/);
  assert.match(confirm, /"Our numbering".*may still describe Local/s);
  const forced = await handle('POST', '/config/sources', { directory, change: { primary: 'github' }, force: true }, { exec });
  assert.equal(forced.status, 200, JSON.stringify(forced.json));
  const json = forced.json as Sourced & { warning?: string };
  assert.match(json.warning ?? '', /"Our numbering".*may still describe Local/s);
  assert.equal('keptSections' in json.config, false, 'the config answer stays as /config/read gives it');

  const plain = await local(t);
  const added = await handle('POST', '/config/sources', { directory: plain, change: { add: 'github' } }, { exec });
  assert.equal('warning' in (added.json as object), false);
});

test('/config/sources rejects a bad change with 400 and removing the primary with 422', async (t) => {
  const directory = await local(t);
  for (const change of [undefined, {}, { add: 'jira' }, { add: 'github', remove: 'local' }, 'github']) {
    const r = await handle('POST', '/config/sources', { directory, change }, deps);
    assert.equal(r.status, 400, JSON.stringify(change));
  }
  const primary = await handle('POST', '/config/sources', { directory, change: { remove: 'local' } }, deps);
  assert.equal(primary.status, 422);
  assert.equal((primary.json as Err).error.code, 'INVALID');
});
