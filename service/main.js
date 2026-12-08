// src/service/main.ts
import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

// node_modules/@openchamber/sdk/dist/scrollbar-style.js
var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
function installGuestScrollbarActivity(doc) {
  const root = doc.documentElement;
  if (root.hasAttribute("data-oc-scrollbar-activity"))
    return;
  root.setAttribute("data-oc-scrollbar-activity", "");
  const timers = /* @__PURE__ */ new WeakMap();
  doc.addEventListener("scroll", (event) => {
    const target = event.target === doc ? root : event.target;
    if (!(target instanceof Element))
      return;
    if (!target.hasAttribute("data-oc-scrolling"))
      target.setAttribute("data-oc-scrolling", "");
    const pending2 = timers.get(target);
    if (pending2 !== void 0)
      clearTimeout(pending2);
    timers.set(target, setTimeout(() => {
      timers.delete(target);
      target.removeAttribute("data-oc-scrolling");
    }, 1e3));
  }, { capture: true, passive: true });
}
var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

// node_modules/@openchamber/sdk/dist/manifest.js
var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

// node_modules/@openchamber/sdk/dist/session-events.js
var GUEST_SESSION_EVENT_TYPES = [
  "turn-finished",
  "turn-failed",
  "permission-asked",
  "question-asked",
  "turn-started",
  "session-created",
  "session-archived",
  "session-deleted"
];
var SESSION_EVENTS_PATH = "/session-events";
var SESSION_EVENTS_WIRE_VERSION = 1;
var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);
var isGuestSessionEventType = (value) => EVENT_TYPES.has(value);
var readSessionEventRequest = (body) => {
  let wire;
  try {
    const parsed = JSON.parse(body);
    if (Object(parsed) !== parsed || parsed === null)
      return null;
    wire = parsed;
  } catch {
    return null;
  }
  const { v, requestId, event, content: content2 } = wire;
  if (v !== SESSION_EVENTS_WIRE_VERSION)
    return null;
  if (String(requestId) !== requestId || requestId.length === 0)
    return null;
  if (Object(event) !== event || event === void 0)
    return null;
  const { id, type, at, session, project, linked, permission, question } = event;
  if (String(id) !== id || id.length === 0)
    return null;
  if (String(type) !== type || !isGuestSessionEventType(type))
    return null;
  if (!Number.isFinite(at))
    return null;
  if (Object(session) !== session || session === void 0)
    return null;
  const sessionId = session.id;
  if (String(sessionId) !== sessionId || sessionId.length === 0)
    return null;
  const parentId = session.parentId;
  if (parentId !== null && (String(parentId) !== parentId || parentId.length === 0))
    return null;
  if (Object(project) !== project || project === void 0)
    return null;
  const directory = project.directory;
  if (directory !== null && (String(directory) !== directory || directory.length === 0))
    return null;
  if (!Array.isArray(linked))
    return null;
  const request = {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId,
    event: { id, type, at: Number(at), session: { id: sessionId, parentId }, project: { directory }, linked }
  };
  if (permission !== void 0) {
    if (Object(permission) !== permission)
      return null;
    const permissionRequestId = permission.requestId;
    if (String(permissionRequestId) !== permissionRequestId || permissionRequestId.length === 0)
      return null;
    request.event.permission = { requestId: permissionRequestId };
  }
  if (question !== void 0) {
    if (Object(question) !== question)
      return null;
    const { kind, id: questionId } = question;
    if (kind !== "form" && kind !== "page")
      return null;
    if (String(questionId) !== questionId || questionId.length === 0)
      return null;
    request.event.question = { kind, id: questionId };
  }
  if (content2 !== void 0) {
    if (Object(content2) !== content2 || content2.type !== type)
      return null;
    request.content = content2;
  }
  return request;
};

// node_modules/@openchamber/sdk/dist/service-host.js
var SERVICE_HOST_PATH = "/service/call";
var OPENCHAMBER_HOST_CALLBACK_URL_ENV = "OPENCHAMBER_HOST_CALLBACK_URL";
var SERVICE_HOST_TIMEOUT_MS = 3e4;
var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
var MENTIONS_IDLE_MS = 10 * 6e4;
var ServiceHostError = class extends Error {
  code;
  status;
  constructor(message3, code2, status) {
    super(message3);
    this.name = "ServiceHostError";
    this.code = code2;
    this.status = status;
  }
};
var createServiceHost = ({ env }) => {
  const call = async (method, input) => {
    const base = env[OPENCHAMBER_HOST_CALLBACK_URL_ENV];
    const token2 = env.OPENCHAMBER_SERVICE_TOKEN;
    if (!base || !token2)
      throw new ServiceHostError("This service was not started by OpenChamber.", "HOST_UNAVAILABLE", 0);
    let response;
    try {
      response = await fetch(`${base.replace(/\/+$/, "")}${SERVICE_HOST_PATH}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token2}`, "Content-Type": "application/json" },
        body: JSON.stringify({ method, input }),
        signal: AbortSignal.timeout(SERVICE_HOST_TIMEOUT_MS)
      });
    } catch {
      throw new ServiceHostError("OpenChamber did not answer.", "HOST_UNAVAILABLE", 0);
    }
    const body = await response.json().catch(() => null);
    if (response.ok && body?.result !== void 0)
      return body.result;
    throw new ServiceHostError(body?.error?.message ?? `OpenChamber answered HTTP ${response.status}.`, body?.error?.code ?? "HOST_UNAVAILABLE", response.status);
  };
  return {
    sessions: {
      start: (input) => call("sessions.start", input),
      send: (sessionId, prompt) => call("sessions.send", { sessionId, prompt }),
      retry: (sessionId) => call("sessions.retry", { sessionId }),
      status: (sessionId) => call("sessions.status", { sessionId }),
      lastReply: (sessionId) => call("sessions.lastReply", { sessionId }),
      stop: (sessionId) => call("sessions.stop", { sessionId }),
      answerPermission: (sessionId, requestId, answer) => call("sessions.answerPermission", { sessionId, requestId, ...answer }),
      answerForm: (sessionId, formId, values, message3) => call("sessions.answerForm", { sessionId, formId, values, ...message3 === void 0 ? {} : { message: message3 } })
    },
    setInstructions: (directory, text) => call("instructions.set", { directory, text }),
    emit: (topic, data) => call("panels.emit", { topic, data }),
    readSettings: () => call("settings.read", {}).then(({ settings }) => settings),
    needsConfiguration: (message3) => call("status.set", { needsConfiguration: message3 }),
    setMark: (target, mark) => call("marks.set", { target, mark })
  };
};

// node_modules/@openchamber/sdk/dist/contract.js
var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
var HOST_REQUEST_ERROR_CODES = [
  "HOST_UNAVAILABLE",
  "HOST_TIMEOUT",
  "HOST_REJECTED",
  "DISCONNECTED",
  "DISABLED",
  "BAD_PATH",
  "NO_INTEGRATION",
  "NO_SERVICE",
  "SERVICE_FAILED",
  "REQUEST_FAILED",
  "RESPONSE_TOO_LARGE",
  "NO_SESSION",
  "SESSION_BUSY",
  "NOT_GRANTED",
  "NO_DIRECTORY",
  "NOT_FOUND",
  "FILE_TOO_LARGE",
  "DENIED",
  "NO_MODEL",
  "MODEL_FAILED",
  "UNSUPPORTED"
];
var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);

// node_modules/@openchamber/sdk/dist/service-providers.js
var BROWSER_CONTROL_ACTIONS = [
  "browser.open",
  "browser.snapshot",
  "browser.click",
  "browser.type",
  "browser.select",
  "browser.scroll",
  "browser.back",
  "browser.forward",
  "browser.inspect",
  "browser.capture",
  "browser.resize",
  "browser.close"
];
var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

// node_modules/@openchamber/sdk/dist/service-surface.js
var SURFACE_CONTROLLERS = ["none", "agent", "user"];
var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

// src/core/exec.ts
import { execFile } from "node:child_process";
var MAX_BUFFER = 64 * 1024 * 1024;
var realExec = (cmd, args, opts) => new Promise((resolve) => {
  execFile(
    cmd,
    args,
    { cwd: opts.cwd, encoding: "utf8", maxBuffer: MAX_BUFFER, windowsHide: true, timeout: opts.timeoutMs ?? 0 },
    (error2, stdout, stderr) => {
      if (error2 === null) {
        resolve({ code: 0, stdout, stderr });
        return;
      }
      const code2 = error2.code;
      if (code2 === "ENOENT") {
        resolve({ code: 127, stdout: "", stderr: `${cmd}: command not found` });
      } else if (typeof code2 === "number") {
        resolve({ code: code2, stdout, stderr });
      } else {
        resolve({ code: 1, stdout, stderr: stderr || error2.message });
      }
    }
  );
});

// src/core/variant.ts
var toVariant = (value) => value === "test" ? "test" : "prod";
var VARIANT = toVariant(false ? void 0 : "prod");
var dataDirName = (variant) => variant === "test" ? ".icf-kanban-test" : ".icf-kanban";
var branchPrefix = (variant) => variant === "test" ? "icf-test/" : "icf/";

// src/service/instructions.ts
var instructionsText = (cliPath, variant = VARIANT) => {
  const tb = `node ${JSON.stringify(cliPath)}`;
  const test = variant === "test";
  const intro = test ? "Kanban TEST development build (a local test copy of the ICF-kanban board, separate from the production Kanban Board): use it only when the user asks for the TEST board. " : "";
  const skills = test ? "kanban-test-create/status/next/start" : "icf-kanban-create/status/next/start";
  return intro + `Task board (ICF-kanban${test ? " TEST" : ""}): in projects with docs/agents/issue-tracker.md, tasks are managed with \`${tb}\`; always pass --dir <the project root, i.e. the main checkout, not a worktree>. \`list --ready\` or \`next\` for ready tickets, \`show <id>\`, \`claim <id>\` (claim applies to sub-tasks you take from \`list --ready\`/\`next\`; skip lines marked claimed), \`state <id> <state>\` (done closes), \`create --title <t> [--type bug|enhancement] [--parent <id>] [--source <id>]\`; --json for data. Skills ${skills} describe the steps. The ICF-kanban ${test ? "TEST board" : "board"} in OpenChamber shows the same tasks.`;
};
var publishInstructions = async (host2, cliPath, log = console.error) => {
  log("icf-kanban: setting agent instructions");
  try {
    await host2.setInstructions(null, instructionsText(cliPath));
    return true;
  } catch (e) {
    log(`icf-kanban: setInstructions failed: ${e instanceof Error ? e.message : String(e)}`);
    return false;
  }
};

// src/service/routes.ts
import { realpath, stat as stat3 } from "node:fs/promises";
import { basename as basename2, dirname as dirname3, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";

// src/core/config.ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

// src/core/templates/index.ts
var TEMPLATES = {
  local: '# Issue tracker: Local Markdown\n\nIssues and specs for this repo live as markdown files in `.scratch/`.\n\n## Conventions\n\n- One feature per directory: `.scratch/<feature-slug>/`\n- The spec is `.scratch/<feature-slug>/spec.md`\n- Implementation issues are one file per ticket at `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01`, never a single combined tickets file\n- Triage state is recorded as a `Status:` line near the top of each issue file (see `triage-labels.md` for the role strings)\n- Comments and conversation history append to the bottom of the file under a `## Comments` heading\n\n## When a skill says "publish to the issue tracker"\n\nCreate a new file under `.scratch/<feature-slug>/` (creating the directory if needed).\n\n## When a skill says "fetch the relevant ticket"\n\nRead the file at the referenced path. The user will normally pass the path or the issue number directly.\n\n## Wayfinding operations\n\nUsed by `/wayfinder`. The **map** is a file with one **child** file per ticket.\n\n- **Map**: `.scratch/<effort>/map.md` (the Notes / Decisions-so-far / Fog body).\n- **Child ticket**: `.scratch/<effort>/issues/NN-<slug>.md`, numbered from `01`, with the question in the body. A `Type:` line records the ticket type (`research`/`prototype`/`grilling`/`task`); a `Status:` line records `claimed`/`resolved`.\n- **Blocking**: a `Blocked by: NN, NN` line near the top. A ticket is unblocked when every file it lists is `resolved`.\n- **Frontier**: scan `.scratch/<effort>/issues/` for files that are open, unblocked, and unclaimed; first by number wins.\n- **Claim**: set `Status: claimed` and save before any work.\n- **Resolve**: append the answer under an `## Answer` heading, set `Status: resolved`, then append a context pointer (gist + link) to the map\'s Decisions-so-far in `map.md`.\n',
  github: '# Issue tracker: GitHub\n\nIssues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.\n\n## Conventions\n\n- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.\n- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.\n- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq \'[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]\'` with appropriate `--label` and `--state` filters.\n- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.\n- **Comment on an issue**: `gh issue comment <number> --body "..."`\n- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`\n- **Close**: `gh issue close <number> --comment "..."`\n\nInfer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.\n\n## Pull requests as a triage surface\n\n**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_\n\nWhen set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:\n\n- **Read a PR**: `gh pr view <number> --comments` and `gh pr diff <number>` for the diff.\n- **List external PRs for triage**: `gh api --paginate \'repos/{owner}/{repo}/pulls?state=open\' --jq \'.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}\'`.\n- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.\n\nGitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.\n\n## When a skill says "publish to the issue tracker"\n\nCreate a GitHub issue.\n\n## When a skill says "fetch the relevant ticket"\n\nRead it as in **Read an issue** above.\n\n## Wayfinding operations\n\nUsed by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.\n\n- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.\n- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren\'t enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.\n- **Blocking**: GitHub\'s **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker\'s numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). GitHub reports `issue_dependencies_summary.blocked_by` (open blockers only, the live gate). Where dependencies aren\'t available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.\n- **Frontier query**: list the map\'s open children (`gh issue list --state open`, scoped to the map\'s sub-issues / task list), drop any with an open blocker (`issue_dependencies_summary.blocked_by > 0`, or an open issue in the `Blocked by` line) or an assignee; first in map order wins.\n- **Claim**: `gh issue edit <n> --add-assignee @me`, the session\'s first write.\n- **Resolve**: `gh issue comment <n> --body "<answer>"`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map\'s Decisions-so-far.\n',
  triageLabels: '# Triage Labels\n\nThe skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used in this repo\'s issue tracker.\n\n| Label in mattpocock/skills | Label in our tracker | Meaning                                  |\n| -------------------------- | -------------------- | ---------------------------------------- |\n| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |\n| `needs-info`               | `needs-info`         | Waiting on reporter for more information |\n| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |\n| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |\n| `wontfix`                  | `wontfix`            | Will not be actioned                     |\n\nWhen a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this table.\n\nEdit the "Label in our tracker" column to match whatever vocabulary you actually use.\n'
};

// src/core/types.ts
var SOURCE_IDS = ["local", "github"];
var isSourceId = (id) => SOURCE_IDS.includes(id);
var unknownSource = (id, known = SOURCE_IDS) => new TrackerError("INVALID", `Unknown source "${id}": use ${known.join(" or ")}`);
var errorMessage = (e) => e instanceof Error ? e.message : String(e);
var TrackerError = class extends Error {
  // Declared explicitly: Node's type stripping does not support constructor parameter properties.
  code;
  constructor(code2, message3) {
    super(message3);
    this.name = "TrackerError";
    this.code = code2;
  }
};

// src/core/config.ts
var DIR = "docs/agents";
var ISSUE_TRACKER = `${DIR}/issue-tracker.md`;
var TRIAGE_LABELS = `${DIR}/triage-labels.md`;
var ROLES = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"];
var HEADING = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/;
var isNotFound = (e) => typeof e === "object" && e !== null && e.code === "ENOENT";
var readOptional = async (path) => {
  try {
    return await readFile(path, "utf8");
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
};
var firstHeading = (text) => {
  for (const line of text.split(/\r?\n/)) {
    const m = HEADING.exec(line);
    if (m) return m[1];
  }
  return null;
};
var ADDITIONAL = "Additional sources";
var ADDITIONAL_HEADING = /^ {0,3}##\s+additional sources\s*#*\s*$/i;
var SECTION_END = /^ {0,3}#{1,2}\s/;
var SOURCE_ITEM = /^\s*[-*+]\s+(?:`([A-Za-z][\w.-]*)`(?=[\s:.,;]|$)|([A-Za-z][\w.-]*)\s*$)/;
var sourceItem = (line) => {
  const m = SOURCE_ITEM.exec(line);
  return m === null ? null : (m[1] ?? m[2]).toLowerCase();
};
var additionalRange = (lines) => {
  const start2 = lines.findIndex((l) => ADDITIONAL_HEADING.test(l));
  if (start2 === -1) return null;
  let end = start2 + 1;
  while (end < lines.length && !SECTION_END.test(lines[end])) end++;
  return { start: start2, end };
};
var unknownSourceWarning = (id) => `Unknown source "${id}" under ## ${ADDITIONAL} in ${ISSUE_TRACKER} is skipped: ICF-kanban supports ${SOURCE_IDS.join(" and ")}`;
var additionalSources = (text) => {
  const lines = text.split(/\r?\n/);
  const range = additionalRange(lines);
  const ids = [];
  const warnings = [];
  if (range === null) return { ids, warnings };
  for (const line of lines.slice(range.start + 1, range.end)) {
    const id = sourceItem(line);
    if (id === null) continue;
    if (!isSourceId(id)) warnings.push(unknownSourceWarning(id));
    else if (!ids.includes(id)) ids.push(id);
  }
  return { ids, warnings };
};
var SOURCE_TEXT = {
  local: "markdown files under `.scratch/` in this repository (private: they stay with the repository checkout; ids look like `.scratch/<feature>/spec.md`)",
  github: "this repository's GitHub Issues (shared with the team; ids look like `#42`)"
};
var additionalSourcesSection = (ids) => [
  `## ${ADDITIONAL}`,
  "",
  "The Kanban board also shows tasks from the sources below. Everything above describes the primary source: a new task goes there unless you name another source.",
  "",
  ...ids.map((id) => `- \`${id}\`: ${SOURCE_TEXT[id]}. Publish there with \`task-board create --source ${id} --title <title> ...\`.`),
  "",
  "A sub-task (`task-board create --parent <id>`) always goes to its parent's source; naming another source is refused. Tasks of different sources are never linked: no parent or blocker across sources.",
  "Every other command (`show`, `state`, `edit`, `claim`, `parent`, `close`, `delete`) works on an id from any source. `list` and `next` read every source and name each task's source; `--source <id>` reads only that one.",
  ""
].join("\n");
var GENERATED = new Set(
  additionalSourcesSection(SOURCE_IDS).split("\n").filter((l) => l.trim() !== "" && sourceItem(l) === null)
);
var splitAdditional = (text) => {
  const lines = text.split("\n");
  const range = additionalRange(lines);
  if (range === null) return { before: text, after: "", notes: "" };
  const kept = lines.slice(range.start + 1, range.end).filter((l) => {
    const id = sourceItem(l);
    return !GENERATED.has(l) && (id === null || !isSourceId(id));
  });
  return {
    before: lines.slice(0, range.start).join("\n"),
    after: lines.slice(range.end).join("\n"),
    notes: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim()
  };
};
var assemble = (head, after, ids, notes) => {
  let out = `${head.replace(/\s+$/, "")}
`;
  const rest = after.replace(/\s+$/, "");
  if (rest.trim() !== "") out += `
${rest.replace(/^\n+/, "")}
`;
  if (ids.length > 0) out += `
${additionalSourcesSection(ids)}`;
  else if (notes !== "") out += `
## ${ADDITIONAL}
`;
  if (notes !== "") out += `
${notes}
`;
  return out;
};
var withAdditionalSources = (text, ids) => {
  const { before, after, notes } = splitAdditional(text);
  return assemble(before, after, ids, notes);
};
var detect = (text) => {
  const heading = firstHeading(text);
  if (heading === null) {
    throw new TrackerError("UNSUPPORTED", `${ISSUE_TRACKER} has no heading naming the tracker`);
  }
  if (/local markdown/i.test(heading)) return "local";
  if (/github/i.test(heading)) return "github";
  throw new TrackerError(
    "UNSUPPORTED",
    `Unsupported issue tracker "${heading}" in ${ISSUE_TRACKER}: ICF-kanban supports Local Markdown and GitHub`
  );
};
var cell = (s) => s.trim().replace(/^`+|`+$/g, "").trim();
var parseLabels = (text) => {
  const labels = Object.fromEntries(ROLES.map((r) => [r, r]));
  if (text === null) return labels;
  for (const line of text.split(/\r?\n/)) {
    const row = line.trim();
    if (!row.startsWith("|")) continue;
    const cells = row.replace(/^\|/, "").replace(/\|$/, "").split("|").map(cell);
    if (cells.length < 2) continue;
    const role = cells[0];
    const label = cells[1];
    if (ROLES.includes(role) && label !== "") labels[role] = label;
  }
  return labels;
};
var readLabels = async (root) => parseLabels(await readOptional(join(root, TRIAGE_LABELS)));
var readConfig = async (root) => {
  const tracker2 = await readOptional(join(root, ISSUE_TRACKER));
  if (tracker2 === null) {
    throw new TrackerError("NOT_CONFIGURED", `No ${ISSUE_TRACKER}: choose a tracker (Local Markdown or GitHub) first`);
  }
  const primary = detect(tracker2);
  const additional = additionalSources(tracker2);
  const sources = [primary, ...additional.ids.filter((id) => id !== primary)];
  return { primary, sources, labels: await readLabels(root), warnings: additional.warnings };
};
var writeNew = async (path, text) => {
  try {
    await writeFile(path, text, { flag: "wx" });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
};
var writeConfig = async (root, tracker2) => {
  if (tracker2 !== "local" && tracker2 !== "github") {
    throw new TrackerError("INVALID", `Unknown tracker "${String(tracker2)}": use local or github`);
  }
  await mkdir(join(root, DIR), { recursive: true });
  await writeNew(join(root, ISSUE_TRACKER), tracker2 === "local" ? TEMPLATES.local : TEMPLATES.github);
};
var quotedTitles = (titles) => titles.map((t) => `"${t}"`).join(", ");
var EditedTemplateError = class extends TrackerError {
  /** The primary source whose edited template would be replaced. */
  primary;
  /** The sections added by hand (titles the old template does not have), which the change keeps. */
  keptSections;
  constructor(primary, keptSections) {
    const kept = keptSections.length === 0 ? "No sections were added by hand" : `These sections were added by hand and are kept, but may still describe ${primary}; review them afterwards: ${quotedTitles(keptSections)}`;
    super(
      "INVALID",
      `The ${primary} template in ${ISSUE_TRACKER} was edited by hand. Changing the primary source removes every section with a title from the ${primary} template, wherever they stand in the file, together with the edits in them, and writes the new template in their place. ${kept}. ## ${ADDITIONAL} is kept as it is. Run it again with force (--force) to go ahead.`
    );
    this.name = "EditedTemplateError";
    this.primary = primary;
    this.keptSections = keptSections;
  }
};
var sourceOf = (change) => "add" in change ? change.add : "remove" in change ? change.remove : change.primary;
var FENCE = /^ {0,3}(`{3,}|~{3,})/;
var sections = (text) => {
  const out = [{ title: null, text: "" }];
  let fence = null;
  for (const line of text.split(/(?<=\n)/)) {
    const f = FENCE.exec(line)?.[1];
    if (f !== void 0 && (fence === null || f[0] === fence[0] && f.length >= fence.length)) fence = fence === null ? f : null;
    else if (fence === null && SECTION_END.test(line)) out.push({ title: HEADING.exec(line.replace(/\r?\n$/, ""))?.[1] ?? line.trim(), text: "" });
    out[out.length - 1].text += line;
  }
  return out;
};
var changedText = (text, config, change, force) => {
  const others = config.sources.filter((id) => id !== config.primary);
  const only = (next) => ({ text: next, keptSections: [] });
  if ("add" in change) return only(withAdditionalSources(text, others.includes(change.add) || change.add === config.primary ? others : [...others, change.add]));
  if ("remove" in change) {
    if (change.remove === config.primary) {
      throw new TrackerError("INVALID", `${change.remove} is the primary source; make another source primary before removing it`);
    }
    return only(withAdditionalSources(text, others.filter((id) => id !== change.remove)));
  }
  const primary = change.primary;
  if (primary === config.primary) return only(text);
  const rest = [config.primary, ...others].filter((id) => id !== primary);
  const { before, after, notes } = splitAdditional(text);
  const base = assemble(before, after, [], "");
  const old = TEMPLATES[config.primary];
  const own = new Set(sections(old).flatMap((s) => s.title === null ? [] : [s.title]));
  const kept = sections(base).slice(2).filter((s) => !own.has(s.title));
  const keptSections = kept.map((s) => s.title);
  const pristine = base.startsWith(old) && sections(base.slice(old.length)).every((s) => s.title === null || !own.has(s.title));
  if (!pristine && !force) throw new EditedTemplateError(config.primary, keptSections);
  const tail = kept.map((s) => s.text).join("");
  return { text: assemble(`${TEMPLATES[primary]}${tail === "" ? "" : `
${tail}`}`, "", rest, notes), keptSections };
};
var changeSources = async (root, change, opts = {}) => {
  const id = sourceOf(change);
  if (!isSourceId(id)) throw unknownSource(String(id));
  const config = await readConfig(root);
  const path = join(root, ISSUE_TRACKER);
  const text = await readFile(path, "utf8");
  const next = changedText(text, config, change, opts.force === true);
  if (next.text !== text) await writeFile(path, next.text);
  return { ...await readConfig(root), keptSections: next.keptSections };
};

// src/core/githubTracker.ts
var MIN_GH = [2, 94];
var DONE_WINDOW_MS = 30 * 24 * 3600 * 1e3;
var ROLES2 = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix"];
var CATEGORIES = ["bug", "enhancement"];
var TYPE_PREFIX = "type:";
var LIST_FIELDS = "number,title,body,labels,state,updatedAt,url,closedAt,assignees";
var ROLE_DESCRIPTIONS = {
  "needs-triage": "Maintainer needs to evaluate this issue",
  "needs-info": "Waiting on reporter for more information",
  "ready-for-agent": "Fully specified, ready for an AFK agent",
  "ready-for-human": "Requires human implementation",
  wontfix: "Will not be actioned"
};
var RELATION_FIELDS = "number parent { number } subIssues(first: 100) { totalCount nodes { number state } } issueDependenciesSummary { totalBlockedBy } blockedBy(first: 100) { nodes { number } }";
var ISSUE_FIELDS = `title body state url updatedAt closedAt labels(first: 100) { nodes { name } } assignees(first: 10) { nodes { login } } ${RELATION_FIELDS}`;
var parseNumber = (id) => {
  const m = typeof id === "string" ? /^\s*#?(\d+)\s*$/.exec(id) : null;
  if (m === null || Number(m[1]) === 0) throw new TrackerError("INVALID", `GitHub task id must be "#<number>": ${String(id)}`);
  return Number(m[1]);
};
var idOf = (n) => `#${n}`;
var bodyBlockers = (body) => {
  const out = [];
  const take = (text) => {
    for (const m of text.matchAll(/#(\d+)\b/g)) {
      const n = Number(m[1]);
      if (!out.includes(n)) out.push(n);
    }
  };
  let inSection = false;
  for (const line of body.split(/\r?\n/)) {
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      inSection = /^blocked by:?$/i.test(heading[1].replace(/[*_]/g, "").trim());
      continue;
    }
    if (inSection) {
      take(line);
      continue;
    }
    const m = /^\s*[-*]?\s*[*_]*blocked by:?[*_]*:?\s*(.*)$/i.exec(line);
    if (m) take(m[1]);
  }
  return out;
};
var CATEGORY_DESCRIPTIONS = {
  bug: "Something isn't working",
  enhancement: "New feature or request"
};
var versionOf = (stdout) => {
  const m = /gh version (\d+)\.(\d+)(?:\.(\d+))?/.exec(stdout.split("\n")[0] ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
};
var createGithubTracker = (root, exec, labels) => {
  const stateLabels = ROLES2.map((r) => labels[r]);
  let preflight = null;
  let known = null;
  const missing = () => new TrackerError("GH_MISSING", "GitHub CLI (gh) is not installed: install it with `brew install gh`, then run `gh auth login`");
  const check = async () => {
    const v = await exec("gh", ["--version"], { cwd: root });
    if (v.code === 127) throw missing();
    const version = versionOf(v.stdout);
    if (v.code !== 0 || version === null) {
      throw new TrackerError("FAILED", `Cannot read the gh version: ${(v.stderr || v.stdout).trim()}`);
    }
    if (version[0] < MIN_GH[0] || version[0] === MIN_GH[0] && version[1] < MIN_GH[1]) {
      throw new TrackerError(
        "GH_OLD",
        `gh ${version.join(".")} is too old: ICF-kanban needs gh ${MIN_GH.join(".")} or later; update it with \`brew upgrade gh\``
      );
    }
    const auth = await exec("gh", ["auth", "status"], { cwd: root });
    if (auth.code === 127) throw missing();
    if (auth.code !== 0) {
      const detail = (auth.stderr || auth.stdout).trim();
      throw new TrackerError("GH_AUTH", `gh is not logged in to GitHub: run \`gh auth login\`${detail ? ` (${detail})` : ""}`);
    }
  };
  const ready = () => {
    if (preflight === null) {
      preflight = check();
      preflight.catch(() => {
        preflight = null;
      });
    }
    return preflight;
  };
  const failed = (args, r) => new TrackerError("FAILED", `gh ${args.slice(0, 2).join(" ")} failed: ${(r.stderr || r.stdout).trim() || `exit code ${r.code}`}`);
  const run = async (args, allowFailure = false) => {
    await ready();
    const r = await exec("gh", args, { cwd: root });
    if (r.code === 127) throw missing();
    if (r.code !== 0 && !allowFailure) throw failed(args, r);
    return r;
  };
  const parseJson = (text, what) => {
    try {
      return JSON.parse(text);
    } catch {
      throw new TrackerError("FAILED", `gh returned invalid JSON for ${what}`);
    }
  };
  const graph = async (numbers, full) => {
    const fields = full ? ISSUE_FIELDS : RELATION_FIELDS;
    const aliases = numbers.map((n) => `i${n}: issue(number: ${n}) { ${fields} }`).join(" ");
    const query = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${aliases} } }`;
    const args = ["api", "graphql", "-F", "owner={owner}", "-F", "name={repo}", "-f", `query=${query}`];
    const r = await run(args, true);
    let data = null;
    try {
      data = JSON.parse(r.stdout);
    } catch {
      data = null;
    }
    const repo = data?.data?.repository;
    if (r.code !== 0 && (repo === void 0 || repo === null)) throw failed(args, r);
    if (repo === void 0 || repo === null) throw new TrackerError("FAILED", "gh api graphql returned no repository");
    return new Map(numbers.map((n) => [n, repo[`i${n}`] ?? null]));
  };
  const relationsOf = (g) => ({
    parent: g?.parent?.number ?? null,
    children: (g?.subIssues?.nodes ?? []).map((c) => ({ number: c.number, open: c.state === "OPEN" })),
    childCount: g?.subIssues?.totalCount ?? 0,
    blockedBy: g?.issueDependenciesSummary && g.issueDependenciesSummary.totalBlockedBy > 0 && g.blockedBy ? g.blockedBy.nodes.map((b) => b.number) : null
  });
  const stateOf = (issue) => {
    if (issue.state !== "OPEN") return "done";
    return ROLES2.find((r) => issue.labels.includes(labels[r])) ?? "needs-triage";
  };
  const typeOf = (names) => {
    const category = CATEGORIES.find((c) => names.includes(c));
    if (category !== void 0) return category;
    const custom = names.find((l) => l.toLowerCase().startsWith(TYPE_PREFIX));
    return custom === void 0 ? null : custom.slice(TYPE_PREFIX.length).trim() || null;
  };
  const toTask = (issue, rel, childCount) => ({
    id: idOf(issue.number),
    kind: rel.childCount > 0 ? "parent" : "ticket",
    title: issue.title,
    body: issue.body,
    state: stateOf(issue),
    type: typeOf(issue.labels),
    parentId: rel.parent === null ? null : idOf(rel.parent),
    blockedBy: (rel.blockedBy ?? bodyBlockers(issue.body)).map(idOf),
    url: issue.url,
    updatedAt: Date.parse(issue.updatedAt) || 0,
    claimed: issue.assignees.length > 0,
    source: "github",
    labels: issue.labels,
    ...childCount === void 0 ? {} : { childCount }
  });
  const load = async (n) => {
    const g = (await graph([n], true)).get(n) ?? null;
    if (g === null) throw new TrackerError("NOT_FOUND", `Issue not found: #${n}`);
    const issue = {
      number: g.number,
      title: g.title ?? "",
      body: g.body ?? "",
      labels: (g.labels?.nodes ?? []).map((l) => l.name),
      state: g.state ?? "OPEN",
      updatedAt: g.updatedAt ?? "",
      url: g.url ?? "",
      closedAt: g.closedAt ?? null,
      assignees: (g.assignees?.nodes ?? []).map((a) => a.login)
    };
    const rel = relationsOf(g);
    return { task: toTask(issue, rel, g.subIssues?.totalCount), issue, rel };
  };
  const get = async (id) => (await load(parseNumber(id))).task;
  const typeLabel = (type) => CATEGORIES.includes(type) ? type : `${TYPE_PREFIX}${type}`;
  const isTypeLabel = (l) => CATEGORIES.includes(l) || l.toLowerCase().startsWith(TYPE_PREFIX);
  const ensureLabels = async (names) => {
    if (known === null) {
      known = run(["label", "list", "--limit", "1000", "--json", "name"]).then(
        (r) => new Set(parseJson(r.stdout, "label list").map((l) => l.name))
      );
      known.catch(() => {
        known = null;
      });
    }
    const have = await known;
    for (const name of names) {
      if (have.has(name)) continue;
      const role = ROLES2.find((r) => labels[r] === name);
      const description = role !== void 0 ? ROLE_DESCRIPTIONS[role] : CATEGORY_DESCRIPTIONS[name] ?? "Task type";
      await run(["label", "create", name, "--description", description]);
      have.add(name);
    }
  };
  const swapLabels = async (n, add, remove) => {
    if (add === null && remove.length === 0) return;
    if (add !== null) await ensureLabels([add]);
    const args = ["issue", "edit", String(n)];
    if (add !== null) args.push("--add-label", add);
    for (const l of remove) args.push("--remove-label", l);
    await run(args);
  };
  const setState = async (id, state2) => {
    const { issue } = await load(parseNumber(id));
    const open = issue.state === "OPEN";
    if (state2 === "done") {
      if (open) await run(["issue", "close", String(issue.number)]);
      return get(idOf(issue.number));
    }
    if (!ROLES2.includes(state2)) throw new TrackerError("INVALID", `Unknown state: ${String(state2)}`);
    if (!open) await run(["issue", "reopen", String(issue.number)]);
    const label = labels[state2];
    const remove = issue.labels.filter((l) => stateLabels.includes(l) && l !== label);
    await swapLabels(issue.number, issue.labels.includes(label) ? null : label, remove);
    return get(idOf(issue.number));
  };
  const subtree = async (n, rel) => {
    const out = [];
    const seen = /* @__PURE__ */ new Set([n]);
    const walk = async (at, r) => {
      if (r.childCount > r.children.length) {
        throw new TrackerError("INVALID", `${idOf(at)} has ${r.childCount} sub-issues, more than can be deleted at once; delete some of them first`);
      }
      const fresh = r.children.map((c) => c.number).filter((c) => !seen.has(c));
      for (const c of fresh) seen.add(c);
      const found = fresh.length === 0 ? /* @__PURE__ */ new Map() : await graph(fresh, false);
      for (const c of fresh) await walk(c, relationsOf(found.get(c) ?? null));
      out.push(at);
    };
    await walk(n, rel);
    return out;
  };
  return {
    preflight: ready,
    setupLabels: () => ensureLabels([...stateLabels, ...CATEGORIES]),
    async list() {
      const r = await run(["issue", "list", "--state", "all", "--limit", "500", "--json", LIST_FIELDS]);
      const raw = parseJson(
        r.stdout,
        "issue list"
      );
      const now = Date.now();
      const issues = raw.map((i) => ({
        ...i,
        body: i.body ?? "",
        labels: (i.labels ?? []).map((l) => l.name),
        assignees: (i.assignees ?? []).map((a) => a.login)
      })).filter((i) => i.state === "OPEN" || i.closedAt !== null && now - Date.parse(i.closedAt) <= DONE_WINDOW_MS).sort((a, b) => a.number - b.number);
      if (issues.length === 0) return [];
      const rel = await graph(issues.map((i) => i.number), false);
      return issues.map((i) => {
        const g = rel.get(i.number) ?? null;
        return toTask(i, relationsOf(g), g?.subIssues?.totalCount);
      });
    },
    get,
    async changeLabel(id, label, mode) {
      const name = label.trim();
      if (!name || name.includes(",") || /[\r\n]/.test(name)) throw new TrackerError("INVALID", "Choose one non-empty label");
      if (Object.values(labels).some((l) => l.toLowerCase() === name.toLowerCase()) || isTypeLabel(name.toLowerCase())) {
        throw new TrackerError("INVALID", "Use the status or type control for workflow labels");
      }
      const { issue } = await load(parseNumber(id));
      const present = issue.labels.find((l) => l.toLowerCase() === name.toLowerCase());
      await swapLabels(issue.number, mode === "add" && !present ? name : null, mode === "remove" && present ? [present] : []);
      return get(id);
    },
    async addBlocker(id, blockerId) {
      const n = parseNumber(id);
      const b = parseNumber(blockerId);
      const seen = /* @__PURE__ */ new Set();
      const visit = async (at) => {
        if (at === n) throw new TrackerError("INVALID", "This dependency would create a cycle");
        if (seen.has(at)) return;
        seen.add(at);
        const g = (await graph([at], true)).get(at);
        if (!g) throw new TrackerError("NOT_FOUND", `Issue not found: #${at}`);
        if (g.issueDependenciesSummary && g.issueDependenciesSummary.totalBlockedBy > (g.blockedBy?.nodes.length ?? 0)) {
          throw new TrackerError("INVALID", "Dependencies are not fully loaded; cannot check for cycles");
        }
        const refs = relationsOf(g).blockedBy ?? bodyBlockers(g.body ?? "");
        for (const ref of refs) await visit(ref);
      };
      const task = await get(id);
      await visit(b);
      if (!task.blockedBy.includes(idOf(b))) await run(["issue", "edit", String(n), "--add-blocked-by", String(b)]);
      return get(id);
    },
    async create(input) {
      if (typeof input.title !== "string" || input.title.trim() === "") throw new TrackerError("INVALID", "Title is required");
      const parent = input.parentId === void 0 ? null : parseNumber(input.parentId);
      const blockers = (input.blockedBy ?? []).map(parseNumber);
      const type = input.type?.trim() ? typeLabel(input.type.trim()) : null;
      const state2 = input.state === void 0 || input.state === "done" ? null : labels[input.state];
      if (input.state !== void 0 && input.state !== "done" && state2 === void 0) {
        throw new TrackerError("INVALID", `Unknown state: ${String(input.state)}`);
      }
      const add = [state2, type].filter((l) => l !== null);
      await ensureLabels(add);
      const args = ["issue", "create", "--title", input.title.trim(), "--body", input.body ?? ""];
      for (const l of add) args.push("--label", l);
      if (parent !== null) args.push("--parent", String(parent));
      if (blockers.length > 0) args.push("--blocked-by", blockers.join(","));
      const r = await run(args);
      const m = /\/issues\/(\d+)\s*$/.exec(r.stdout.trim());
      if (m === null) throw new TrackerError("FAILED", `gh issue create printed no issue URL: ${r.stdout.trim()}`);
      const n = Number(m[1]);
      if (input.state === "done") {
        try {
          await run(["issue", "close", String(n)]);
        } catch (e) {
          throw new TrackerError("FAILED", `${idOf(n)} was created (${r.stdout.trim()}), but it could not be closed: ${errorMessage(e)}`);
        }
      }
      return get(idOf(n));
    },
    setState,
    async setType(id, type) {
      const value = typeof type === "string" ? type.trim() : "";
      if (value === "") throw new TrackerError("INVALID", "Type is required");
      const { issue } = await load(parseNumber(id));
      const label = typeLabel(value);
      const remove = issue.labels.filter((l) => isTypeLabel(l) && l !== label);
      await swapLabels(issue.number, issue.labels.includes(label) ? null : label, remove);
      return get(idOf(issue.number));
    },
    async edit(id, changes) {
      const n = parseNumber(id);
      if (changes.title !== void 0 && (typeof changes.title !== "string" || changes.title.trim() === "")) {
        throw new TrackerError("INVALID", "Title is required");
      }
      if (changes.body !== void 0 && typeof changes.body !== "string") throw new TrackerError("INVALID", "The description must be a string");
      const args = ["issue", "edit", String(n)];
      if (changes.title !== void 0) args.push("--title", changes.title.trim());
      if (changes.body !== void 0) args.push("--body", changes.body);
      if (args.length > 3) await run(args);
      return get(idOf(n));
    },
    async claim(id) {
      const { task, issue } = await load(parseNumber(id));
      if (task.kind === "parent") throw new TrackerError("INVALID", `Only a sub-task can be claimed, not a parent issue: ${task.id}`);
      if (task.state !== "ready-for-agent") throw new TrackerError("INVALID", `Only a ready-for-agent task can be claimed: ${task.id}`);
      await run(["issue", "edit", String(issue.number), "--add-assignee", "@me"]);
      return get(task.id);
    },
    async setParent(id, parentId) {
      const n = parseNumber(id);
      const p = parseNumber(parentId);
      if (n === p) throw new TrackerError("INVALID", `A task cannot be its own parent: ${idOf(n)}`);
      const found = await graph([n, p], false);
      for (const k of [n, p]) if ((found.get(k) ?? null) === null) throw new TrackerError("NOT_FOUND", `Issue not found: #${k}`);
      if (relationsOf(found.get(n)).parent === p) throw new TrackerError("INVALID", `${idOf(n)} is already a sub-issue of ${idOf(p)}`);
      const seen = /* @__PURE__ */ new Set([p]);
      for (let up = relationsOf(found.get(p)).parent; up !== null && !seen.has(up); ) {
        if (up === n) throw new TrackerError("INVALID", `${idOf(p)} is a descendant of ${idOf(n)}; linking would make a cycle`);
        seen.add(up);
        up = relationsOf((await graph([up], false)).get(up) ?? null).parent;
      }
      await run(["issue", "edit", String(n), "--parent", String(p)]);
      return get(idOf(n));
    },
    async remove(id, opts) {
      const { issue, rel } = await load(parseNumber(id));
      const numbers = opts.withChildren ? await subtree(issue.number, rel) : [issue.number];
      const deleted = [];
      for (const n of numbers) {
        const args = ["issue", "delete", String(n), "--yes"];
        const r = await run(args, true);
        if (r.code !== 0) {
          const detail = (r.stderr || r.stdout).trim();
          const done = deleted.length > 0 ? ` (already deleted: ${deleted.join(", ")})` : "";
          if (/permission|must have admin|FORBIDDEN/i.test(detail)) {
            throw new TrackerError("FAILED", `Only repository admins can delete GitHub issues; close it instead${done}. gh: ${detail}`);
          }
          throw new TrackerError("FAILED", `${failed(args, r).message}${done}`);
        }
        deleted.push(idOf(n));
      }
      return deleted;
    },
    async removeParent(id) {
      const n = parseNumber(id);
      const found = (await graph([n], false)).get(n) ?? null;
      if (found === null) throw new TrackerError("NOT_FOUND", `Issue not found: ${idOf(n)}`);
      if (relationsOf(found).parent === null) throw new TrackerError("INVALID", `${idOf(n)} has no parent issue to remove`);
      await run(["issue", "edit", String(n), "--remove-parent"]);
      return get(idOf(n));
    },
    async close(id, opts) {
      const { issue, rel } = await load(parseNumber(id));
      const closed = [];
      if (opts.withChildren) {
        for (const child of rel.children.filter((c) => c.open)) {
          await run(["issue", "close", String(child.number)]);
          closed.push(child.number);
        }
      }
      if (issue.state === "OPEN") await run(["issue", "close", String(issue.number)]);
      const out = [await get(idOf(issue.number))];
      for (const n of closed) out.push(await get(idOf(n)));
      return out;
    }
  };
};

// src/core/localTracker.ts
import { mkdir as mkdir2, readdir, readFile as readFile2, rmdir, stat, unlink, writeFile as writeFile2 } from "node:fs/promises";
import { join as join2, posix } from "node:path";

// src/core/localFormat.ts
var BOLD_FIELD = /^\*\*(Status|Type|Blocked by):\*\*\s*(.*)$/;
var BARE_FIELD = /^(Status|Type|Blocked by):\s*(.*)$/;
var HEADING2 = /^# (.*)$/;
var NONE_BLOCKERS = "None (can start immediately)";
var splitLines = (text) => text.split("\n");
var content = (line) => line.endsWith("\r") ? line.slice(0, -1) : line;
var matchField = (line) => {
  const c = content(line);
  const bold = BOLD_FIELD.exec(c);
  if (bold) return { field: bold[1], value: bold[2].trim(), bare: false };
  const bare = BARE_FIELD.exec(c);
  if (bare) return { field: bare[1], value: bare[2].trim(), bare: true };
  return null;
};
var FENCE2 = /^\s{0,3}(```|~~~)/;
var SECTION = /^## /;
var plainLines = (lines, headerOnly) => {
  const out = [];
  let fence = null;
  for (let i = 0; i < lines.length; i++) {
    const c = content(lines[i]);
    const f = FENCE2.exec(c);
    if (fence !== null) {
      if (f && f[1] === fence) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    if (headerOnly && SECTION.test(c)) break;
    out.push([i, c]);
  }
  return out;
};
var headerFields = (lines) => {
  const out = [];
  for (const [index, c] of plainLines(lines, true)) {
    const m = matchField(c);
    if (m) out.push({ index, ...m });
  }
  return out;
};
var readFields = (text) => {
  const out = {};
  for (const m of headerFields(splitLines(text))) {
    if (out[m.field] === void 0) out[m.field] = m.value;
  }
  return out;
};
var headingIndex = (lines) => {
  for (const [i, c] of plainLines(lines, false)) if (HEADING2.test(c)) return i;
  return -1;
};
var readHeading = (text) => {
  const lines = splitLines(text);
  const i = headingIndex(lines);
  return i < 0 ? null : HEADING2.exec(content(lines[i]))[1].trim();
};
var toState = (word) => {
  const w = (word ?? "").trim().toLowerCase();
  switch (w) {
    case "resolved":
    case "closed":
    case "done":
      return "done";
    case "claimed":
      return "ready-for-agent";
    case "needs-info":
    case "ready-for-agent":
    case "ready-for-human":
    case "wontfix":
    case "needs-triage":
      return w;
    default:
      return "needs-triage";
  }
};
var isClaimed = (word) => (word ?? "").trim().toLowerCase() === "claimed";
var fromState = (state2) => state2 === "done" ? "resolved" : state2;
var toType = (value) => {
  const v = (value ?? "").trim().toLowerCase();
  return v === "" ? null : v;
};
var FULL_ID = /\.scratch\/[^\s,]+?\.md/;
var toBlockers = (value) => {
  const v = (value ?? "").trim();
  if (v === "" || /^none\b/i.test(v)) return [];
  return v.split(",").flatMap((piece) => {
    const full = FULL_ID.exec(piece);
    return full ? [full[0]] : [...piece.matchAll(/\d+/g)].map((m) => m[0]);
  });
};
var parseIssue = (text, fileName) => {
  const fields = readFields(text);
  const heading = readHeading(text);
  const title = heading !== null ? heading.replace(/^\d+:\s*/, "") : fileName.replace(/\.md$/i, "");
  return {
    title,
    state: toState(fields.Status),
    type: toType(fields.Type),
    blockedBy: toBlockers(fields["Blocked by"]),
    claimed: isClaimed(fields.Status),
    body: text
  };
};
var parseSpec = (text, featureSlug) => {
  const fields = readFields(text);
  return {
    title: readHeading(text) ?? featureSlug,
    state: toState(fields.Status),
    type: toType(fields.Type),
    blockedBy: toBlockers(fields["Blocked by"])
  };
};
var patchLine = (text, field, value) => {
  const lines = splitLines(text);
  const fields = headerFields(lines);
  const existing = fields.find((f) => f.field === field);
  if (existing) {
    const cr = lines[existing.index].endsWith("\r") ? "\r" : "";
    lines[existing.index] = formatField(field, value, existing.bare) + cr;
    return lines.join("\n");
  }
  const crlf = text.includes("\r\n");
  const newLine = formatField(field, value, fields[0]?.bare ?? false) + (crlf ? "\r" : "");
  let at;
  const status = fields.find((f) => f.field === "Status");
  if (status) {
    at = status.index;
  } else if (fields.length > 0) {
    at = fields[fields.length - 1].index + 1;
  } else {
    const titleAt = headingIndex(lines);
    at = 0;
    if (titleAt >= 0) {
      at = titleAt + 1;
      if (at < lines.length && content(lines[at]).trim() === "") at++;
    }
  }
  lines.splice(at, 0, newLine);
  return lines.join("\n");
};
var formatField = (field, value, bare) => bare ? `${field}: ${value}` : `**${field}:** ${value}`;
var padNumber = (n) => String(n).padStart(2, "0");
var blockersValue = (tokens) => tokens.length > 0 ? tokens.join(", ") : NONE_BLOCKERS;
var renumberIssue = (text, n, title) => {
  const heading = `# ${padNumber(n)}: ${title.trim()}`;
  const lines = splitLines(text);
  const i = headingIndex(lines);
  if (i < 0) return text.trim() === "" ? `${heading}
` : `${heading}${text.includes("\r\n") ? "\r\n\r\n" : "\n\n"}${text}`;
  lines[i] = heading + (lines[i].endsWith("\r") ? "\r" : "");
  return lines.join("\n");
};
var setTitle = (text, title, keepNumber) => {
  const lines = splitLines(text);
  const i = headingIndex(lines);
  if (i < 0) return text.trim() === "" ? `# ${title.trim()}
` : `# ${title.trim()}${text.includes("\r\n") ? "\r\n\r\n" : "\n\n"}${text}`;
  const prefix = keepNumber ? /^# (\d+:\s*)/.exec(content(lines[i]))?.[1] ?? "" : "";
  lines[i] = `# ${prefix}${title.trim()}` + (lines[i].endsWith("\r") ? "\r" : "");
  return lines.join("\n");
};
var specFromIssue = (text, title, keepBlockedBy = false) => {
  const lines = splitLines(text);
  const i = headingIndex(lines);
  const heading = `# ${title.trim()}`;
  if (i < 0) lines.unshift(heading, "");
  else lines[i] = heading + (lines[i].endsWith("\r") ? "\r" : "");
  const blocked = headerFields(lines).find((f) => f.field === "Blocked by");
  if (blocked !== void 0 && !keepBlockedBy) {
    const blank = (k) => k >= 0 && k < lines.length && content(lines[k]).trim() === "";
    const from = blocked.index;
    lines.splice(from, blank(from + 1) && blank(from - 1) ? 2 : 1);
  }
  return lines.join("\n");
};
var NOT_PARAGRAPH = /^\s*(?:[-+]\s|\*\s|\d+[.)]\s|#|```|~~~|>|\|)/;
var splitLead = (body) => {
  if (body === "" || NOT_PARAGRAPH.test(body)) return { lead: "", rest: body };
  const cut = body.search(/\n[ \t]*\n/);
  const lead = cut < 0 ? body : body.slice(0, cut);
  if (lead.split("\n").some((l) => matchField(l) !== null || /^\s{0,3}(#|```|~~~)/.test(l))) return { lead: "", rest: body };
  return { lead, rest: cut < 0 ? "" : body.slice(cut).replace(/^\s*\n/, "") };
};
var normalizeBody = (body) => body.replace(/\r\n/g, "\n").replace(/^\s*\n/, "").replace(/\s+$/, "");
var renderIssue = (n, input) => {
  const { lead, rest } = splitLead(normalizeBody(input.body ?? ""));
  const parts = [`# ${padNumber(n)}: ${input.title.trim()}`];
  if (lead !== "") parts.push(lead);
  parts.push(`**Blocked by:** ${blockersValue(input.blockedBy ?? [])}`);
  if (input.type !== void 0 && input.type.trim() !== "") parts.push(`**Type:** ${input.type.trim()}`);
  parts.push(`**Status:** ${fromState(input.state ?? "needs-triage")}`);
  if (rest !== "") parts.push(rest);
  return parts.join("\n\n") + "\n";
};
var TAIL = /^## (?:Comments|Answer)\s*$/i;
var splitParts = (text) => {
  const lines = splitLines(text).map(content);
  const tailAt = plainLines(lines, false).find(([, c]) => TAIL.test(c))?.[0] ?? lines.length;
  const head = headingIndex(lines);
  const fieldAt = new Set(headerFields(lines).filter((f) => f.index < tailAt).map((f) => f.index));
  const kept = [];
  let removed = false;
  for (let i = 0; i < tailAt; i++) {
    if (i === head || fieldAt.has(i)) {
      removed = true;
      continue;
    }
    const blank = lines[i].trim() === "";
    if (blank && (kept.length === 0 || removed && kept[kept.length - 1].trim() === "")) continue;
    kept.push(lines[i]);
    if (!blank) removed = false;
  }
  return {
    heading: head >= 0 && head < tailAt ? lines[head] : null,
    fields: [...fieldAt].sort((a, b) => a - b).map((i) => lines[i]),
    description: kept.join("\n").replace(/\s+$/, ""),
    tail: tailAt < lines.length ? lines.slice(tailAt).join("\n").replace(/\s+$/, "") : null
  };
};
var issueDescription = (text) => splitParts(text).description;
var withDescription = (text, description) => {
  const p = splitParts(text);
  const { lead, rest } = splitLead(normalizeBody(description));
  const parts = [];
  if (p.heading !== null) parts.push(p.heading);
  if (lead !== "") parts.push(lead);
  if (p.fields.length > 0) parts.push(p.fields.join(fieldsTight(text) ? "\n" : "\n\n"));
  if (rest !== "") parts.push(rest);
  if (p.tail !== null) parts.push(p.tail);
  const out = parts.join("\n\n") + "\n";
  return text.includes("\r\n") ? out.replace(/\n/g, "\r\n") : out;
};
var withComment = (text, comment) => {
  const crlf = text.includes("\r\n");
  const lines = splitLines(text.replace(/\r\n/g, "\n"));
  const plain = plainLines(lines, false);
  const at = plain.find(([, c]) => /^## Comments\s*$/i.test(c))?.[0];
  const body = comment.replace(/\r\n/g, "\n").trim();
  let out;
  if (at === void 0) {
    out = `${text.replace(/\r\n/g, "\n").replace(/\s+$/, "")}

## Comments

${body}
`;
  } else {
    const end = plain.find(([i, c]) => i > at && SECTION.test(c))?.[0] ?? lines.length;
    const before = lines.slice(0, end).join("\n").replace(/\s+$/, "");
    const after = lines.slice(end).join("\n").replace(/\s+$/, "");
    out = `${before}

${body}
${after === "" ? "" : `
${after}
`}`;
  }
  return crlf ? out.replace(/\n/g, "\r\n") : out;
};
var fieldsTight = (text) => {
  const f = headerFields(splitLines(text));
  return f.length > 1 && f.every((x, i) => i === 0 || x.index === f[i - 1].index + 1);
};
var foldText = (text) => text.replace(/[łŁ]/g, "l").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
var slugify = (title) => {
  const slug = foldText(title).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/, "");
  return slug === "" ? "issue" : slug;
};
var issueFileName = (n, title) => `${padNumber(n)}-${slugify(title)}.md`;

// src/core/localTracker.ts
var SCRATCH = ".scratch";
var DONE_WINDOW_MS2 = 30 * 24 * 3600 * 1e3;
var ID = /^\.scratch\/([^/]+)\/(spec\.md|issues\/([^/]+\.md))$/;
var NN = /^(\d+)/;
var specId = (feature) => `${SCRATCH}/${feature}/spec.md`;
var ticketId = (feature, file) => `${SCRATCH}/${feature}/issues/${file}`;
var statusWord = (state2) => state2 === "done" ? "resolved" : state2;
var parseId = (id) => {
  if (typeof id !== "string" || id.includes("\\") || id.includes("\0") || posix.isAbsolute(id)) {
    throw new TrackerError("INVALID", `Invalid task id: ${String(id)}`);
  }
  const m = ID.exec(posix.normalize(id));
  if (!m || m[1] === "." || m[1] === ".." || m[3] === ".md") {
    throw new TrackerError("INVALID", `Task id must be .scratch/<feature>/spec.md or .scratch/<feature>/issues/<file>.md: ${id}`);
  }
  return m[3] === void 0 ? { feature: m[1], kind: "parent", file: null } : { feature: m[1], kind: "ticket", file: m[3] };
};
var tokenOf = (feature, id) => {
  const ref = parseId(id);
  const n = ref.kind === "ticket" ? fileNumber(ref.file) : Number.NaN;
  return ref.kind === "ticket" && ref.feature === feature && Number.isFinite(n) ? padNumber(n) : posix.normalize(id);
};
var isNotFound2 = (e) => typeof e === "object" && e !== null && e.code === "ENOENT";
var readText = async (path) => {
  try {
    const [text, s] = await Promise.all([readFile2(path, "utf8"), stat(path)]);
    return { text, mtime: s.mtimeMs };
  } catch (e) {
    if (isNotFound2(e)) return null;
    throw e;
  }
};
var dirNames = async (path) => {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.filter((e) => e.isDirectory() && !e.name.startsWith(".")).map((e) => e.name).sort();
  } catch (e) {
    if (isNotFound2(e)) return [];
    throw e;
  }
};
var issueFiles = async (path) => {
  try {
    const entries = await readdir(path, { withFileTypes: true });
    return entries.filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".md")).map((e) => e.name).sort((a, b) => fileNumber(a) - fileNumber(b) || a.localeCompare(b));
  } catch (e) {
    if (isNotFound2(e)) return [];
    throw e;
  }
};
var fileNumber = (file) => {
  const m = NN.exec(file);
  return m ? Number(m[1]) : Number.POSITIVE_INFINITY;
};
var isRecent = (t, now) => t.state !== "done" || now - t.updatedAt <= DONE_WINDOW_MS2;
var createLocalTracker = (root) => {
  const abs = (id) => join2(root, ...id.split("/"));
  const featureDir = (feature) => join2(root, SCRATCH, feature);
  const issuesDir = (feature) => join2(featureDir(feature), "issues");
  const featureExists = async (feature) => {
    try {
      return (await stat(featureDir(feature))).isDirectory();
    } catch (e) {
      if (isNotFound2(e)) return false;
      throw e;
    }
  };
  const resolveToken = async (feature, token2, files) => {
    if (/^\d+$/.test(token2)) {
      const file = files.find((f) => fileNumber(f) === Number(token2));
      return file === void 0 ? null : ticketId(feature, file);
    }
    try {
      parseId(token2);
    } catch {
      return null;
    }
    const id = posix.normalize(token2);
    return await readText(abs(id)) === null ? null : id;
  };
  const resolveBlockers = async (feature, tokens, files) => {
    const out = [];
    for (const token2 of tokens) {
      const id = await resolveToken(feature, token2, files);
      if (id !== null && !out.includes(id)) out.push(id);
    }
    return out;
  };
  const loadParent = async (feature) => {
    const file = await readText(abs(specId(feature)));
    if (file === null) {
      if (!await featureExists(feature)) return null;
      const s = await stat(featureDir(feature));
      return {
        id: specId(feature),
        kind: "parent",
        title: feature,
        body: "",
        state: "needs-triage",
        type: null,
        parentId: null,
        blockedBy: [],
        url: null,
        updatedAt: s.mtimeMs,
        claimed: false,
        source: "local"
      };
    }
    const p = parseSpec(file.text, feature);
    return {
      id: specId(feature),
      kind: "parent",
      title: p.title,
      body: file.text,
      state: p.state,
      type: p.type,
      parentId: null,
      blockedBy: await resolveBlockers(feature, p.blockedBy, await issueFiles(issuesDir(feature))),
      url: null,
      updatedAt: file.mtime,
      claimed: false,
      source: "local"
    };
  };
  const loadTicket = async (feature, file, files) => {
    const id = ticketId(feature, file);
    const data = await readText(abs(id));
    if (data === null) return null;
    const p = parseIssue(data.text, file);
    const siblings = files ?? await issueFiles(issuesDir(feature));
    return {
      id,
      kind: "ticket",
      title: p.title,
      body: data.text,
      state: p.state,
      type: p.type,
      parentId: specId(feature),
      blockedBy: await resolveBlockers(feature, p.blockedBy, siblings),
      url: null,
      updatedAt: data.mtime,
      claimed: p.claimed,
      source: "local"
    };
  };
  const get = async (id) => {
    const ref = parseId(id);
    const task = ref.kind === "parent" ? await loadParent(ref.feature) : await loadTicket(ref.feature, ref.file);
    if (task === null) throw new TrackerError("NOT_FOUND", `Task not found: ${id}`);
    return task;
  };
  const patch = async (id, field, value) => {
    const task = await get(id);
    const ref = parseId(task.id);
    const base = task.body === "" && ref.kind === "parent" ? `# ${task.title}

` : task.body;
    await writeFile2(abs(task.id), patchLine(base, field, value));
    return get(task.id);
  };
  const setState = (id, state2) => patch(id, "Status", statusWord(state2));
  const edit = async (id, changes) => {
    if (changes.title !== void 0 && (typeof changes.title !== "string" || changes.title.trim() === "")) {
      throw new TrackerError("INVALID", "Title is required");
    }
    const task = await get(id);
    const ref = parseId(task.id);
    let text = task.body === "" && ref.kind === "parent" ? `# ${task.title}
` : task.body;
    if (changes.title !== void 0) text = setTitle(text, changes.title, ref.kind === "ticket");
    if (changes.body !== void 0) {
      if (typeof changes.body !== "string") throw new TrackerError("INVALID", "The description must be a string");
      text = withDescription(text, changes.body);
    }
    if (text !== task.body) await writeFile2(abs(task.id), text);
    return get(task.id);
  };
  const slugOf = (title) => issueFileName(0, title).slice(3, -3);
  const newFeature = async (title) => {
    const slug = slugOf(title);
    await mkdir2(join2(root, SCRATCH), { recursive: true });
    for (let i = 1; ; i++) {
      const feature = i === 1 ? slug : `${slug}-${i}`;
      try {
        await mkdir2(featureDir(feature));
        return feature;
      } catch (e) {
        if (e.code === "EEXIST") continue;
        throw e;
      }
    }
  };
  const checkBlockers = async (blockers) => {
    const out = [];
    for (const b of blockers) {
      parseId(b);
      const id = posix.normalize(b);
      if (await readText(abs(id)) === null) throw new TrackerError("INVALID", `Blocker does not exist: ${b}`);
      if (!out.includes(id)) out.push(id);
    }
    return out;
  };
  const createParent = async (input) => {
    const blockers = await checkBlockers(input.blockedBy ?? []);
    const feature = await newFeature(input.title);
    const parts = [`# ${input.title.trim()}`];
    const fields = [];
    if (input.type !== void 0 && input.type.trim() !== "") fields.push(`**Type:** ${input.type.trim()}`);
    if (input.state !== void 0) fields.push(`**Status:** ${statusWord(input.state)}`);
    if (blockers.length > 0) fields.push(`**Blocked by:** ${blockersValue(blockers.map((b) => tokenOf(feature, b))).trim()}`);
    if (fields.length > 0) parts.push(fields.join("\n"));
    const body = (input.body ?? "").replace(/\r\n/g, "\n").trim();
    if (body !== "") parts.push(body);
    await writeFile2(abs(specId(feature)), parts.join("\n\n") + "\n", { flag: "wx" });
    return get(specId(feature));
  };
  const createTicket = async (input, parentId) => {
    const ref = parseId(parentId);
    if (ref.kind !== "parent") throw new TrackerError("INVALID", `Parent must be a spec.md id: ${parentId}`);
    if (!await featureExists(ref.feature)) throw new TrackerError("NOT_FOUND", `Parent not found: ${parentId}`);
    const checked = await checkBlockers(input.blockedBy ?? []);
    if (checked.includes(specId(ref.feature))) throw new TrackerError("INVALID", `A sub-task cannot be blocked by its parent: ${parentId}`);
    const blockers = checked.map((b) => tokenOf(ref.feature, b));
    await mkdir2(issuesDir(ref.feature), { recursive: true });
    for (; ; ) {
      const files = await issueFiles(issuesDir(ref.feature));
      const highest = files.map(fileNumber).filter(Number.isFinite).reduce((a, b) => Math.max(a, b), 0);
      const n = highest + 1;
      const file = issueFileName(n, input.title);
      try {
        await writeFile2(join2(issuesDir(ref.feature), file), renderIssue(n, { ...input, blockedBy: blockers }), { flag: "wx" });
      } catch (e) {
        if (e.code === "EEXIST") continue;
        throw e;
      }
      return get(ticketId(ref.feature, file));
    }
  };
  const writeNextTicket = async (feature, title, text) => {
    await mkdir2(issuesDir(feature), { recursive: true });
    for (; ; ) {
      const files = await issueFiles(issuesDir(feature));
      const n = files.map(fileNumber).filter(Number.isFinite).reduce((a, b) => Math.max(a, b), 0) + 1;
      const file = issueFileName(n, title);
      try {
        await writeFile2(join2(issuesDir(feature), file), renumberIssue(text, n, title), { flag: "wx" });
      } catch (e) {
        if (e.code === "EEXIST") continue;
        throw e;
      }
      return ticketId(feature, file);
    }
  };
  const repoint = async (oldId, newId) => {
    for (const feature of await dirNames(join2(root, SCRATCH))) {
      const files = await issueFiles(issuesDir(feature));
      const holders = [
        { id: specId(feature), path: join2(featureDir(feature), "spec.md") },
        ...files.map((f) => ({ id: ticketId(feature, f), path: join2(issuesDir(feature), f) }))
      ];
      for (const holder of holders) {
        const data = await readText(holder.path);
        if (data === null) continue;
        const tokens = holder.id === specId(feature) ? parseSpec(data.text, feature).blockedBy : parseIssue(data.text, holder.id.split("/").pop()).blockedBy;
        const next = [];
        let touched = false;
        for (const token2 of tokens) {
          if (await resolveToken(feature, token2, files) !== oldId) {
            next.push(token2);
            continue;
          }
          touched = true;
          if (newId !== null) next.push(tokenOf(feature, newId));
        }
        if (!touched) continue;
        await writeFile2(holder.path, patchLine(data.text, "Blocked by", blockersValue([...new Set(next)])));
      }
    }
  };
  const extraFiles = async (feature) => {
    const list = async (path) => {
      try {
        return await readdir(path, { withFileTypes: true });
      } catch (e) {
        if (isNotFound2(e)) return [];
        throw e;
      }
    };
    const out = [];
    for (const d of await list(featureDir(feature))) {
      if (d.name === "spec.md" && d.isFile()) continue;
      if (d.name === "issues" && d.isDirectory()) {
        for (const i of await list(issuesDir(feature))) out.push(`issues/${i.name}${i.isDirectory() ? "/" : ""}`);
        continue;
      }
      out.push(`${d.name}${d.isDirectory() ? "/" : ""}`);
    }
    return out.sort();
  };
  const removeIfEmpty = async (path) => {
    try {
      await rmdir(path);
    } catch (e) {
      const c = e.code;
      if (c !== "ENOENT" && c !== "ENOTEMPTY" && c !== "EEXIST") throw e;
    }
  };
  const unlinkIfThere = (path) => unlink(path).catch((e) => {
    if (!isNotFound2(e)) throw e;
  });
  const setParent = async (id, parentId) => {
    const ref = parseId(id);
    const to = parseId(parentId);
    if (to.kind !== "parent") throw new TrackerError("INVALID", `A parent must be a feature (spec.md), not a ticket: ${parentId}`);
    if (ref.kind === "parent" && ref.feature === to.feature) throw new TrackerError("INVALID", `A task cannot be its own parent: ${id}`);
    const task = await get(id);
    if (!await featureExists(to.feature)) throw new TrackerError("NOT_FOUND", `Parent not found: ${parentId}`);
    if (ref.kind === "ticket" && ref.feature === to.feature) throw new TrackerError("INVALID", `${id} is already a ticket of ${parentId}`);
    if (ref.kind === "parent" && (await issueFiles(issuesDir(ref.feature))).length > 0) {
      throw new TrackerError("INVALID", `${id} has tickets of its own; a feature with tickets cannot become a ticket (two levels only)`);
    }
    if (ref.kind === "parent") {
      const extra = await extraFiles(ref.feature);
      if (extra.length > 0) {
        throw new TrackerError("INVALID", `${id} cannot become a ticket: its folder also holds ${extra.join(", ")}; move or remove those first`);
      }
    }
    const text = task.body === "" ? `# ${task.title}
` : task.body;
    const kept = task.blockedBy.filter((b) => b !== parentId).map((b) => tokenOf(to.feature, b));
    const newId = await writeNextTicket(to.feature, task.title, patchLine(text, "Blocked by", blockersValue(kept)));
    await repoint(task.id, newId);
    await unlinkIfThere(abs(task.id));
    if (ref.kind === "parent") {
      await removeIfEmpty(issuesDir(ref.feature));
      await removeIfEmpty(featureDir(ref.feature));
    }
    return get(newId);
  };
  const remove = async (id, opts) => {
    const task = await get(id);
    const ref = parseId(task.id);
    if (ref.kind === "ticket") {
      await repoint(task.id, null);
      await unlinkIfThere(abs(task.id));
      await removeIfEmpty(issuesDir(ref.feature));
      return [task.id];
    }
    const tickets = await issueFiles(issuesDir(ref.feature));
    if (tickets.length > 0 && !opts.withChildren) {
      throw new TrackerError("INVALID", `${id} has ${tickets.length} sub-task${tickets.length === 1 ? "" : "s"}; delete them with it (withChildren) or move them first`);
    }
    const ticketEntries = new Set(tickets.map((f) => `issues/${f}`));
    const extra = (await extraFiles(ref.feature)).filter((f) => !ticketEntries.has(f));
    if (extra.length > 0) {
      throw new TrackerError("INVALID", `${id} cannot be deleted: its folder also holds ${extra.join(", ")}; move or remove those first`);
    }
    const deleted = [];
    for (const file of [...tickets.map((f) => ticketId(ref.feature, f)), task.id]) {
      await repoint(file, null);
      await unlinkIfThere(abs(file));
      deleted.push(file);
    }
    await removeIfEmpty(issuesDir(ref.feature));
    await removeIfEmpty(featureDir(ref.feature));
    return deleted;
  };
  const removeParent = async (id) => {
    const ref = parseId(id);
    if (ref.kind === "parent") throw new TrackerError("INVALID", `${id} is a feature; it has no parent to remove`);
    const task = await get(id);
    const feature = await newFeature(task.title);
    const keep = task.blockedBy.length > 0;
    let text = specFromIssue(task.body, task.title, keep);
    if (keep) text = patchLine(text, "Blocked by", blockersValue(task.blockedBy.map((b) => tokenOf(feature, b))));
    if (task.claimed) text = patchLine(text, "Status", "ready-for-agent");
    await writeFile2(abs(specId(feature)), text, { flag: "wx" });
    await repoint(task.id, specId(feature));
    await unlinkIfThere(abs(task.id));
    await removeIfEmpty(issuesDir(ref.feature));
    return get(specId(feature));
  };
  return {
    remove,
    async list() {
      const now = Date.now();
      const out = [];
      for (const feature of await dirNames(join2(root, SCRATCH))) {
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
      if (typeof input.title !== "string" || input.title.trim() === "") {
        return Promise.reject(new TrackerError("INVALID", "Title is required"));
      }
      return input.parentId === void 0 ? createParent(input) : createTicket(input, input.parentId);
    },
    setState,
    edit,
    setParent,
    removeParent,
    setType(id, type) {
      return patch(id, "Type", type.trim());
    },
    async changeLabel() {
      throw new TrackerError("UNSUPPORTED", "Local tasks do not support labels");
    },
    async addBlocker(id, blockerId) {
      const task = await get(id);
      const blocker = await get(blockerId);
      if (task.id === blocker.id) throw new TrackerError("INVALID", "A task cannot block itself");
      if (task.parentId === blocker.id) throw new TrackerError("INVALID", "A sub-task cannot be blocked by its parent");
      if (blocker.parentId === task.id) throw new TrackerError("INVALID", "A feature cannot be blocked by its own sub-task");
      const seen = /* @__PURE__ */ new Set();
      const visit = async (at) => {
        if (at === task.id) throw new TrackerError("INVALID", "This dependency would create a cycle");
        if (seen.has(at)) return;
        seen.add(at);
        for (const b of (await get(at)).blockedBy) await visit(b);
      };
      await visit(blocker.id);
      const ids = [.../* @__PURE__ */ new Set([...task.blockedBy, blocker.id])];
      return patch(task.id, "Blocked by", blockersValue(ids.map((b) => tokenOf(parseId(task.id).feature, b))));
    },
    async claim(id) {
      if (parseId(id).kind !== "ticket") throw new TrackerError("INVALID", `Only a ticket can be claimed, not a feature: ${id}`);
      if ((await get(id)).state !== "ready-for-agent") throw new TrackerError("INVALID", `Only a ready-for-agent task can be claimed: ${id}`);
      return patch(id, "Status", "claimed");
    },
    async close(id, opts) {
      const task = await get(id);
      const closed = [await setState(task.id, "done")];
      if (opts.withChildren && task.kind === "parent") {
        const { feature } = parseId(task.id);
        for (const file of await issueFiles(issuesDir(feature))) {
          const child = await loadTicket(feature, file);
          if (child !== null && child.state !== "done") closed.push(await setState(child.id, "done"));
        }
      }
      return closed;
    }
  };
};

// src/core/sources.ts
var ALL = { create: true, subtasks: true, blockedBy: true, claim: true, delete: true };
var SOURCES = {
  local: { label: "Local", capabilities: ALL },
  github: { label: "GitHub", capabilities: { ...ALL, labels: true } }
};
var sourceInfo = (id) => ({ id, ...SOURCES[id] });
var knownSources = () => SOURCE_IDS.map(sourceInfo);
var availabilityOf = (e) => {
  return { status: e instanceof TrackerError && e.code === "GH_AUTH" ? "needs-login" : "unavailable", message: errorMessage(e) };
};
var sourceError = async (source, e) => {
  const fromError = availabilityOf(e).status;
  const asked = fromError === "needs-login" ? null : await source.availability().catch(() => null);
  return {
    source: source.id,
    code: e instanceof TrackerError ? e.code : "FAILED",
    message: errorMessage(e),
    availability: asked?.status === "needs-login" ? "needs-login" : fromError
  };
};
var createLocalSource = (root) => ({
  ...createLocalTracker(root),
  ...sourceInfo("local"),
  owns: (id) => id.startsWith(".scratch/"),
  availability: async () => ({ status: "ok" })
});
var createGithubSource = (root, exec, labels) => {
  const tracker2 = createGithubTracker(root, exec, labels);
  return {
    ...tracker2,
    ...sourceInfo("github"),
    // `42` is accepted as well as `#42`, as the GitHub tracker always did.
    owns: (id) => /^\s*#?\d+\s*$/.test(id),
    availability: async () => {
      try {
        await tracker2.preflight();
        return { status: "ok" };
      } catch (e) {
        return availabilityOf(e);
      }
    }
  };
};
var createCombinedTracker = (primary, sources) => {
  const sourceOf2 = (id) => {
    const owner = sources.find((s) => s.owns(id));
    if (owner !== void 0) return owner;
    if (sources.length === 1) return sources[0];
    throw new TrackerError("NOT_FOUND", `No source of this project has a task "${id}" (sources: ${known()})`);
  };
  const primarySource = sources.find((s) => s.id === primary) ?? sources[0];
  const ids = () => sources.map((s) => s.id);
  const known = () => ids().join(", ");
  const named2 = (id) => {
    const source = sources.find((s) => s.id === id);
    if (source === void 0) throw unknownSource(id, ids());
    return source;
  };
  const NO_LINKS = "tasks of different sources are never linked";
  const targetOf = (input) => {
    const asked = input.source === void 0 ? void 0 : named2(input.source);
    if (input.parentId === void 0) return asked ?? primarySource;
    const parent = sourceOf2(input.parentId);
    if (asked !== void 0 && asked !== parent) {
      throw new TrackerError(
        "INVALID",
        `A sub-task goes to its parent's source: ${input.parentId} is in ${parent.id}, not ${asked.id}; drop --source or pick a parent in ${asked.id}`
      );
    }
    return parent;
  };
  const create = async (input) => {
    const target = targetOf(input);
    for (const b of input.blockedBy ?? []) {
      const owner = sources.find((s) => s.owns(b));
      if (owner !== void 0 && owner !== target) {
        throw new TrackerError("INVALID", `Blocker ${b} is in ${owner.id}, but the new task goes to ${target.id}: ${NO_LINKS}`);
      }
    }
    const { source: _source, ...rest } = input;
    return target.create(rest);
  };
  const setParent = async (id, parentId) => {
    const child = sourceOf2(id);
    const parent = sourceOf2(parentId);
    if (child !== parent) {
      throw new TrackerError("INVALID", `${id} (${child.id}) and ${parentId} (${parent.id}) are in different sources: ${NO_LINKS}`);
    }
    return child.setParent(id, parentId);
  };
  const listAll = async (opts = {}) => {
    const asked = opts.source === void 0 ? sources : sources.filter((s) => s.id === opts.source);
    if (asked.length === 0) {
      throw unknownSource(String(opts.source), ids());
    }
    const results = await Promise.allSettled(asked.map((s) => s.list()));
    const failed = results.flatMap((r) => r.status === "rejected" ? [r.reason] : []);
    if (failed.length === asked.length) throw failed[0];
    const tasks = [];
    const errors = [];
    for (const [i, r] of results.entries()) {
      if (r.status === "fulfilled") tasks.push(...r.value);
      else errors.push(await sourceError(asked[i], r.reason));
    }
    return { tasks, errors };
  };
  return {
    primary: primarySource.id,
    sources,
    sourceOf: sourceOf2,
    listAll,
    list: async () => (await listAll()).tasks,
    get: async (id) => sourceOf2(id).get(id),
    create,
    setState: async (id, state2) => sourceOf2(id).setState(id, state2),
    setType: async (id, type) => sourceOf2(id).setType(id, type),
    changeLabel: async (id, label, mode) => sourceOf2(id).changeLabel(id, label, mode),
    addBlocker: async (id, blockerId) => {
      if (sourceOf2(id) !== sourceOf2(blockerId)) throw new TrackerError("INVALID", NO_LINKS);
      return sourceOf2(id).addBlocker(id, blockerId);
    },
    edit: async (id, changes) => sourceOf2(id).edit(id, changes),
    claim: async (id) => sourceOf2(id).claim(id),
    setParent,
    removeParent: async (id) => sourceOf2(id).removeParent(id),
    close: async (id, opts) => sourceOf2(id).close(id, opts),
    remove: async (id, opts) => sourceOf2(id).remove(id, opts)
  };
};

// src/core/openTracker.ts
var openTracker = async (root, exec) => {
  const config = await readConfig(root);
  const sources = config.sources.map(
    (id) => id === "local" ? createLocalSource(root) : createGithubSource(root, exec, config.labels)
  );
  return createCombinedTracker(config.primary, sources);
};

// src/core/publish.ts
import { existsSync } from "node:fs";
import { readFile as readFile3, writeFile as writeFile3 } from "node:fs/promises";
import { join as join3 } from "node:path";
var publishedComment = (url) => `Published to GitHub: ${url}`;
var named = (t) => `${t.id} (${t.title})`;
var blockersFirst = (tickets) => {
  const ids = new Set(tickets.map((t) => t.id));
  const done = /* @__PURE__ */ new Set();
  const out = [];
  const rest = [...tickets];
  while (rest.length > 0) {
    const i = Math.max(0, rest.findIndex((t) => t.blockedBy.every((b) => !ids.has(b) || done.has(b))));
    const [next] = rest.splice(i, 1);
    out.push(next);
    done.add(next.id);
  }
  return out;
};
var publishTask = async (root, tracker2, id) => {
  if (!tracker2.sources.some((s) => s.id === "github")) {
    throw new TrackerError("INVALID", "This project has no GitHub source; add one in Settings \u2192 Sources first");
  }
  const task = await tracker2.get(id);
  if (task.source !== "local") {
    throw new TrackerError("INVALID", `Only a local task can be published to GitHub; ${task.id} is in ${task.source}`);
  }
  if (task.state === "done") {
    throw new TrackerError("INVALID", `${task.id} is done (already published?); reopen it to publish it`);
  }
  const tickets = task.kind === "parent" ? blockersFirst(
    (await tracker2.listAll({ source: "local" })).tasks.filter((t) => t.parentId === task.id).sort((a, b) => a.id.localeCompare(b.id, void 0, { numeric: true }))
  ) : [];
  const created = [];
  const issueOf = /* @__PURE__ */ new Map();
  const localOf = /* @__PURE__ */ new Map();
  const publishOne = async (t, parentId) => {
    const blockedBy = t.blockedBy.flatMap((b) => {
      const to = issueOf.get(b);
      return to === void 0 ? [] : [to.id];
    });
    const made = await tracker2.create({
      title: t.title,
      body: issueDescription(t.body),
      ...t.state !== "done" ? { state: t.state } : {},
      ...t.type !== null ? { type: t.type } : {},
      ...parentId !== void 0 ? { parentId } : {},
      ...blockedBy.length > 0 ? { blockedBy } : {},
      source: parentId === void 0 ? "github" : void 0
    });
    created.push(made);
    issueOf.set(t.id, made);
    localOf.set(t.id, t);
    return t.state === "done" ? tracker2.setState(made.id, "done") : made;
  };
  let issue;
  const subIssues = [];
  let at = task;
  try {
    issue = await publishOne(task);
    for (const ticket of tickets) {
      at = ticket;
      subIssues.push({ from: ticket.id, task: await publishOne(ticket, issue.id) });
    }
  } catch (e) {
    if (created.length === 0) throw e;
    throw new TrackerError(
      "FAILED",
      `Publishing stopped at ${named(at)}: ${errorMessage(e)}. Created on GitHub: ${created.map(named).join(", ")}. The local task was left open; delete those issues or finish the rest by hand before publishing again`
    );
  }
  const closed = [];
  const published = `Published to GitHub as ${created.map(named).join(", ")}`;
  for (const [from, to] of issueOf) {
    const path = join3(root, ...from.split("/"));
    const comment = async () => {
      try {
        await writeFile3(path, withComment(await readFile3(path, "utf8"), publishedComment(to.url ?? to.id)));
      } catch (e) {
        throw new TrackerError("FAILED", `${published}, but the link comment could not be written to ${from}: ${errorMessage(e)}. ${progress(closed, issueOf, from)}`);
      }
    };
    const close = async () => {
      const local = localOf.get(from);
      if (local.state === "done") return;
      try {
        closed.push(await tracker2.setState(from, "done"));
      } catch (e) {
        throw new TrackerError("FAILED", `${published}, but ${from} could not be closed: ${errorMessage(e)}. ${progress(closed, issueOf, from)}`);
      }
    };
    if (existsSync(path)) {
      await comment();
      await close();
    } else {
      await close();
      await comment();
    }
  }
  return { from: task.id, issue, subIssues, closed };
};
var progress = (closed, issueOf, at) => {
  const ids = [...issueOf.keys()];
  const left = ids.slice(ids.indexOf(at));
  const done = closed.length === 0 ? "No local file was closed" : `Closed with their link: ${closed.map((t) => t.id).join(", ")}`;
  return `${done}; still open: ${left.join(", ")}. Close them by hand with a comment linking their issue`;
};

// src/service/models.ts
var MODELS_TTL_MS = 10 * 60 * 1e3;
var MODELS_TIMEOUT_MS = 60 * 1e3;
var ERROR_MAX = 500;
var ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;
var MODEL = /^[^\s/]+\/\S*[^\s/]$/;
var AGENT = /^\S+$/;
var parseModels = (stdout) => {
  const seen = /* @__PURE__ */ new Set();
  for (const raw of stdout.split(/\r?\n/)) {
    const line = raw.replace(ANSI, "").trim();
    if (MODEL.test(line)) seen.add(line);
  }
  return [...seen];
};
var record = (v) => typeof v === "object" && v !== null && !Array.isArray(v) ? v : null;
var nonBlank = (v) => typeof v === "string" && v.trim() !== "" ? v.trim() : null;
var dataOf = (stdout) => {
  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  const data = record(parsed)?.data;
  return Array.isArray(data) ? data : null;
};
var parseApiModels = (stdout) => {
  const data = dataOf(stdout);
  if (data === null) return null;
  const out = /* @__PURE__ */ new Map();
  for (const raw of data) {
    const m = record(raw);
    const provider = nonBlank(m?.providerID);
    const model = nonBlank(m?.id);
    if (m === null || provider === null || model === null) continue;
    const id = `${provider}/${model}`;
    if (!MODEL.test(id) || out.has(id)) continue;
    const variants = /* @__PURE__ */ new Set();
    if (Array.isArray(m.variants)) {
      for (const v of m.variants) {
        const vid = nonBlank(record(v)?.id);
        if (vid !== null) variants.add(vid);
      }
    }
    out.set(id, { id, name: nonBlank(m.name) ?? id, variants: [...variants] });
  }
  return [...out.values()];
};
var parseApiAgents = (stdout) => {
  const data = dataOf(stdout);
  if (data === null) return null;
  const out = /* @__PURE__ */ new Map();
  for (const raw of data) {
    const a = record(raw);
    const id = nonBlank(a?.id);
    if (a === null || id === null || !AGENT.test(id) || out.has(id)) continue;
    if (a.hidden === true || a.mode !== "primary" && a.mode !== "all") continue;
    out.set(id, { id, name: nonBlank(a.name) ?? id, description: nonBlank(a.description) ?? "" });
  }
  return [...out.values()];
};
var apiArgs = (path, directory) => [
  "api",
  "GET",
  path,
  "-H",
  `x-opencode-directory:${encodeURIComponent(directory)}`
];
var message = (e) => e instanceof Error ? e.message : String(e);
var clip = (s) => s.slice(0, ERROR_MAX);
var attempt = async (exec, what, args, directory, parse) => {
  try {
    const r = await exec("opencode", args, { cwd: directory, timeoutMs: MODELS_TIMEOUT_MS });
    if (r.code !== 0) return { error: `${what} failed: ${clip(r.stderr.trim() || r.stdout.trim() || `exit code ${r.code}`)}` };
    const parsed = parse(r.stdout);
    return parsed === null ? { error: `could not read the answer of ${what}` } : { ok: parsed };
  } catch (e) {
    return { error: `${what} failed: ${clip(message(e))}` };
  }
};
var cachedPerDirectory = (run, empty, wrap, now) => {
  const cache = /* @__PURE__ */ new Map();
  const running = /* @__PURE__ */ new Map();
  const go = async (directory) => {
    const r = await run(directory);
    if ("error" in r) return empty(r.error);
    cache.set(directory, { at: now(), value: r.value });
    return wrap(r.value);
  };
  return (directory) => {
    const hit = cache.get(directory);
    if (hit !== void 0 && now() - hit.at < MODELS_TTL_MS) return Promise.resolve(wrap(hit.value));
    const pending2 = running.get(directory);
    if (pending2 !== void 0) return pending2;
    const p = go(directory).finally(() => running.delete(directory));
    running.set(directory, p);
    return p;
  };
};
var createModelList = (exec, now = Date.now) => {
  const run = async (directory) => {
    const api = await attempt(exec, "opencode api GET /api/model", apiArgs("/api/model", directory), directory, (s) => {
      const m = parseApiModels(s);
      return m === null || m.length === 0 ? null : m;
    });
    if ("ok" in api) return { value: api.ok };
    const cli = await attempt(exec, "opencode models", ["models"], directory, parseModels);
    if ("error" in cli) return { error: `${api.error}; ${cli.error}` };
    if (cli.ok.length === 0) return { error: `${api.error}; opencode models listed no models` };
    return { value: cli.ok.map((id) => ({ id, name: id, variants: [], variantsKnown: false })) };
  };
  return cachedPerDirectory(
    run,
    (error2) => ({ models: [], error: error2 }),
    (models) => ({ models: models.map((m) => ({ ...m, variants: [...m.variants] })) }),
    now
  );
};
var createAgentList = (exec, now = Date.now) => {
  const run = async (directory) => {
    const api = await attempt(exec, "opencode api GET /api/agent", apiArgs("/api/agent", directory), directory, parseApiAgents);
    return "ok" in api ? { value: api.ok } : api;
  };
  return cachedPerDirectory(
    run,
    (error2) => ({ agents: [], error: error2 }),
    (agents) => ({ agents: agents.map((a) => ({ ...a })) }),
    now
  );
};

// src/service/skills.ts
import { readdir as readdir2, stat as stat2 } from "node:fs/promises";
import { homedir } from "node:os";
import { join as join4 } from "node:path";

// src/core/skills.ts
var MATT_SKILLS = [
  "grill-with-docs",
  "grilling",
  "domain-modeling",
  "to-spec",
  "to-tickets",
  "prototype",
  "implement",
  "implement-spec",
  "tdd",
  "code-review",
  "diagnosing-bugs",
  "triage"
];
var SUPERPOWERS_SKILLS = [
  "brainstorming",
  "writing-plans",
  "test-driven-development",
  "verification-before-completion",
  "requesting-code-review",
  "subagent-driven-development",
  "systematic-debugging"
];
var KNOWN_SKILLS = [...MATT_SKILLS, ...SUPERPOWERS_SKILLS];

// src/service/skills.ts
var SKILLS_TTL_MS = 5 * 60 * 1e3;
var skillRoots = (home, project) => [
  join4(home, ".config", "opencode", "skills"),
  join4(home, ".claude", "skills"),
  join4(home, ".agents", "skills"),
  join4(project, ".opencode", "skills"),
  join4(project, ".claude", "skills")
];
var isFile = async (path) => {
  try {
    return (await stat2(path)).isFile();
  } catch {
    return false;
  }
};
var isDir = async (path) => {
  try {
    return (await stat2(path)).isDirectory();
  } catch {
    return false;
  }
};
var dirs = async (path) => {
  try {
    return (await readdir2(path, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name);
  } catch {
    return [];
  }
};
var pluginSkillRoots = async (home) => {
  const npm = join4(home, ".cache", "opencode", "npm");
  const candidates = [];
  for (const plugin of await dirs(npm))
    for (const version of await dirs(join4(npm, plugin))) candidates.push(join4(npm, plugin, version, "node_modules", "superpowers", "skills"));
  const ok = await Promise.all(candidates.map(isDir));
  return candidates.filter((_, i) => ok[i]).sort((a, b) => a < b ? 1 : a > b ? -1 : 0);
};
var detectSkills = async (home, project, names = KNOWN_SKILLS) => {
  const roots = [...skillRoots(home, project), ...await pluginSkillRoots(home)];
  const hits = await Promise.all(
    names.map(async (name) => {
      const files = roots.map((r) => join4(r, name, "SKILL.md"));
      const ok = await Promise.all(files.map(isFile));
      return files.find((_, i) => ok[i]);
    })
  );
  return names.flatMap((name, i) => hits[i] === void 0 ? [] : [{ name, path: hits[i] }]);
};
var createSkillDetector = (home = homedir(), now = Date.now) => {
  const cache = /* @__PURE__ */ new Map();
  const result = (found) => ({
    found: found.map((f) => f.name),
    paths: Object.fromEntries(found.map((f) => [f.name, f.path]))
  });
  return async (directory) => {
    const hit = cache.get(directory);
    if (hit !== void 0 && now() - hit.at < SKILLS_TTL_MS) return result(hit.found);
    const found = await detectSkills(home, directory);
    cache.set(directory, { at: now(), found });
    return result(found);
  };
};

// src/service/queue.ts
import { homedir as homedir3 } from "node:os";
import { join as join6 } from "node:path";

// src/core/queue.ts
var MAX_START_FAILURES = 3;
var nextToStart = (queued, running, maxParallel) => queued.slice(0, Math.max(0, maxParallel - running));

// src/service/store.ts
import { randomBytes } from "node:crypto";
import { mkdir as mkdir3, readFile as readFile4, rename, writeFile as writeFile4 } from "node:fs/promises";
import { homedir as homedir2 } from "node:os";
import { dirname, join as join5 } from "node:path";
var dataDir = (variant = VARIANT, home = homedir2()) => join5(home, dataDirName(variant));
var code = (e) => e?.code;
var readJson = async (file, now = Date.now) => {
  let text;
  try {
    text = await readFile4(file, "utf8");
  } catch (e) {
    if (code(e) === "ENOENT") return null;
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    try {
      await rename(file, `${file}.corrupt-${now()}`);
    } catch (e) {
      if (code(e) !== "ENOENT") throw e;
    }
    return null;
  }
};
var writeJson = async (file, data) => {
  await mkdir3(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile4(tmp, `${JSON.stringify(data, null, 2)}
`, "utf8");
  await rename(tmp, file);
};
var chains = /* @__PURE__ */ new Map();
var serial = (file, fn) => {
  const run = (chains.get(file) ?? Promise.resolve()).then(fn);
  const tail = run.catch(() => {
  });
  chains.set(file, tail);
  void tail.then(() => {
    if (chains.get(file) === tail) chains.delete(file);
  });
  return run;
};

// src/service/queue.ts
var defaultQueueFile = (variant = VARIANT, home = homedir3()) => join6(dataDir(variant, home), "queue.json");
var DEFAULT_MAX_PARALLEL = 3;
var MAX_PARALLEL_LIMIT = 10;
var RESERVE_MS = 18e4;
var isEntry = (v) => {
  const e = v;
  return typeof e === "object" && e !== null && typeof e.taskId === "string" && typeof e.title === "string" && typeof e.prompt === "string" && (e.model === null || typeof e.model === "string") && (e.agent === null || typeof e.agent === "string") && (e.variant === void 0 || e.variant === null || typeof e.variant === "string") && (e.location === "worktree" || e.location === "project") && typeof e.queuedAt === "number" && (e.lastError === void 0 || typeof e.lastError === "string") && (e.failures === void 0 || typeof e.failures === "number" && Number.isFinite(e.failures));
};
var clampMax = (n) => typeof n === "number" && Number.isFinite(n) ? Math.min(MAX_PARALLEL_LIMIT, Math.max(1, Math.round(n))) : DEFAULT_MAX_PARALLEL;
var readQueueFile = async (file) => {
  const raw = await readJson(file);
  const projects = {};
  const src = raw?.projects;
  if (typeof src === "object" && src !== null && !Array.isArray(src)) {
    for (const [dir, q] of Object.entries(src)) {
      const p = q;
      if (typeof p !== "object" || p === null || !Array.isArray(p.entries)) continue;
      projects[dir] = { maxParallel: clampMax(p.maxParallel), entries: p.entries.filter(isEntry) };
    }
  }
  return { version: 1, projects };
};
var update = (file, dir, fn) => serial(file, async () => {
  const data = await readQueueFile(file);
  const q = data.projects[dir] ?? { maxParallel: DEFAULT_MAX_PARALLEL, entries: [] };
  const before = JSON.stringify(data.projects[dir] ?? null);
  const result = await fn(q);
  if (q.entries.length === 0) delete data.projects[dir];
  else data.projects[dir] = q;
  if (JSON.stringify(data.projects[dir] ?? null) !== before) await writeJson(file, data);
  return result;
});
var listQueue = async (file, dir) => (await readQueueFile(file)).projects[dir]?.entries ?? [];
var queuedProjects = async (file) => Object.entries((await readQueueFile(file)).projects).filter(([, q]) => q.entries.length > 0).map(([dir]) => dir);
var addToQueue = (file, dir, entry, maxParallel) => {
  forgetRemoval(file, dir, entry.taskId);
  return update(file, dir, (q) => {
    if (maxParallel !== void 0) q.maxParallel = clampMax(maxParallel);
    if (!q.entries.some((e) => e.taskId === entry.taskId)) q.entries.push(entry);
    return [...q.entries];
  });
};
var removeFromQueue = (file, dir, taskId) => {
  const p = pendingFor(file, dir);
  if (p.reserved.has(taskId) || p.inFlight.has(taskId)) p.removed.add(taskId);
  release(file, dir, taskId);
  return update(file, dir, (q) => {
    q.entries = q.entries.filter((e) => e.taskId !== taskId);
    return [...q.entries];
  });
};
var renameInQueue = (file, dir, from, to) => {
  const p = pendingFor(file, dir);
  const at = p.reserved.get(from);
  if (at !== void 0) {
    p.reserved.delete(from);
    p.reserved.set(to, at);
  }
  if (p.removed.delete(from)) p.removed.add(to);
  return update(file, dir, (q) => {
    q.entries = q.entries.map((e) => e.taskId === from ? { ...e, taskId: to } : e);
    return [...q.entries];
  });
};
var isStuck = (e) => (e.failures ?? 0) >= MAX_START_FAILURES;
var requeueFailed = (file, dir, entry, error2) => {
  release(file, dir, entry.taskId);
  if (forgetRemoval(file, dir, entry.taskId)) return listQueue(file, dir);
  const failures = (entry.failures ?? 0) + 1;
  const lastError = failures >= MAX_START_FAILURES ? `${error2} (failed ${failures} times; not retried automatically: move the card out of In Progress and back to try again)` : error2;
  return update(file, dir, (q) => {
    q.entries = q.entries.filter((e) => e.taskId !== entry.taskId);
    q.entries.unshift({ ...entry, lastError, failures });
    return [...q.entries];
  });
};
var pending = /* @__PURE__ */ new Map();
var pendingFor = (file, dir) => {
  const key = `${file}\0${dir}`;
  let p = pending.get(key);
  if (p === void 0) {
    p = { reserved: /* @__PURE__ */ new Map(), inFlight: /* @__PURE__ */ new Map(), removed: /* @__PURE__ */ new Set() };
    pending.set(key, p);
  }
  return p;
};
var release = (file, dir, taskId) => {
  pendingFor(file, dir).reserved.delete(taskId);
};
var forgetRemoval = (file, dir, taskId) => pendingFor(file, dir).removed.delete(taskId);
var inFlight = async (file, dir, taskId, fn) => {
  const p = pendingFor(file, dir);
  p.inFlight.set(taskId, (p.inFlight.get(taskId) ?? 0) + 1);
  try {
    return await fn();
  } finally {
    const n = (p.inFlight.get(taskId) ?? 1) - 1;
    if (n <= 0) p.inFlight.delete(taskId);
    else p.inFlight.set(taskId, n);
  }
};
var runningNow = (links, p, starting, now) => {
  for (const [taskId, at] of p.reserved) if (now - at >= RESERVE_MS) p.reserved.delete(taskId);
  const live = links.filter((l) => l.status === "busy" || l.status === "waiting");
  const liveTasks = new Set(live.map((l) => l.taskId));
  const starts = /* @__PURE__ */ new Set([...p.reserved.keys(), ...p.inFlight.keys(), ...starting]);
  let n = new Set(live.map((l) => l.sessionId)).size;
  for (const id of starts) if (!liveTasks.has(id)) n++;
  return n;
};
var takeFromQueue = (file, dir, input) => update(file, dir, async (q) => {
  if (input.maxParallel !== void 0) q.maxParallel = clampMax(input.maxParallel);
  if (q.entries.length === 0) return { taken: [], queue: [] };
  if (q.entries.every(isStuck)) return { taken: [], queue: [...q.entries] };
  const links = await input.links();
  if (links.some((l) => l.status === "error")) return { taken: [], queue: [...q.entries] };
  const live = new Set(links.filter((l) => l.status === "busy" || l.status === "waiting").map((l) => l.taskId));
  q.entries = q.entries.filter((e) => !live.has(e.taskId));
  const now = (input.now ?? Date.now)();
  const p = pendingFor(file, dir);
  const running = runningNow(links, p, [...input.starting ?? [], ...input.running ?? []], now);
  const ids = new Set(nextToStart(q.entries.filter((e) => !isStuck(e)).map((e) => e.taskId), running, q.maxParallel));
  const taken = q.entries.filter((e) => ids.has(e.taskId));
  q.entries = q.entries.filter((e) => !ids.has(e.taskId));
  for (const e of taken) p.reserved.set(e.taskId, now);
  return { taken, queue: [...q.entries] };
});

// src/service/sessions.ts
import { randomBytes as randomBytes2 } from "node:crypto";
import { homedir as homedir4 } from "node:os";
import { basename, dirname as dirname2, join as join7, sep } from "node:path";
var LINKS_PER_PROJECT = 500;
var defaultLinksFile = (variant = VARIANT, home = homedir4()) => join7(dataDir(variant, home), "links.json");
var worktreeBranch = (slug, variant = VARIANT) => `${branchPrefix(variant)}${slug}`;
var isLink = (v) => {
  const l = v;
  return typeof l === "object" && l !== null && typeof l.taskId === "string" && typeof l.sessionId === "string" && typeof l.directory === "string" && typeof l.createdAt === "number";
};
var readLinksFile = async (file) => {
  const raw = await readJson(file);
  const projects = {};
  const src = raw?.projects;
  if (typeof src === "object" && src !== null && !Array.isArray(src)) {
    for (const [dir, list] of Object.entries(src)) if (Array.isArray(list)) projects[dir] = list.filter(isLink);
  }
  return { version: 1, projects };
};
var listLinks = async (file, directory) => (await readLinksFile(file)).projects[directory] ?? [];
var addLink = (file, project, link) => serial(file, async () => {
  const data = await readLinksFile(file);
  const list = [...data.projects[project] ?? [], link];
  data.projects[project] = list.slice(-LINKS_PER_PROJECT);
  await writeJson(file, data);
});
var renameLinks = (file, project, from, to) => serial(file, async () => {
  const data = await readLinksFile(file);
  const list = data.projects[project] ?? [];
  if (!list.some((l) => l.taskId === from)) return;
  data.projects[project] = list.map((l) => l.taskId === from ? { ...l, taskId: to } : l);
  await writeJson(file, data);
});
var removeLinks = (file, project, taskId) => serial(file, async () => {
  const data = await readLinksFile(file);
  const list = data.projects[project] ?? [];
  if (!list.some((l) => l.taskId === taskId)) return;
  data.projects[project] = list.filter((l) => l.taskId !== taskId);
  await writeJson(file, data);
});
var STATUS_CHECK_MAX = 50;
var STATUS_CONCURRENCY = 8;
var unknownSession = (e) => {
  const err = e;
  return err?.status === 404 || err?.status === 410 || err?.code === "NOT_FOUND";
};
var STALE_LINK_MS = 24 * 60 * 60 * 1e3;
var linkStatuses = async (links, sessions, now = Date.now()) => {
  const out = /* @__PURE__ */ new Map();
  const status = sessions?.status;
  const newest = /* @__PURE__ */ new Map();
  for (const l of links) {
    const n = newest.get(l.taskId);
    if (n === void 0 || l.createdAt >= n.createdAt) newest.set(l.taskId, l);
  }
  const ask = [...newest.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, STATUS_CHECK_MAX);
  const failed = (l) => now - l.createdAt >= STALE_LINK_MS ? "unknown" : "error";
  if (status === void 0) {
    for (const l of ask) out.set(l.sessionId, failed(l));
    return out;
  }
  let next = 0;
  const worker = async () => {
    while (next < ask.length) {
      const l = ask[next++];
      try {
        out.set(l.sessionId, await status(l.sessionId));
      } catch (e) {
        out.set(l.sessionId, unknownSession(e) ? "unknown" : failed(l));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(STATUS_CONCURRENCY, ask.length) }, worker));
  return out;
};
var withStatus = async (links, sessions) => {
  const statuses = await linkStatuses(links, sessions);
  return links.map((l) => ({ ...l, status: statuses.get(l.sessionId) ?? "unknown" }));
};
var isInside = (dir, root) => dir === root || dir.startsWith(root.endsWith(sep) ? root : `${root}${sep}`);
var worktreeSlug = (taskId, title, suffix = randomBytes2(3).toString("hex")) => {
  const base = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  const name = base(title) || base(taskId.replace(/^.*\//, "").replace(/\.md$/, "")) || "task";
  return `${name}-${suffix}`;
};
var worktreesRoot = (directory) => join7(dirname2(directory), `${basename(directory)}-worktrees`);
var message2 = (e) => e instanceof Error ? e.message : String(e);
var START_RETRY_MS = [1e3, 3e3, 6e3];
var notReadyYet = (e) => e?.status === 503;
var realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
var startRetrying = async (deps2, input) => {
  const sleep = deps2.sleep ?? realSleep;
  for (let attempt2 = 0; ; attempt2++) {
    try {
      return await deps2.sessions.start(input);
    } catch (e) {
      const ms = START_RETRY_MS[attempt2];
      if (ms === void 0 || !notReadyYet(e)) throw e;
      await sleep(ms);
    }
  }
};
var removeWorktree = async (deps2, directory, path, branch) => {
  const log = deps2.log ?? ((m) => console.error(m));
  const run = async (args, what) => {
    try {
      const r = await deps2.exec("git", ["-C", directory, ...args], { cwd: directory });
      if (r.code === 0) return true;
      log(`icf-kanban: could not remove the ${what}: ${(r.stderr || r.stdout).trim() || `git exited ${r.code}`}`);
    } catch (e) {
      log(`icf-kanban: could not remove the ${what}: ${message2(e)}`);
    }
    return false;
  };
  const removed = await run(["worktree", "remove", "--force", path], `worktree ${path}`);
  await run(["branch", "-D", branch], `branch ${branch}`);
  return removed;
};
var startSession = async (input, deps2) => {
  let worktree = null;
  let branch = "";
  if (input.location === "worktree") {
    const slug = worktreeSlug(input.taskId, input.title, deps2.suffix?.());
    const path = join7(worktreesRoot(input.directory), slug);
    branch = worktreeBranch(slug);
    const r = await deps2.exec("git", ["-C", input.directory, "worktree", "add", "-b", branch, path], { cwd: input.directory });
    if (r.code !== 0) {
      throw new TrackerError("FAILED", `Could not create the worktree ${path}: ${(r.stderr || r.stdout).trim() || `git exited ${r.code}`}`);
    }
    worktree = path;
  }
  const cwd = worktree ?? input.directory;
  let started;
  try {
    started = await startRetrying(deps2, {
      prompt: input.prompt,
      directory: cwd,
      title: input.title,
      ...input.model !== null ? { model: input.model } : {},
      ...input.agent !== null ? { agent: input.agent } : {},
      ...input.variant !== null ? { variant: input.variant } : {}
    });
  } catch (e) {
    const kept = worktree === null || await removeWorktree(deps2, input.directory, worktree, branch) ? "" : ` The worktree ${worktree} could not be removed; remove it with git worktree remove if you do not need it.`;
    throw new TrackerError("FAILED", `Could not start the session: ${message2(e).replace(/\.$/, "")}.${kept}`);
  }
  const directory = started.directory ?? cwd;
  let linkError;
  try {
    await addLink(deps2.linksFile, input.directory, { taskId: input.taskId, sessionId: started.sessionId, directory, createdAt: Date.now() });
  } catch (e) {
    linkError = `The session ${started.sessionId} started, but its link to the card could not be saved (${message2(e)}); the card will not follow it.`;
    (deps2.log ?? ((m) => console.error(m)))(`icf-kanban: ${linkError}`);
  }
  return { sessionId: started.sessionId, directory, worktree, ...linkError !== void 0 ? { linkError } : {} };
};

// src/service/routes.ts
var STATES = ["needs-triage", "needs-info", "ready-for-agent", "ready-for-human", "wontfix", "done"];
var InvalidRequest = class extends Error {
};
var invalid = (message3) => {
  throw new InvalidRequest(message3);
};
var error = (status, code2, message3) => ({ status, json: { error: { code: code2, message: message3 } } });
var isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var optional = (body, key) => {
  const v = body[key];
  if (v === void 0 || v === null) return null;
  return typeof v === "string" ? v.trim() === "" ? null : v.trim() : invalid(`"${key}" must be a string or null`);
};
var str = (body, key) => {
  const v = body[key];
  return typeof v === "string" && v.trim() !== "" ? v : invalid(`"${key}" must be a non-empty string`);
};
var state = (v, key) => typeof v === "string" && STATES.includes(v) ? v : invalid(`"${key}" must be one of ${STATES.join(", ")}`);
var directoryOf = async (body) => {
  if (!isObject(body)) return invalid('Request body must be a JSON object with "directory"');
  const dir = body.directory;
  if (typeof dir !== "string" || !isAbsolute(dir)) return invalid('"directory" must be an absolute path');
  let isDir2 = false;
  try {
    isDir2 = (await stat3(dir)).isDirectory();
  } catch {
  }
  return isDir2 ? dir : invalid(`"directory" is not an existing directory: ${dir}`);
};
var newTask = (v) => {
  if (!isObject(v)) return invalid('"input" must be an object with "title"');
  const task = { title: str(v, "title") };
  if (v.body !== void 0) task.body = typeof v.body === "string" ? v.body : invalid('"input.body" must be a string');
  if (v.type !== void 0) task.type = str(v, "type");
  if (v.state !== void 0) task.state = state(v.state, "input.state");
  if (v.parentId !== void 0) task.parentId = str(v, "parentId");
  if (v.source !== void 0) task.source = str(v, "source");
  if (v.blockedBy !== void 0) {
    const b = v.blockedBy;
    task.blockedBy = Array.isArray(b) && b.every((id) => typeof id === "string" && id.trim() !== "") ? b : invalid('"input.blockedBy" must be an array of task ids');
  }
  return task;
};
var withChildrenOf = (body) => {
  const w = body.withChildren;
  return w === void 0 ? false : typeof w === "boolean" ? w : invalid('"withChildren" must be a boolean');
};
var defaultCliPath = () => fileURLToPath(new URL("../build/cli/task-board.mjs", import.meta.url));
var linksFile = (deps2) => deps2.linksFile ?? defaultLinksFile();
var queueFile = (deps2) => deps2.queueFile ?? defaultQueueFile();
var location = (v, key) => v === "worktree" || v === "project" ? v : invalid(`"${key}" must be "worktree" or "project"`);
var queueEntry = (v) => {
  if (!isObject(v)) return invalid('"entry" must be an object');
  const queuedAt = v.queuedAt;
  return {
    taskId: str(v, "taskId"),
    title: str(v, "title"),
    prompt: str(v, "prompt"),
    model: optional(v, "model"),
    agent: optional(v, "agent"),
    variant: optional(v, "variant"),
    location: location(v.location, "entry.location"),
    queuedAt: queuedAt === void 0 ? Date.now() : typeof queuedAt === "number" ? queuedAt : invalid('"entry.queuedAt" must be a number')
  };
};
var maxParallelOf = (body) => body.maxParallel === void 0 ? void 0 : typeof body.maxParallel === "number" ? clampMax(body.maxParallel) : invalid('"maxParallel" must be a number');
var start = async (dir, input, deps2) => {
  if (deps2.sessions === void 0) throw new TrackerError("FAILED", "Starting sessions from the service is not available");
  const sessions = deps2.sessions;
  try {
    return await inFlight(
      queueFile(deps2),
      dir,
      input.taskId,
      () => startSession(
        { directory: dir, ...input },
        {
          exec: deps2.exec,
          sessions,
          linksFile: linksFile(deps2),
          ...deps2.suffix ? { suffix: deps2.suffix } : {},
          ...deps2.log ? { log: deps2.log } : {},
          ...deps2.sleep ? { sleep: deps2.sleep } : {}
        }
      )
    );
  } finally {
    release(queueFile(deps2), dir, input.taskId);
  }
};
var logOf = (deps2) => deps2.log ?? ((m) => console.error(m));
var bestEffort = async (deps2, message3, action) => {
  try {
    await action();
  } catch (e) {
    logOf(deps2)(`${message3}: ${errorMessage(e)}`);
  }
};
var liveLinks = async (dir, deps2) => withStatus(await listLinks(linksFile(deps2), dir), deps2.sessions);
var ERROR_MAX2 = 500;
var drainProject = async (dir, deps2) => {
  const { taken } = await takeFromQueue(queueFile(deps2), dir, { links: () => liveLinks(dir, deps2) });
  const log = logOf(deps2);
  await Promise.all(
    taken.map(async (e) => {
      try {
        await start(dir, { taskId: e.taskId, title: e.title, prompt: e.prompt, model: e.model, agent: e.agent, variant: e.variant ?? null, location: e.location }, deps2);
        forgetRemoval(queueFile(deps2), dir, e.taskId);
      } catch (err) {
        const why = errorMessage(err).slice(0, ERROR_MAX2);
        log(`icf-kanban: could not start the queued task ${e.taskId}: ${why}`);
        await requeueFailed(queueFile(deps2), dir, e, why).catch(
          (w) => log(`icf-kanban: could not put ${e.taskId} back in the queue: ${errorMessage(w)}`)
        );
      }
    })
  );
};
var DRAIN_EVENTS = /* @__PURE__ */ new Set(["turn-finished", "turn-failed"]);
var onSessionEvent = async (req, deps2) => {
  const { event } = req;
  if (!DRAIN_EVENTS.has(event.type) || event.session.parentId !== null) return;
  const dir = event.project.directory;
  for (const project of await queuedProjects(queueFile(deps2))) {
    const links = await listLinks(linksFile(deps2), project);
    const ours = links.some((l) => l.sessionId === event.session.id) || dir !== null && (isInside(dir, project) || isInside(dir, worktreesRoot(project)) || links.some((l) => isInside(dir, l.directory)));
    if (ours) await drainProject(project, deps2);
  }
};
var modelLists = /* @__PURE__ */ new WeakMap();
var modelList = (deps2) => {
  if (deps2.models !== void 0) return deps2.models;
  let list = modelLists.get(deps2.exec);
  if (list === void 0) {
    list = createModelList(deps2.exec);
    modelLists.set(deps2.exec, list);
  }
  return list;
};
var agentLists = /* @__PURE__ */ new WeakMap();
var agentList = (deps2) => {
  if (deps2.agents !== void 0) return deps2.agents;
  let list = agentLists.get(deps2.exec);
  if (list === void 0) {
    list = createAgentList(deps2.exec);
    agentLists.set(deps2.exec, list);
  }
  return list;
};
var defaultSkills = null;
var skillDetector = (deps2) => deps2.skills ?? (defaultSkills ??= createSkillDetector());
var tracker = (dir, deps2) => openTracker(dir, deps2.exec);
var configAnswer = (config) => ({ ...config, sources: config.sources.map(sourceInfo), known: knownSources() });
var followMove = async (id, task, dir, deps2) => {
  if (task.id === id) return;
  const rekey = (what, action) => bestEffort(deps2, `icf-kanban: ${id} is now ${task.id}, but its ${what} could not follow`, action);
  await rekey("session links", () => renameLinks(linksFile(deps2), dir, id, task.id));
  await rekey("queue entry", () => renameInQueue(queueFile(deps2), dir, id, task.id));
};
var sourceChange = (value) => {
  const keys = typeof value === "object" && value !== null && !Array.isArray(value) ? Object.keys(value) : [];
  const key = keys[0];
  if (keys.length !== 1 || key !== "add" && key !== "remove" && key !== "primary") {
    return invalid('"change" must be one of {add}, {remove} and {primary} with a source id');
  }
  const id = value[key];
  if (typeof id !== "string" || !SOURCE_IDS.includes(id)) {
    return invalid(`"change.${key}" must be ${SOURCE_IDS.map((s) => `"${s}"`).join(" or ")}`);
  }
  return { [key]: id };
};
var existingConfig = async (dir) => {
  try {
    return await readConfig(dir);
  } catch (e) {
    if (e instanceof TrackerError && e.code === "NOT_CONFIGURED") return null;
    throw e;
  }
};
var withoutCredentials = (url) => /^https?:\/\//i.test(url) ? url.replace(/^(https?:\/\/)[^@/]*@/i, "$1") : url.replace(/^([a-z+]+:\/\/[^:@/]*):[^@/]*@/i, "$1@");
var githubRemote = (output) => {
  const remotes = [];
  for (const line of output.split(/\r?\n/)) {
    const m = /^(\S+)\s+(\S+)/.exec(line);
    if (m === null) continue;
    const url = m[2];
    if (/^(?:[a-z+]+:\/\/)?(?:[^@/\s]+@)?github\.com[:/]/i.test(url)) remotes.push({ name: m[1], url: withoutCredentials(url) });
  }
  return (remotes.find((r) => r.name === "origin") ?? remotes[0])?.url ?? null;
};
var detectRemote = async (dir, exec) => {
  const r = await exec("git", ["remote", "-v"], { cwd: dir });
  return r.code === 0 ? githubRemote(r.stdout) : null;
};
var mainCheckout = async (dir, exec) => {
  const r = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: dir, timeoutMs: 1e4 });
  const common = r.code === 0 ? r.stdout.trim() : "";
  return isAbsolute(common) && basename2(common) === ".git" ? dirname3(common) : null;
};
var real = async (path) => {
  try {
    return await realpath(path);
  } catch {
    return null;
  }
};
var projectOf = async (dir, candidates, exec) => {
  const checkout = await mainCheckout(dir, exec);
  const root = checkout === null ? null : await real(checkout);
  if (root === null) return null;
  const resolved = (await Promise.all(candidates.map(async (c) => ({ given: c, path: await real(c) })))).flatMap(
    (c) => c.path === null ? [] : [{ given: c.given, path: c.path }]
  );
  const holding = resolved.filter((c) => isInside(root, c.path)).sort((a, b) => b.path.length - a.path.length);
  if (holding[0] !== void 0) return holding[0].given;
  const within = resolved.filter((c) => isInside(c.path, root));
  return within.length === 1 ? within[0].given : null;
};
var POST = {
  /** `directory` here is any directory (a session's worktree), not a project's. */
  "/project/of": async (body, dir, deps2) => {
    const candidates = body.candidates;
    if (!Array.isArray(candidates) || !candidates.every((c) => typeof c === "string" && isAbsolute(c))) {
      return invalid('"candidates" must be an array of absolute paths');
    }
    return { project: await projectOf(dir, candidates, deps2.exec) };
  },
  "/config/read": async (_body, dir) => {
    try {
      return { config: configAnswer(await readConfig(dir)) };
    } catch (e) {
      if (e instanceof TrackerError && (e.code === "NOT_CONFIGURED" || e.code === "UNSUPPORTED")) {
        return { error: { code: e.code, message: e.message } };
      }
      throw e;
    }
  },
  "/config/init": async (body, dir, deps2) => {
    const kind = body.tracker;
    if (kind !== "local" && kind !== "github") return invalid('"tracker" must be "local" or "github"');
    const alreadySetUp = (tracker2) => {
      throw new TrackerError(
        "INVALID",
        `docs/agents/issue-tracker.md already configures the ${tracker2} tracker; it was left unchanged`
      );
    };
    const existing = await existingConfig(dir);
    if (existing !== null && existing.primary !== kind) alreadySetUp(existing.primary);
    if (kind === "github" && await detectRemote(dir, deps2.exec) === null) {
      throw new TrackerError("INVALID", "This folder has no GitHub remote; add one or choose Local");
    }
    const gh = kind === "github" ? createGithubTracker(dir, deps2.exec, await readLabels(dir)) : null;
    await gh?.preflight();
    await writeConfig(dir, kind);
    const config = await readConfig(dir);
    if (config.primary !== kind) alreadySetUp(config.primary);
    await gh?.setupLabels();
    return { config: configAnswer(config) };
  },
  /**
   * Settings → Sources: `change` is `{add}`, `{remove}` or `{primary}` with a source id; the same file
   * as `task-board init --add/--remove/--primary`. A primary change over a template edited by hand
   * answers `{confirm: message}` and writes nothing; the panel asks and sends it again with `force`.
   * A primary change that kept sections added by hand also answers `warning`, naming them.
   * A newly added GitHub source is checked (remote, gh) first and gets its labels, as in /config/init.
   */
  "/config/sources": async (body, dir, deps2) => {
    const change = sourceChange(body.change);
    const force = body.force === true;
    const config = await readConfig(dir);
    const id = "add" in change ? change.add : "primary" in change ? change.primary : null;
    const gh = id === "github" && !config.sources.includes("github") ? createGithubTracker(dir, deps2.exec, config.labels) : null;
    if (gh !== null) {
      if (await detectRemote(dir, deps2.exec) === null) throw new TrackerError("INVALID", "This folder has no GitHub remote; add one first");
      await gh.preflight();
    }
    const label = (id2) => sourceInfo(id2).label;
    const keptText = (old, kept) => `These sections were added by hand and are kept: ${quotedTitles(kept)}. They may still describe ${label(old)}; review them.`;
    let changed;
    try {
      changed = await changeSources(dir, change, { force });
    } catch (e) {
      if (e instanceof EditedTemplateError) {
        const kept = e.keptSections.length > 0 ? ` ${keptText(e.primary, e.keptSections)}` : "";
        return {
          confirm: `The ${label(e.primary)} instructions in docs/agents/issue-tracker.md were edited by hand. Making ${label(change.primary)} the primary source removes every section of the ${label(e.primary)} template, wherever it stands in the file, with those edits, and writes its own template instead.${kept} Additional sources stay as they are.`
        };
      }
      throw e;
    }
    await gh?.setupLabels();
    const { keptSections, ...next } = changed;
    if (keptSections.length === 0) return { config: configAnswer(next) };
    return { config: configAnswer(next), warning: `Changed the primary source. ${keptText(config.primary, keptSections)}` };
  },
  "/config/detect": async (_body, dir, deps2) => ({ remote: await detectRemote(dir, deps2.exec) }),
  /** `errors`: one per source that failed (SourceError); the other sources' tasks are still listed. */
  "/tasks/list": async (_body, dir, deps2) => await (await tracker(dir, deps2)).listAll(),
  "/tasks/get": async (body, dir, deps2) => {
    const id = str(body, "id");
    return { task: await (await tracker(dir, deps2)).get(id) };
  },
  "/tasks/create": async (body, dir, deps2) => {
    const input = newTask(body.input);
    return { task: await (await tracker(dir, deps2)).create(input) };
  },
  "/tasks/state": async (body, dir, deps2) => {
    const id = str(body, "id");
    const to = state(body.state, "state");
    return { task: await (await tracker(dir, deps2)).setState(id, to) };
  },
  "/tasks/label": async (body, dir, deps2) => {
    const mode = body.mode;
    if (mode !== "add" && mode !== "remove") return invalid('"mode" must be add or remove');
    return { task: await (await tracker(dir, deps2)).changeLabel(str(body, "id"), str(body, "label"), mode) };
  },
  "/tasks/blocker": async (body, dir, deps2) => {
    return { task: await (await tracker(dir, deps2)).addBlocker(str(body, "id"), str(body, "blockerId")) };
  },
  "/tasks/type": async (body, dir, deps2) => {
    const id = str(body, "id");
    const type = str(body, "type");
    return { task: await (await tracker(dir, deps2)).setType(id, type) };
  },
  /** Title and/or description (the tracker checks a blank title); the task keeps its id. */
  "/tasks/edit": async (body, dir, deps2) => {
    const id = str(body, "id");
    const changes = {};
    for (const key of ["title", "body"]) {
      const v = body[key];
      if (v === void 0) continue;
      changes[key] = typeof v === "string" ? v : invalid(`"${key}" must be a string`);
    }
    if (Object.keys(changes).length === 0) return invalid('Give "title", "body" or both');
    return { task: await (await tracker(dir, deps2)).edit(id, changes) };
  },
  /**
   * Links an existing task under an existing parent. The answer's task can have a new id (local:
   * the file moved); the task's session links and queue entry are re-keyed to it first.
   */
  "/tasks/parent": async (body, dir, deps2) => {
    const id = str(body, "id");
    const parentId = str(body, "parentId");
    const task = await (await tracker(dir, deps2)).setParent(id, parentId);
    await followMove(id, task, dir, deps2);
    return { task };
  },
  /** Unlinks a sub-task from its parent; a changed id (local: it became a feature) is re-keyed as in /tasks/parent. */
  "/tasks/unparent": async (body, dir, deps2) => {
    const id = str(body, "id");
    const task = await (await tracker(dir, deps2)).removeParent(id);
    await followMove(id, task, dir, deps2);
    return { task };
  },
  /**
   * Publishes a local task to GitHub (`to`, optional, is "github"): an issue, its tickets as sub-issues,
   * then the local files closed with a link. Half done on GitHub: 422 FAILED naming the created issues.
   */
  "/tasks/publish": async (body, dir, deps2) => {
    const id = str(body, "id");
    if (body.to !== void 0 && body.to !== "github") return invalid('"to" must be "github"');
    return await publishTask(dir, await tracker(dir, deps2), id);
  },
  "/tasks/close": async (body, dir, deps2) => {
    const id = str(body, "id");
    return { tasks: await (await tracker(dir, deps2)).close(id, { withChildren: withChildrenOf(body) }) };
  },
  /**
   * Deletes the task (and with `withChildren` its sub-tasks); answers every deleted id. Their session
   * links and queue entries go too. The delete is done by then, so a failing cleanup is only logged,
   * each on its own (a broken links file does not keep the queue entry).
   */
  "/tasks/delete": async (body, dir, deps2) => {
    const id = str(body, "id");
    const deleted = await (await tracker(dir, deps2)).remove(id, { withChildren: withChildrenOf(body) });
    for (const taskId of deleted) {
      const why = (what) => `icf-kanban: ${taskId} was deleted, but its ${what} could not be removed`;
      await bestEffort(deps2, why("session links"), () => removeLinks(linksFile(deps2), dir, taskId));
      await bestEffort(deps2, why("queue entry"), () => removeFromQueue(queueFile(deps2), dir, taskId));
    }
    return { deleted };
  },
  "/sessions/start": async (body, dir, deps2) => {
    const taskId = str(body, "taskId");
    const title = str(body, "title");
    const prompt = str(body, "prompt");
    const model = optional(body, "model");
    const agent = optional(body, "agent");
    const variant = optional(body, "variant");
    const where = location(body.location, "location");
    return start(dir, { taskId, title, prompt, model, agent, variant, location: where }, deps2);
  },
  /** Links with the live status of their session (idle, busy, waiting, unknown). */
  "/links/list": async (_body, dir, deps2) => ({
    links: (await liveLinks(dir, deps2)).map((l) => l.status === "error" ? { ...l, status: "unknown" } : l)
  }),
  /** A session the panel started itself (path A), so the queue counts it while it runs. */
  "/links/add": async (body, dir, deps2) => {
    const taskId = str(body, "taskId");
    const sessionId = str(body, "sessionId");
    const at = optional(body, "sessionDirectory");
    if (at !== null && !isAbsolute(at)) return invalid('"sessionDirectory" must be an absolute path');
    await addLink(linksFile(deps2), dir, { taskId, sessionId, directory: at ?? dir, createdAt: Date.now() });
    release(queueFile(deps2), dir, taskId);
    return {};
  },
  /** `{ models: [{ id: 'provider/model', name, variants }] }`; a failure is `{ models: [], error }`, never an error status. */
  "/models/list": async (_body, dir, deps2) => modelList(deps2)(dir),
  /** `{ agents: [{ id, name, description }] }` (session agents); a failure is `{ agents: [], error }`, never an error status. */
  "/agents/list": async (_body, dir, deps2) => agentList(deps2)(dir),
  /** `{ found: [...], paths: {name: SKILL.md} }`: which of the known skills (core/skills.ts) are installed for this project, plugin cache included. */
  "/skills/detect": async (_body, dir, deps2) => skillDetector(deps2)(dir),
  "/queue/list": async (_body, dir, deps2) => ({ queue: await listQueue(queueFile(deps2), dir) }),
  "/queue/add": async (body, dir, deps2) => ({ queue: await addToQueue(queueFile(deps2), dir, queueEntry(body.entry), maxParallelOf(body)) }),
  "/queue/remove": async (body, dir, deps2) => ({ queue: await removeFromQueue(queueFile(deps2), dir, str(body, "taskId")) }),
  "/queue/take": async (body, dir, deps2) => {
    const ids = (key) => {
      const s = body[key];
      return s === void 0 ? [] : Array.isArray(s) && s.every((id) => typeof id === "string") ? s : invalid(`"${key}" must be an array of task ids`);
    };
    const max = maxParallelOf(body);
    return takeFromQueue(queueFile(deps2), dir, {
      ...max !== void 0 ? { maxParallel: max } : {},
      starting: ids("starting"),
      running: ids("running"),
      links: () => liveLinks(dir, deps2)
    });
  }
};
var GET = {
  "/health": () => ({}),
  "/cli": (deps2) => ({ path: deps2.cliPath ?? defaultCliPath() })
};
var handle = async (method, path, body, deps2) => {
  try {
    const m = method.toUpperCase();
    const get = GET[path];
    const post = POST[path];
    if (path === SESSION_EVENTS_PATH) {
      if (m !== "POST") return error(405, "INVALID", `${path} does not accept ${m}`);
      const req = readSessionEventRequest(JSON.stringify(body ?? null));
      if (req === null) return error(400, "INVALID", "Not a session event of a known wire version");
      return { status: 200, json: { ok: true }, after: () => onSessionEvent(req, deps2) };
    }
    if (get === void 0 && post === void 0) return error(404, "NOT_FOUND", `No route ${path}`);
    if (m === "GET" && get !== void 0) return { status: 200, json: get(deps2) };
    if (m === "POST" && post !== void 0) {
      const dir = await directoryOf(body);
      return { status: 200, json: await post(body, dir, deps2) };
    }
    return error(405, "INVALID", `${path} does not accept ${m}`);
  } catch (e) {
    if (e instanceof InvalidRequest) return error(400, "INVALID", e.message);
    if (e instanceof TrackerError) return error(422, e.code, e.message);
    return error(500, "FAILED", errorMessage(e));
  }
};

// src/service/main.ts
var MAX_BODY = 1024 * 1024;
var token = process.env.OPENCHAMBER_SERVICE_TOKEN ?? "";
var port = Number(process.env.OPENCHAMBER_SERVICE_PORT);
if (token === "" || !Number.isInteger(port) || port <= 0) {
  console.error("icf-kanban service: OPENCHAMBER_SERVICE_PORT and OPENCHAMBER_SERVICE_TOKEN are required");
  process.exit(1);
}
var expected = Buffer.from(`Bearer ${token}`);
var host = createServiceHost({ env: process.env });
var deps = {
  exec: realExec,
  sessions: { start: (input) => host.sessions.start(input), status: async (id) => (await host.sessions.status(id)).status }
};
var authorized = (req) => {
  const got = Buffer.from(req.headers.authorization ?? "");
  return got.length === expected.length && timingSafeEqual(got, expected);
};
var send = (res, status, json) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" }).end(JSON.stringify(json));
};
var TooLarge = class extends Error {
};
var readBody = async (req) => {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new TooLarge();
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString("utf8");
};
var server = createServer((req, res) => {
  void (async () => {
    if (!authorized(req)) {
      res.writeHead(401).end();
      return;
    }
    const path = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
    let body;
    try {
      const text = await readBody(req);
      body = text.trim() === "" ? void 0 : JSON.parse(text);
    } catch (e) {
      if (e instanceof TooLarge) send(res, 413, { error: { code: "INVALID", message: "Request body is too large" } });
      else send(res, 400, { error: { code: "INVALID", message: "Request body is not valid JSON" } });
      return;
    }
    const reply = await handle(req.method ?? "GET", path, body, deps);
    send(res, reply.status, reply.json);
    await reply.after?.().catch((e) => console.error(`icf-kanban: ${e instanceof Error ? e.message : String(e)}`));
  })().catch((e) => {
    if (!res.headersSent) send(res, 500, { error: { code: "FAILED", message: e instanceof Error ? e.message : String(e) } });
    else res.destroy();
  });
});
server.listen(port, "127.0.0.1");
void publishInstructions(host, defaultCliPath());
var stop = () => {
  server.close(() => process.exit(0));
  server.closeAllConnections();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
