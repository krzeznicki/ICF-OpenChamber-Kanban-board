// `task-board`: the CLI agents call from any session to read and update the project's tasks.
// Exit codes: 0 ok, 2 usage, 3 nothing found, 4 TrackerError.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { changeSources, keptSectionsWarning, readConfig, writeConfig, type ProjectConfig, type SourceChange } from '../core/config.ts';
import { realExec } from '../core/exec.ts';
import { openTracker } from '../core/openTracker.ts';
import { publishTask } from '../core/publish.ts';
import type { CombinedTracker } from '../core/sources.ts';
import type { Exec, SourceId, Task, TaskState } from '../core/types.ts';
import { isSourceId, TrackerError, unknownSource } from '../core/types.ts';

export type CliIO = {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  /** Read for `--body-file -`: a readable stream or a function returning the text. */
  stdin?: AsyncIterable<string | Uint8Array> | (() => string | Promise<string>);
  cwd: string;
  /** Defaults to the real `execFile`-based runner. */
  exec?: Exec;
};

export const USAGE = `Usage: task-board <command> [options]

Commands:
  list [--state <state>] [--ready] [--source <id>]
                                        tasks, one per line; with several sources each line
                                        names its source (--json always has "source")
  show <id>                             one task with its body
  create --title <t> [--type <x>] [--body-file <f>|-] [--parent <id>] [--state <state>]
         [--blocked-by <id>[,<id>...]]... [--source <id>]
                                        blockers: repeat the option or separate ids with commas;
                                        the task goes to the primary source, or to --source; with
                                        --parent always to the parent's source
  state <id> <state>                    set the state ('done' closes)
  edit <id> [--title <t>] [--body-file <f>|-]
                                        change the title and/or the description (local: the
                                        heading number, Status/Type/Blocked by and ## Comments stay)
  claim <id>                            take a sub-task before working on it (orchestrator)
  parent <id> <parentId>                make an existing task a sub-task of another (prints its id,
                                        which changes in a local tracker: the file moves)
  next [--source <id>]                  first ready-for-agent ticket with no open blocker
  close <id> [--with-children]          close a task (and a feature's tickets)
  delete <id> [--with-children]         delete a task for good (prints the deleted ids); a local
                                        feature with tickets needs --with-children (its whole
                                        folder goes); GitHub: repository admins only, without
                                        --with-children sub-issues stay as top-level issues
  publish <id> [--to github]            publish a local task to GitHub: an issue (a feature's
                                        tickets become sub-issues), then the local files are closed
                                        with a link; if GitHub fails half way nothing local closes
  init <local|github>                   write docs/agents/issue-tracker.md (the primary source)
  init --add <id> | --remove <id> | --primary <id> [--force]
                                        add or remove a source, or make one primary; this
                                        rewrites docs/agents/issue-tracker.md as Settings does.
                                        Removing deletes nothing (its files or issues stay).
                                        --force: replace a primary template edited by hand.
                                        --primary drops every section of the old template;
                                        sections added by hand stay and are named (stderr)

Sources: list and next read every source in docs/agents/issue-tracker.md (the primary one and
any under ## Additional sources); --source local|github reads only that one. Commands on an id
go to the source that owns it. A source that fails is reported on stderr; the others still list.
Tasks of different sources are never linked: a parent or blocker in another source is INVALID.

Options for every command:
  --dir <path>   project root (default: current directory)
  --json         machine-readable output

A value starting with '-' is written with '=': --title=-x

States: needs-triage, needs-info, ready-for-agent, ready-for-human, wontfix, done
Exit codes: 0 ok, 2 usage, 3 nothing found, 4 tracker error
`;

const STATES: readonly TaskState[] = ['needs-triage', 'needs-info', 'ready-for-agent', 'ready-for-human', 'wontfix', 'done'];

const OPTIONS = {
  dir: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  state: { type: 'string' },
  ready: { type: 'boolean' },
  title: { type: 'string' },
  type: { type: 'string' },
  'body-file': { type: 'string' },
  parent: { type: 'string' },
  'blocked-by': { type: 'string', multiple: true },
  'with-children': { type: 'boolean' },
  source: { type: 'string' },
  to: { type: 'string' },
  add: { type: 'string' },
  remove: { type: 'string' },
  primary: { type: 'string' },
  force: { type: 'boolean' },
} as const;

type Option = keyof typeof OPTIONS;
type Values = {
  [K in Option]?: (typeof OPTIONS)[K] extends { multiple: true }
    ? string[]
    : (typeof OPTIONS)[K]['type'] extends 'string'
      ? string
      : boolean;
};

/** Command -> its positional count and the options it accepts besides --dir, --json and --help. */
const COMMANDS: Record<string, { positionals: number; options: Option[] }> = {
  list: { positionals: 0, options: ['state', 'ready', 'source'] },
  show: { positionals: 1, options: [] },
  create: { positionals: 0, options: ['title', 'type', 'body-file', 'parent', 'state', 'blocked-by', 'source'] },
  state: { positionals: 2, options: [] },
  edit: { positionals: 1, options: ['title', 'body-file'] },
  claim: { positionals: 1, options: [] },
  parent: { positionals: 2, options: [] },
  next: { positionals: 0, options: ['source'] },
  close: { positionals: 1, options: ['with-children'] },
  delete: { positionals: 1, options: ['with-children'] },
  publish: { positionals: 1, options: ['to'] },
  init: { positionals: 1, options: ['add', 'remove', 'primary', 'force'] },
};
const GLOBAL: Option[] = ['dir', 'json', 'help'];

class UsageError extends Error {}

const usage = (message: string): never => {
  throw new UsageError(message);
};

const toState = (value: string, what: string): TaskState =>
  (STATES as readonly string[]).includes(value) ? (value as TaskState) : usage(`Unknown ${what} "${value}"`);

/** Natural order, so "02-x" < "10-x" and "#7" < "#42". */
const byId = (a: Task, b: Task): number => a.id.localeCompare(b.id, 'en', { numeric: true });

/** A ticket is ready when it is ready-for-agent and every blocker in the list is done. */
const readyTickets = (tasks: Task[]): Task[] => {
  const state = new Map(tasks.map((t) => [t.id, t.state]));
  const open = (id: string): boolean => state.has(id) && state.get(id) !== 'done';
  return tasks
    .filter((t) => t.kind === 'ticket' && t.state === 'ready-for-agent' && !t.blockedBy.some(open))
    .sort(byId);
};

/** `withSource`: the project has several sources, so the line names the task's one after its id. */
const line = (t: Task, withSource = false): string =>
  `${t.id}  ${withSource ? `${t.source}  ` : ''}[${t.state}${t.claimed ? ', claimed' : ''}]  ${t.title}\n`;

/** `local (primary), github`: the project's sources, the primary first. */
const sourcesLine = (config: ProjectConfig): string =>
  config.sources.map((id) => (id === config.primary ? `${id} (primary)` : id)).join(', ');

const sourcesAnswer = (config: ProjectConfig) => ({ primary: config.primary, sources: config.sources });

const readStdin = async (stdin: CliIO['stdin']): Promise<string> => {
  if (stdin === undefined) return '';
  if (typeof stdin === 'function') return stdin();
  let text = '';
  const decoder = new TextDecoder();
  for await (const chunk of stdin) text += typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true });
  return text + decoder.decode();
};

const parse = (argv: string[]): { command: string | null; args: string[]; values: Values } => {
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
  } catch (e) {
    return usage((e as Error).message);
  }
  const values = parsed.values as Values;
  const [command = null, ...args] = parsed.positionals;
  if (values.help) return { command: null, args, values };
  if (command === null) return usage('Missing command');
  const spec = COMMANDS[command];
  if (spec === undefined) return usage(`Unknown command "${command}"`);
  for (const key of Object.keys(values) as Option[]) {
    if (!GLOBAL.includes(key) && !spec.options.includes(key)) usage(`Option --${key} does not apply to ${command}`);
  }
  if (command === 'init') {
    const changes = (['add', 'remove', 'primary'] as const).filter((k) => values[k] !== undefined);
    if (changes.length > 1) usage('init takes one of --add, --remove and --primary');
    if (values.force && values.primary === undefined) usage('--force applies to init --primary');
    for (const k of changes) {
      if (!isSourceId(values[k])) usage(unknownSource(values[k]!).message);
    }
    // With a source change init takes no tracker argument.
    if (changes.length === 1 && args.length !== 0) usage('init takes a tracker or a source option, not both');
    if (changes.length === 1) return { command, args, values };
  }
  if (args.length !== spec.positionals) {
    usage(`${command} takes ${spec.positionals} argument${spec.positionals === 1 ? '' : 's'}, got ${args.length}`);
  }
  return { command, args, values };
};

export const main = async (argv: string[], io: CliIO): Promise<number> => {
  let command: string | null;
  let args: string[];
  let values: Values;
  try {
    ({ command, args, values } = parse(argv));
  } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    io.stderr(`task-board: ${e.message}\n\n${USAGE}`);
    return 2;
  }
  if (command === null) {
    io.stdout(USAGE);
    return 0;
  }

  const json = values.json === true;
  const root = resolve(io.cwd, values.dir ?? '.');
  const exec = io.exec ?? realExec;
  const print = (value: unknown, human: string): void => io.stdout(json ? `${JSON.stringify(value, null, 2)}\n` : human);

  const bodyOf = async (file: string | undefined): Promise<string | undefined> => {
    if (file === '-') return readStdin(io.stdin);
    if (file === undefined) return undefined;
    try {
      return await readFile(resolve(io.cwd, file), 'utf8');
    } catch (e) {
      throw new TrackerError('INVALID', `Cannot read body file ${file}: ${(e as Error).message}`);
    }
  };

  /** The tasks of every source (or only `source`); each source that failed is reported on stderr. */
  const listed = async (tracker: CombinedTracker, source: string | undefined): Promise<Task[]> => {
    const { tasks, errors } = await tracker.listAll(source === undefined ? {} : { source });
    for (const e of errors) io.stderr(`task-board: source ${e.source}: ${e.code}: ${e.message}\n`);
    return tasks;
  };

  try {
    switch (command) {
      case 'list': {
        const state = values.state === undefined ? undefined : toState(values.state, 'state');
        const tracker = await openTracker(root, exec);
        const all = await listed(tracker, values.source);
        // Readiness is judged on the full list, so a blocker hidden by --state still counts.
        const ready = values.ready ? new Set(readyTickets(all).map((t) => t.id)) : null;
        const tasks = all.filter((t) => (state === undefined || t.state === state) && (ready === null || ready.has(t.id)));
        const several = tracker.sources.length > 1;
        print(tasks, tasks.map((t) => line(t, several)).join(''));
        return 0;
      }
      case 'show': {
        const task = await (await openTracker(root, exec)).get(args[0]!);
        const extra = task.url === null ? '' : `${task.url}\n`;
        print(task, `${line(task)}${extra}\n${task.body.replace(/\s*$/, '\n')}`);
        return 0;
      }
      case 'create': {
        if (values.title === undefined || values.title.trim() === '') usage('create needs --title');
        const state = values.state === undefined ? undefined : toState(values.state, 'state');
        const blockedBy = (values['blocked-by'] ?? []).flatMap((v) => v.split(',')).map((v) => v.trim());
        if (blockedBy.some((id) => id === '')) usage('--blocked-by needs non-empty ids');
        const body = await bodyOf(values['body-file']);
        const tracker = await openTracker(root, exec);
        const task = await tracker.create({
          title: values.title!,
          ...(body === undefined ? {} : { body }),
          ...(values.type === undefined ? {} : { type: values.type }),
          ...(values.parent === undefined ? {} : { parentId: values.parent }),
          ...(blockedBy.length === 0 ? {} : { blockedBy }),
          ...(state === undefined ? {} : { state }),
          // An id the project does not have is INVALID in the combined tracker, with the project's sources named.
          ...(values.source === undefined ? {} : { source: values.source as SourceId }),
        });
        print(task, line(task, tracker.sources.length > 1));
        return 0;
      }
      case 'state': {
        const state = toState(args[1]!, 'state');
        const task = await (await openTracker(root, exec)).setState(args[0]!, state);
        print(task, line(task));
        return 0;
      }
      case 'edit': {
        if (values.title === undefined && values['body-file'] === undefined) usage('edit needs --title, --body-file or both');
        const body = await bodyOf(values['body-file']);
        const task = await (await openTracker(root, exec)).edit(args[0]!, {
          ...(values.title === undefined ? {} : { title: values.title }),
          ...(body === undefined ? {} : { body }),
        });
        print(task, line(task));
        return 0;
      }
      case 'claim': {
        const task = await (await openTracker(root, exec)).claim(args[0]!);
        print(task, line(task));
        return 0;
      }
      case 'parent': {
        const task = await (await openTracker(root, exec)).setParent(args[0]!, args[1]!);
        print(task, line(task));
        return 0;
      }
      case 'next': {
        const tracker = await openTracker(root, exec);
        const [task] = readyTickets(await listed(tracker, values.source));
        if (task === undefined) {
          io.stderr('task-board: no ready ticket (ready-for-agent with no open blocker)\n');
          return 3;
        }
        print(task, `${task.id}  ${tracker.sources.length > 1 ? `${task.source}  ` : ''}${task.title}\n`);
        return 0;
      }
      case 'close': {
        const closed = await (await openTracker(root, exec)).close(args[0]!, { withChildren: values['with-children'] === true });
        print(closed, closed.map((t) => line(t)).join(''));
        return 0;
      }
      case 'delete': {
        const deleted = await (await openTracker(root, exec)).remove(args[0]!, { withChildren: values['with-children'] === true });
        print(deleted, deleted.map((id) => `${id}\n`).join(''));
        return 0;
      }
      case 'publish': {
        if (values.to !== undefined && values.to !== 'github') usage(`Cannot publish to "${values.to}": use --to github`);
        const result = await publishTask(root, await openTracker(root, exec), args[0]!);
        const pairs = [{ from: result.from, task: result.issue }, ...result.subIssues];
        print(result, pairs.map((p) => `${p.from}  ->  ${p.task.id}${p.task.url ? `  ${p.task.url}` : ''}\n`).join(''));
        return 0;
      }
      case 'init': {
        const change: SourceChange | null =
          values.add !== undefined
            ? { add: values.add as SourceId }
            : values.remove !== undefined
              ? { remove: values.remove as SourceId }
              : values.primary !== undefined
                ? { primary: values.primary as SourceId }
                : null;
        if (change !== null) {
          const before = 'primary' in change ? (await readConfig(root)).primary : null;
          const config = await changeSources(root, change, { force: values.force === true });
          const kept = config.keptSections;
          print(kept.length > 0 ? { ...sourcesAnswer(config), keptSections: kept } : sourcesAnswer(config), `Sources: ${sourcesLine(config)} (docs/agents/issue-tracker.md)\n`);
          if (kept.length > 0 && before !== null) io.stderr(`task-board: warning: ${keptSectionsWarning(before, kept)}\n`);
          return 0;
        }
        const kind = args[0];
        if (kind !== 'local' && kind !== 'github') return usage(`Unknown tracker "${kind}": use local or github`);
        await writeConfig(root, kind);
        const config = await readConfig(root);
        if (config.primary !== kind) {
          throw new TrackerError(
            'INVALID',
            `docs/agents/issue-tracker.md already configures the ${config.primary} tracker; it was left unchanged`,
          );
        }
        // `tracker` in --json: the output predates several sources.
        print({ tracker: config.primary }, `Tracker: ${config.primary} (docs/agents/issue-tracker.md)\n`);
        return 0;
      }
      default:
        return usage(`Unknown command "${command}"`);
    }
  } catch (e) {
    if (e instanceof UsageError) {
      io.stderr(`task-board: ${e.message}\n\n${USAGE}`);
      return 2;
    }
    const error = e instanceof TrackerError ? e : new TrackerError('FAILED', e instanceof Error ? e.message : String(e));
    // The message always goes to stderr; with --json stdout also carries it as JSON for callers that parse stdout.
    io.stderr(`task-board: ${error.code}: ${error.message}\n`);
    if (json) io.stdout(`${JSON.stringify({ error: { code: error.code, message: error.message } }, null, 2)}\n`);
    return 4;
  }
};
