# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body-file /tmp/issue-body.md`. For multi-line bodies, write a file and use --body-file.
- **Read an issue**: `gh issue view <number> --comments`.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v`.

## The ticket carries its own status

Whoever works on a ticket keeps its status current, so a human glancing at the tracker sees what
is being worked on, what stalled and what is done.

- Claim it first: `gh issue edit <n> --add-assignee @me`.
- Link the pull request with `Closes #<n>`.

## Pull requests as a triage surface

**PRs as a request surface: no.**

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Claim**: `gh issue edit <n> --add-assignee @me`, the session's first write.

## Lifecycle and handoff

A ticket moves from ready to claimed to done; the agent that finishes it writes a short handoff
comment on the issue.
