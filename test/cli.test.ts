import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { main } from '../src/cli/main.ts';
import type { CliIO } from '../src/cli/main.ts';
import { withAdditionalSources, writeConfig } from '../src/core/config.ts';
import { TEMPLATES } from '../src/core/templates/index.ts';
import { fakeGh, type FakeGhOptions } from './fakeGh.ts';
import { createLocalTracker } from '../src/core/localTracker.ts';
import type { Exec, Task } from '../src/core/types.ts';

type Run = { code: number; out: string; err: string };
type T = { after: (fn: () => Promise<void>) => void };

const noExec: Exec = async () => {
  throw new Error('exec must not be called');
};

const run = async (argv: string[], cwd: string, stdin?: CliIO['stdin']): Promise<Run> => {
  let out = '';
  let err = '';
  const code = await main(argv, {
    stdout: (s) => void (out += s),
    stderr: (s) => void (err += s),
    stdin,
    cwd,
    exec: noExec,
  });
  return { code, out, err };
};

const tmp = async (t: T): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'icf-cli-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
};

/** Local project with one feature: 01 ready, 02 ready but blocked by 01, 03 ready and unblocked. */
const project = async (t: T): Promise<{ root: string; spec: string; ids: string[] }> => {
  const root = await tmp(t);
  await writeConfig(root, 'local');
  const tracker = createLocalTracker(root);
  const spec = (await tracker.create({ title: 'Feature', body: 'Spec.' })).id;
  const a = await tracker.create({ title: 'First', parentId: spec, state: 'needs-info' });
  const b = await tracker.create({ title: 'Second', parentId: spec, state: 'ready-for-agent', blockedBy: [a.id] });
  const c = await tracker.create({ title: 'Third', parentId: spec, state: 'ready-for-agent' });
  return { root, spec, ids: [a.id, b.id, c.id] };
};

const json = <V>(r: Run): V => JSON.parse(r.out) as V;

test('create then list --json shows the new task', async (t) => {
  const root = await tmp(t);
  await writeConfig(root, 'local');
  const parent = await run(['create', '--title', 'My feature', '--json'], root);
  assert.equal(parent.code, 0, parent.err);
  const spec = json<Task>(parent);
  assert.equal(spec.kind, 'parent');

  const child = await run(
    ['create', '--title', 'Do it', '--parent', spec.id, '--type', 'bug', '--state', 'ready-for-agent', '--body-file', '-', '--json'],
    root,
    () => 'What to build: it.\n\n- [ ] works\n',
  );
  assert.equal(child.code, 0, child.err);
  const ticket = json<Task>(child);
  assert.equal(ticket.title, 'Do it');
  assert.equal(ticket.type, 'bug');
  assert.equal(ticket.state, 'ready-for-agent');
  assert.match(ticket.body, /- \[ \] works/);

  const list = await run(['list', '--json'], root);
  assert.equal(list.code, 0);
  assert.deepEqual(json<Task[]>(list).map((x) => x.id), [spec.id, ticket.id]);
});

test('--dir points at another project and human output is one line per task', async (t) => {
  const { root, spec, ids } = await project(t);
  const elsewhere = await tmp(t);
  const r = await run(['list', '--dir', root], elsewhere);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(r.out.trimEnd().split('\n'), [
    `${spec}  [needs-triage]  Feature`,
    `${ids[0]}  [needs-info]  First`,
    `${ids[1]}  [ready-for-agent]  Second`,
    `${ids[2]}  [ready-for-agent]  Third`,
  ]);
});

test('body file is read relative to cwd and stdin may be a stream', async (t) => {
  const { root, spec } = await project(t);
  await writeFile(join(root, 'body.md'), 'From a file.\n');
  const fromFile = await run(['create', '--title', 'F', '--parent', spec, '--body-file', 'body.md', '--json'], root);
  assert.equal(fromFile.code, 0, fromFile.err);
  assert.match(json<Task>(fromFile).body, /From a file\./);
  const fromStream = await run(
    ['create', '--title', 'S', '--parent', spec, '--body-file', '-', '--json'],
    root,
    Readable.from(['From ', 'stdin.\n']),
  );
  assert.equal(fromStream.code, 0, fromStream.err);
  assert.match(json<Task>(fromStream).body, /From stdin\./);
});

test('next skips a ticket blocked by an open one', async (t) => {
  const { root, ids } = await project(t);
  const r = await run(['next', '--json'], root);
  assert.equal(r.code, 0, r.err);
  assert.equal(json<Task>(r).id, ids[2]);
  const human = await run(['next'], root);
  assert.equal(human.out, `${ids[2]}  Third\n`);
});

test('a blocker that is done no longer blocks; next exits 3 when nothing is ready', async (t) => {
  const { root, ids } = await project(t);
  assert.equal((await run(['state', ids[0]!, 'done'], root)).code, 0);
  assert.equal(json<Task>(await run(['next', '--json'], root)).id, ids[1]);
  assert.equal((await run(['state', ids[1]!, 'ready-for-human'], root)).code, 0);
  assert.equal((await run(['state', ids[2]!, 'wontfix'], root)).code, 0);
  const none = await run(['next'], root);
  assert.equal(none.code, 3);
  assert.equal(none.out, '');
  assert.match(none.err, /no ready/i);
});

test('state x done then list --ready omits it', async (t) => {
  const { root, ids } = await project(t);
  const before = await run(['list', '--ready', '--json'], root);
  assert.deepEqual(json<Task[]>(before).map((x) => x.id), [ids[2]]);
  const st = await run(['state', ids[2]!, 'done', '--json'], root);
  assert.equal(st.code, 0, st.err);
  assert.equal(json<Task>(st).state, 'done');
  const after = await run(['list', '--ready', '--json'], root);
  assert.deepEqual(json<Task[]>(after), []);
});

test('list --state filters by state', async (t) => {
  const { root, ids } = await project(t);
  const r = await run(['list', '--state', 'ready-for-agent', '--json'], root);
  assert.deepEqual(json<Task[]>(r).map((x) => x.id), [ids[1], ids[2]]);
});

test('list --state ready-for-agent --ready judges blockers against the unfiltered list', async (t) => {
  const { root, ids } = await project(t);
  const r = await run(['list', '--state', 'ready-for-agent', '--ready', '--json'], root);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(json<Task[]>(r).map((x) => x.id), [ids[2]]);
});

test('create --blocked-by (repeatable, comma-separated) is skipped by next while a blocker is open', async (t) => {
  const { root, spec, ids } = await project(t);
  assert.equal((await run(['state', ids[2]!, 'wontfix'], root)).code, 0);
  const r = await run(
    ['create', '--title', 'Fourth', '--parent', spec, '--state', 'ready-for-agent',
      '--blocked-by', `${ids[0]},${ids[1]}`, '--blocked-by', ids[2]!, '--json'],
    root,
  );
  assert.equal(r.code, 0, r.err);
  const created = json<Task>(r);
  assert.deepEqual(created.blockedBy, [ids[0], ids[1], ids[2]]);
  assert.equal((await run(['next'], root)).code, 3);

  // Only blockers that are done stop blocking: 01 done frees 02; 02 done (03 wontfix still open) keeps Fourth blocked.
  assert.equal((await run(['state', ids[0]!, 'done'], root)).code, 0);
  assert.equal(json<Task>(await run(['next', '--json'], root)).id, ids[1]);
  assert.equal((await run(['state', ids[1]!, 'done'], root)).code, 0);
  assert.equal((await run(['next'], root)).code, 3);
  assert.equal((await run(['state', ids[2]!, 'done'], root)).code, 0);
  assert.equal(json<Task>(await run(['next', '--json'], root)).id, created.id);
});

test('create --blocked-by takes a ticket of another feature, and a ticket of the same feature', async (t) => {
  const { root, spec } = await project(t);
  const other = json<Task>(await run(['create', '--title', 'Other', '--json'], root));
  const ticket = json<Task>(await run(['create', '--title', 'Elsewhere', '--parent', other.id, '--json'], root));
  const r = await run(['create', '--title', 'X', '--parent', spec, '--blocked-by', ticket.id, '--json'], root);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(json<Task>(r).blockedBy, [ticket.id]);
});

test('a title starting with "-" is passed as --title=-x', async (t) => {
  const { root, spec } = await project(t);
  const r = await run(['create', '--title=-dash', '--parent', spec, '--json'], root);
  assert.equal(r.code, 0, r.err);
  assert.equal(json<Task>(r).title, '-dash');
});

test('show prints one task; close --with-children closes the feature', async (t) => {
  const { root, spec, ids } = await project(t);
  const show = await run(['show', ids[0]!], root);
  assert.equal(show.code, 0, show.err);
  assert.match(show.out, new RegExp(`^${ids[0]!.replace(/\./g, '\\.')}  \\[needs-info\\]  First\n`));
  assert.match(show.out, /\*\*Status:\*\* needs-info/);

  const closed = await run(['close', spec, '--with-children', '--json'], root);
  assert.equal(closed.code, 0, closed.err);
  assert.deepEqual(json<Task[]>(closed).map((x) => x.id), [spec, ...ids]);
  assert.match(await readFile(join(root, ids[2]!), 'utf8'), /\*\*Status:\*\* resolved/);
});

test('unknown command exits 2 with usage on stderr', async (t) => {
  const root = await tmp(t);
  const r = await run(['frobnicate'], root);
  assert.equal(r.code, 2);
  assert.equal(r.out, '');
  assert.match(r.err, /Usage: task-board/);
});

test('usage errors: missing args, unknown option, bad state, option of another command', async (t) => {
  const { root, ids } = await project(t);
  for (const argv of [
    [],
    ['show'],
    ['create'],
    ['state', ids[0]!],
    ['state', ids[0]!, 'in-progress'],
    ['list', '--state', 'nope'],
    ['list', '--bogus'],
    ['next', '--title', 'x'],
    ['init', 'gitlab'],
    ['show', ids[0]!, 'extra'],
    ['create', '--title', 'x', '--blocked-by', `${ids[0]},`],
    ['list', '--blocked-by', ids[0]!],
    ['claim'],
    ['claim', ids[0]!, 'extra'],
  ]) {
    const r = await run(argv, root);
    assert.equal(r.code, 2, `${argv.join(' ')} -> ${r.code} ${r.err}`);
    assert.match(r.err, /Usage: task-board/);
  }
});

test('--help prints usage on stdout and exits 0', async (t) => {
  const r = await run(['--help'], await tmp(t));
  assert.equal(r.code, 0);
  assert.match(r.out, /Usage: task-board/);
});

test('unconfigured dir exits 4 with NOT_CONFIGURED', async (t) => {
  const root = await tmp(t);
  const human = await run(['list'], root);
  assert.equal(human.code, 4);
  assert.match(human.err, /NOT_CONFIGURED/);
  const machine = await run(['list', '--json'], root);
  assert.equal(machine.code, 4);
  const body = json<{ error: { code: string; message: string } }>(machine);
  assert.equal(body.error.code, 'NOT_CONFIGURED');
  assert.ok(body.error.message.length > 0);
});

test('tracker errors exit 4: unknown id is NOT_FOUND', async (t) => {
  const { root } = await project(t);
  const r = await run(['show', '.scratch/feature/issues/99-nope.md', '--json'], root);
  assert.equal(r.code, 4);
  assert.equal(json<{ error: { code: string } }>(r).error.code, 'NOT_FOUND');
});

test('init local configures a fresh dir; init with a different existing tracker exits 4 INVALID', async (t) => {
  const root = await tmp(t);
  const first = await run(['init', 'local'], root);
  assert.equal(first.code, 0, first.err);
  assert.match(await readFile(join(root, 'docs/agents/issue-tracker.md'), 'utf8'), /Local Markdown/);
  assert.equal((await run(['list', '--json'], root)).out, '[]\n');

  assert.equal((await run(['init', 'local'], root)).code, 0);

  const other = await run(['init', 'github', '--json'], root);
  assert.equal(other.code, 4);
  assert.equal(json<{ error: { code: string } }>(other).error.code, 'INVALID');
  const human = await run(['init', 'github'], root);
  assert.equal(human.code, 4);
  assert.match(human.err, /already.*local/i);
});

test('init on a dir with an unsupported tracker file exits 4', async (t) => {
  const root = await tmp(t);
  await mkdir(join(root, 'docs/agents'), { recursive: true });
  await writeFile(join(root, 'docs/agents/issue-tracker.md'), '# Issue tracker: GitLab\n');
  const r = await run(['init', 'local', '--json'], root);
  assert.equal(r.code, 4);
  assert.equal(json<{ error: { code: string } }>(r).error.code, 'UNSUPPORTED');
});

test('claim marks a ticket claimed (Status: claimed); state moves it on', async (t) => {
  const { root, ids } = await project(t);
  const r = await run(['claim', ids[2]!, '--json'], root);
  assert.equal(r.code, 0, r.err);
  const task = json<Task>(r);
  assert.equal(task.claimed, true);
  assert.equal(task.state, 'ready-for-agent');
  assert.match(await readFile(join(root, ids[2]!), 'utf8'), /\*\*Status:\*\* claimed\n/);
  const human = await run(['claim', ids[1]!], root);
  assert.equal(human.code, 0, human.err);
  assert.match(human.out, /\[ready-for-agent, claimed\]/);
  const done = await run(['state', ids[2]!, 'done', '--json'], root);
  assert.equal(json<Task>(done).claimed, false);
  const notReady = await run(['claim', ids[0]!], root);
  assert.equal(notReady.code, 4);
  assert.match(notReady.err, /INVALID: Only a ready-for-agent task can be claimed/);
  const missing = await run(['claim', '.scratch/feature/issues/99-x.md'], root);
  assert.equal(missing.code, 4);
  assert.match(missing.err, /NOT_FOUND/);
});

test('usage lists claim', async (t) => {
  const r = await run(['--help'], await tmp(t));
  assert.match(r.out, /claim <id>/);
});

test('parent <id> <parentId> moves a ticket under another feature and prints its new id; --help lists it', async (t) => {
  const { root, ids } = await project(t);
  const other = await run(['create', '--title', 'Other', '--json'], root);
  const spec = json<Task>(other).id;
  const r = await run(['parent', ids[2]!, spec, '--json'], root);
  assert.equal(r.code, 0, r.err);
  const task = json<Task>(r);
  assert.equal(task.id, '.scratch/other/issues/01-third.md');
  assert.equal(task.parentId, spec);
  const human = await run(['parent', ids[0]!, spec], root);
  assert.equal(human.code, 0, human.err);
  assert.match(human.out, /^\.scratch\/other\/issues\/02-first\.md  \[needs-info\]  First\n$/);
  assert.equal((await run(['parent', ids[1]!, ids[1]!], root)).code, 4);
  assert.equal((await run(['parent', ids[1]!], root)).code, 2);
  assert.match((await run(['--help'], root)).out, /parent <id> <parentId>/);
});

test('edit <id> --title / --body-file changes the title and description, keeping Status; needs one of them', async (t) => {
  const { root, ids } = await project(t);
  await writeFile(join(root, 'desc.md'), 'New description.\n');
  const r = await run(['edit', ids[0]!, '--title', 'Renamed', '--body-file', 'desc.md', '--json'], root);
  assert.equal(r.code, 0, r.err);
  const task = json<Task>(r);
  assert.equal(task.id, ids[0]);
  assert.equal(task.title, 'Renamed');
  assert.equal(task.state, 'needs-info');
  assert.match(task.body, /New description\./);
  assert.equal((await run(['edit', ids[0]!], root)).code, 2);
  assert.match((await run(['--help'], root)).out, /edit <id>/);
});

/** Local primary (the `project` feature) plus GitHub: #5 ready-for-agent, #6 needs-triage. */
const twoSources = async (t: T, ghOptions?: FakeGhOptions) => {
  const p = await project(t);
  const path = join(p.root, 'docs/agents/issue-tracker.md');
  await writeFile(path, withAdditionalSources(await readFile(path, 'utf8'), ['github']));
  const gh = fakeGh(
    [
      { number: 5, title: 'Public ready', labels: ['ready-for-agent'] },
      { number: 6, title: 'Public triage' },
    ],
    ghOptions,
  );
  const runIn = async (argv: string[]): Promise<Run> => {
    let out = '';
    let err = '';
    const code = await main(argv, { stdout: (s) => void (out += s), stderr: (s) => void (err += s), cwd: p.root, exec: gh.exec });
    return { code, out, err };
  };
  return { ...p, gh, run: runIn };
};

test('with several sources list shows every source and names it on each line; --source narrows', async (t) => {
  const { run: cli, spec, ids } = await twoSources(t);
  const all = await cli(['list']);
  assert.equal(all.code, 0, all.err);
  assert.match(all.out, /^#5  github  \[ready-for-agent\]  Public ready$/m);
  assert.match(all.out, new RegExp(`^${ids[2]}  local  \\[ready-for-agent\\]  Third$`, 'm'));

  const json = JSON.parse((await cli(['list', '--json'])).out) as Task[];
  assert.deepEqual(json.map((x) => [x.id, x.source]).sort(), [
    ['#5', 'github'], ['#6', 'github'], [spec, 'local'], [ids[0]!, 'local'], [ids[1]!, 'local'], [ids[2]!, 'local'],
  ].sort());

  const github = await cli(['list', '--source', 'github', '--json']);
  assert.deepEqual((JSON.parse(github.out) as Task[]).map((x) => x.id), ['#5', '#6']);
  const unknown = await cli(['list', '--source', 'jira']);
  assert.equal(unknown.code, 4);
  assert.match(unknown.err, /INVALID: Unknown source "jira"/);
});

test('with one source list text stays as it was, and --json carries the source', async (t) => {
  const { root, ids } = await project(t);
  const r = await run(['list'], root);
  assert.match(r.out, new RegExp(`^${ids[2]}  \\[ready-for-agent\\]  Third$`, 'm'));
  assert.ok((JSON.parse((await run(['list', '--json'], root)).out) as Task[]).every((x) => x.source === 'local'));
});

test('list --ready and next take ready tickets from every source; --source narrows next', async (t) => {
  const { run: cli, ids } = await twoSources(t);
  const ready = JSON.parse((await cli(['list', '--ready', '--json'])).out) as Task[];
  assert.deepEqual(ready.map((x) => x.id).sort(), ['#5', ids[2]!].sort());
  const next = await cli(['next']);
  assert.equal(next.out, `${ids[2]}  local  Third\n`);
  const github = await cli(['next', '--source', 'github', '--json']);
  assert.equal((JSON.parse(github.out) as Task).id, '#5');
});

test('a source that fails is reported on stderr while the others are listed', async (t) => {
  const { run: cli, ids } = await twoSources(t, { authed: false });
  const r = await cli(['list']);
  assert.equal(r.code, 0);
  assert.match(r.out, new RegExp(`^${ids[2]}  local  `, 'm'));
  assert.match(r.err, /^task-board: source github: GH_AUTH: gh is not logged in/m);
});

test('show, state and close reach a GitHub task by its id with no source named', async (t) => {
  const { run: cli, gh } = await twoSources(t);
  assert.match((await cli(['show', '#6'])).out, /Public triage/);
  assert.equal((await cli(['state', '#6', 'ready-for-human'])).code, 0);
  assert.equal((await cli(['close', '#6'])).code, 0);
  assert.ok(gh.calls.some((c) => c[1] === 'issue' && c[2] === 'close'));
});

test('create goes to the primary source, --source picks another, and a sub-task follows its parent', async (t) => {
  const { run: cli, gh, spec, ids } = await twoSources(t);
  const local = await cli(['create', '--title', 'Private note']);
  assert.equal(local.code, 0, local.err);
  assert.match(local.out, /^\.scratch\/\S+  local  \[needs-triage\]  Private note$/m);

  const shared = await cli(['create', '--title', 'Shared', '--source', 'github', '--json']);
  assert.equal(shared.code, 0, shared.err);
  assert.equal(json<Task>(shared).source, 'github');
  assert.ok(gh.calls.some((c) => c[1] === 'issue' && c[2] === 'create'));

  const sub = await cli(['create', '--title', 'Public sub', '--parent', '#5', '--json']);
  assert.equal(sub.code, 0, sub.err);
  assert.deepEqual([json<Task>(sub).source, json<Task>(sub).parentId], ['github', '#5']);

  const clash = await cli(['create', '--title', 'X', '--parent', spec, '--source', 'github']);
  assert.equal(clash.code, 4);
  assert.match(clash.err, /INVALID: A sub-task goes to its parent's source/);

  const blocker = await cli(['create', '--title', 'Y', '--source', 'github', '--blocked-by', ids[0]!]);
  assert.equal(blocker.code, 4);
  assert.match(blocker.err, /INVALID: Blocker .* never linked/);

  const parent = await cli(['parent', '#6', spec]);
  assert.equal(parent.code, 4);
  assert.match(parent.err, /INVALID: .*different sources/);

  const unknown = await cli(['create', '--title', 'Z', '--source', 'jira']);
  assert.equal(unknown.code, 4);
  assert.match(unknown.err, /INVALID: Unknown source "jira"/);
  assert.match((await cli(['--help'])).out, /create .*--source <id>/s);
});

test('publish <id> --to github turns a local feature into an issue with sub-issues and closes it', async (t) => {
  const { run: cli, spec, ids } = await twoSources(t);
  const r = await cli(['publish', spec, '--to', 'github']);
  assert.equal(r.code, 0, r.err);
  assert.equal(
    r.out,
    [
      `${spec}  ->  #7  https://github.com/o/r/issues/7`,
      `${ids[0]}  ->  #8  https://github.com/o/r/issues/8`,
      `${ids[1]}  ->  #9  https://github.com/o/r/issues/9`,
      `${ids[2]}  ->  #10  https://github.com/o/r/issues/10`,
      '',
    ].join('\n'),
  );
  assert.equal(JSON.parse((await cli(['show', spec, '--json'])).out).state, 'done');

  const again = await cli(['publish', '#7', '--json']);
  assert.equal(again.code, 4);
  assert.equal(JSON.parse(again.out).error.code, 'INVALID');
  assert.equal((await cli(['publish', spec, '--to', 'jira'])).code, 2);
});

test('init --add / --remove / --primary change the sources in docs/agents/issue-tracker.md', async (t) => {
  const root = await tmp(t);
  await writeConfig(root, 'local');
  const file = (): Promise<string> => readFile(join(root, 'docs/agents/issue-tracker.md'), 'utf8');

  const added = await run(['init', '--add', 'github'], root);
  assert.equal(added.code, 0, added.err);
  assert.equal(added.out, 'Sources: local (primary), github (docs/agents/issue-tracker.md)\n');
  assert.equal(await file(), withAdditionalSources(TEMPLATES.local, ['github']));

  const primary = await run(['init', '--primary', 'github', '--json'], root);
  assert.equal(primary.code, 0, primary.err);
  assert.deepEqual(json<{ primary: string; sources: string[] }>(primary), { primary: 'github', sources: ['github', 'local'] });
  assert.equal(await file(), withAdditionalSources(TEMPLATES.github, ['local']));

  const removed = await run(['init', '--remove', 'local'], root);
  assert.equal(removed.code, 0, removed.err);
  assert.equal(await file(), TEMPLATES.github);

  const primaryGone = await run(['init', '--remove', 'github', '--json'], root);
  assert.equal(primaryGone.code, 4);
  assert.equal(json<{ error: { code: string } }>(primaryGone).error.code, 'INVALID');
});

test('init --primary over a hand-edited template exits 4 and names --force; --force replaces it', async (t) => {
  const root = await tmp(t);
  await mkdir(join(root, 'docs/agents'), { recursive: true });
  const edited = `${TEMPLATES.local.replace('# Issue tracker: Local Markdown', '# Issue tracker: Local Markdown (ours)')}`;
  await writeFile(join(root, 'docs/agents/issue-tracker.md'), edited);
  const refused = await run(['init', '--primary', 'github'], root);
  assert.equal(refused.code, 4);
  assert.match(refused.err, /edited by hand.*--force/);
  assert.equal(await readFile(join(root, 'docs/agents/issue-tracker.md'), 'utf8'), edited);
  const forced = await run(['init', '--primary', 'github', '--force'], root);
  assert.equal(forced.code, 0, forced.err);
  assert.equal(await readFile(join(root, 'docs/agents/issue-tracker.md'), 'utf8'), withAdditionalSources(TEMPLATES.github, ['local']));
});

test('init --primary names the sections added by hand it kept and warns that they may describe the old tracker', async (t) => {
  const root = await tmp(t);
  await mkdir(join(root, 'docs/agents'), { recursive: true });
  const text = `${TEMPLATES.github}\n## Lifecycle and handoff\n\nClaim with gh.\n`;
  await writeFile(join(root, 'docs/agents/issue-tracker.md'), text);
  const r = await run(['init', '--primary', 'local'], root);
  assert.equal(r.code, 0, r.err);
  assert.equal(r.out, 'Sources: local (primary), github (docs/agents/issue-tracker.md)\n');
  assert.match(r.err, /^task-board: warning: .*"Lifecycle and handoff".*may still describe github.*review/);

  await writeFile(join(root, 'docs/agents/issue-tracker.md'), text);
  const j = await run(['init', '--primary', 'local', '--json'], root);
  assert.equal(j.code, 0, j.err);
  assert.deepEqual(json(j), { primary: 'local', sources: ['local', 'github'], keptSections: ['Lifecycle and handoff'] });
});

test('init usage: a tracker or exactly one of --add/--remove/--primary', async (t) => {
  const root = await tmp(t);
  await writeConfig(root, 'local');
  for (const argv of [
    ['init'],
    ['init', 'local', '--add', 'github'],
    ['init', '--add', 'github', '--remove', 'local'],
    ['init', '--add', 'jira'],
    ['init', 'local', '--force'],
    ['list', '--add', 'github'],
  ]) {
    const r = await run(argv, root);
    assert.equal(r.code, 2, `${argv.join(' ')} -> ${r.code} ${r.err}`);
  }
});

test('delete removes a task for good on an id of any source; a feature needs --with-children', async (t) => {
  const { run: cli, gh, spec, ids } = await twoSources(t);
  const refused = await cli(['delete', spec]);
  assert.equal(refused.code, 4, refused.out);
  const one = await cli(['delete', ids[2]!]);
  assert.equal(one.code, 0, one.err);
  assert.equal(one.out, `${ids[2]}\n`);
  const all = await cli(['delete', spec, '--with-children', '--json']);
  assert.equal(all.code, 0, all.err);
  assert.deepEqual((JSON.parse(all.out) as string[]).sort(), [spec, ids[0]!, ids[1]!].sort());
  const issue = await cli(['delete', '#6']);
  assert.equal(issue.code, 0, issue.err);
  assert.ok(gh.calls.some((c) => c[1] === 'issue' && c[2] === 'delete'));
});

test('help lists delete', async (t) => {
  assert.match((await run(['--help'], await tmp(t))).out, /^  delete <id> \[--with-children\]/m);
});
