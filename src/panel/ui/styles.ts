// Board styles. Colours, font and radius come from the host theme: applyHostReady writes the
// --oc-* variables on <html> on every ready snapshot, so a theme switch repaints without remounting.
// It also sets data-oc-surface, which stacks the columns in the narrow rail panel.
const CSS = `
html, body { margin: 0; padding: 0; background: var(--oc-bg); color: var(--oc-fg); font-family: var(--oc-font); }
* { box-sizing: border-box; }
.kb { display: flex; flex-direction: column; gap: 0.75rem; padding: 0.75rem; min-height: 100vh; }
.kb-toolbar { display: flex; flex-direction: column; gap: 0.5rem; }
.kb:has(> .kb-bulk:not([hidden])) { padding-bottom: var(--kb-bulk-space, 160px); }
.kb-bulk { position: fixed; z-index: 40; bottom: 12px; left: 0; right: 0; margin-inline: auto;
  width: max-content; max-width: min(620px, calc(100% - 24px)); display: flex; flex-direction: column; gap: 0.625rem;
  padding: 0.75rem; border: 1px solid var(--oc-border); border-radius: calc(var(--oc-radius) + 6px);
  color: var(--oc-elevated-fg, var(--oc-fg)); background: var(--oc-elevated, var(--oc-bg));
  box-shadow: 0 8px 32px rgb(0 0 0 / 0.16), 0 2px 6px rgb(0 0 0 / 0.08); }
.kb-bulk[hidden], .kb-bulk-children[hidden], .kb-bulk-popover[hidden] { display: none; }
.kb-bulk-top, .kb-bulk-head, .kb-bulk-fields, .kb-bulk-children { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.kb-bulk-top { gap: 0.75rem; }
.kb-bulk-count { font-size: 0.8em; font-weight: 600; font-variant-numeric: tabular-nums; max-width: 9rem; }
.kb-bulk-field { width: 8.25rem; min-width: 0; }
.kb-bulk-apply { align-self: flex-end; padding-bottom: 0.125rem; }
.kb-bulk-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 0.5rem; padding-top: 0.5rem; border-top: 1px solid var(--oc-border); }
.kb-bulk-action-group { display: flex; gap: 2px; }
.kb-bulk-action-group + .kb-bulk-action-group { border-left: 1px solid var(--oc-border); padding-left: 0.5rem; }
.kb-bulk-icon-wrap { position: relative; display: inline-flex; }
.kb-bulk-icon { width: 32px; height: 32px; display: inline-flex; align-items: center; justify-content: center;
  border: 0; border-radius: var(--oc-radius); background: transparent; color: inherit; cursor: pointer; }
.kb-bulk-icon:hover, .kb-bulk-icon:focus-visible { background: var(--oc-muted-surface); }
.kb-bulk-icon:focus-visible { outline: 2px solid var(--oc-focus, var(--oc-primary)); outline-offset: 2px; }
.kb-bulk-icon:disabled { opacity: 0.4; cursor: default; }
.kb-bulk-icon.is-danger { color: var(--oc-error-text, #dc5050); }
.kb-bulk-tip { position: absolute; bottom: calc(100% + 6px); left: 50%; transform: translateX(-50%);
  display: none; z-index: 80; padding: 0.35rem 0.5rem; border: 1px solid var(--oc-border); border-radius: var(--oc-radius);
  background: var(--oc-elevated, var(--oc-bg)); color: var(--oc-fg); box-shadow: 0 2px 8px rgb(0 0 0 / 0.15);
  font-size: 0.75rem; white-space: nowrap; pointer-events: none; }
.kb-bulk-icon-wrap:hover > .kb-bulk-tip, .kb-bulk-icon-wrap:focus-within > .kb-bulk-tip { display: block; }
.kb-bulk-popover { position: absolute; bottom: calc(100% + 8px); left: 0; width: 100%; min-width: 0;
  max-height: max(120px, calc(100dvh - var(--kb-bulk-space, 200px) - 32px)); overflow: auto;
  display: flex; flex-direction: column; gap: 0.75rem; padding: 0.875rem;
  background: var(--oc-elevated, var(--oc-bg)); color: var(--oc-fg); border: 1px solid var(--oc-border);
  border-radius: calc(var(--oc-radius) + 4px); box-shadow: 0 8px 32px rgb(0 0 0 / 0.16); }
.kb-bulk-popover-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; font-size: 0.9rem; }
.kb-bulk-form-fields { display: flex; flex-direction: column; gap: 0.65rem; }
.kb-bulk-form-fields p { margin: 0; font-size: 0.8rem; line-height: 1.5; }
.kb-bulk-preview { font-size: 0.8rem; line-height: 1.5; overflow-wrap: anywhere; }
.kb-bulk-children { font-size: 0.8rem; }
@media (max-width: 480px) {
  .kb-bulk { padding: 0.625rem; }
  .kb-bulk-top { flex-direction: column; align-items: flex-start; gap: 0.5rem; }
  .kb-bulk-field { width: 7.25rem; }
  .kb-bulk-icon { width: 30px; height: 30px; }
  .kb-bulk-actions { gap: 0.375rem; }
}
.kb-bulk-status { font-size: 0.85em; color: var(--oc-muted); overflow-wrap: anywhere; }
.kb-bulk-errors { max-height: 5rem; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: 0.8em; color: var(--oc-error-text, var(--oc-fg)); }
.kb-bulk-status:empty, .kb-bulk-errors:empty { display: none; }
.kb-toolbar-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem 0.75rem; }
.kb-project { flex: 1 1 12rem; min-width: 10rem; max-width: 28rem; }
.kb-source { flex: 0 0 auto; }
.kb-source[hidden] { display: none; }
.kb-search { position: relative; flex: 1 1 16rem; min-width: 9rem; max-width: 36rem; }
.kb-search-suggest { position: absolute; left: 0; right: 0; top: calc(100% + 0.25rem); z-index: 30; display: flex; flex-direction: column;
  padding: 0.25rem; max-height: 16rem; overflow-y: auto; background: var(--oc-elevated); color: var(--oc-elevated-fg);
  border: 1px solid var(--oc-border); border-radius: var(--oc-radius); box-shadow: 0 4px 16px rgb(0 0 0 / 0.18); }
.kb-search-suggest[hidden] { display: none; }
.kb-search-option { padding: 0.25rem 0.5rem; border-radius: var(--oc-radius); font-family: var(--oc-mono); font-size: 0.85em; cursor: pointer; }
.kb-search-option:hover, .kb-search-option[aria-selected="true"] { background: var(--oc-muted-surface); }
.kb-spacer { flex: 1 1 auto; }
.kb-test-badge { font-weight: 700; font-size: 0.75em; letter-spacing: 0.06em; padding: 0.125rem 0.5rem; border-radius: var(--oc-radius);
  border: 1px solid var(--oc-warning, #d97706); color: var(--oc-warning-text, var(--oc-fg)); }
.kb-status:empty { display: none; }
.kb-session-note:empty { display: none; }
.kb-source-notes { display: flex; flex-direction: column; gap: 0.5rem; }
.kb-source-notes:empty { display: none; }
/* Every column is as tall as the board (the longest column, at least the rest of the window): a card
   dragged sideways from anywhere in a long column is over the column beside it (ui/dnd.ts hit-tests the column). */
.kb-columns { flex: 1 0 auto; display: flex; gap: 0.75rem; align-items: stretch; overflow-x: auto; padding-bottom: 0.25rem; }
.kb-columns[hidden] { display: none; }
.kb-column { flex: 1 0 15rem; min-width: 15rem; display: flex; flex-direction: column; gap: 0.5rem;
  background: var(--oc-muted-surface); border: 1px solid var(--oc-border); border-radius: var(--oc-radius); padding: 0.5rem; }
.kb-column-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem;
  font-weight: 600; font-size: 0.9em; padding: 0.125rem 0.25rem; }
.kb-count { color: var(--oc-muted); font-weight: 500; font-variant-numeric: tabular-nums; }
.kb-cards { display: flex; flex-direction: column; gap: 0.5rem; }
.kb-none { color: var(--oc-muted); font-size: 0.85em; padding: 0.25rem; }
.kb-card { background: var(--oc-elevated); color: var(--oc-elevated-fg); border: 1px solid var(--oc-border);
  border-radius: var(--oc-radius); padding: 0.5rem 0.625rem; display: flex; flex-direction: column; gap: 0.375rem; }
.kb-card.is-child { margin-left: 0.75rem; }
.kb-card-title { font-weight: 500; overflow-wrap: anywhere; }
.kb-card-id { color: var(--oc-muted); font-family: var(--oc-mono); font-size: 0.8em; overflow-wrap: anywhere; }
.kb-sheet-id { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0.25rem 0.75rem; }
.kb-sheet-link { font-size: 0.85em; color: var(--oc-primary, inherit); text-decoration: none; }
.kb-sheet-link:hover { text-decoration: underline; }
.kb-card-error { color: var(--oc-error-text, var(--oc-fg)); font-size: 0.8em; overflow-wrap: anywhere; }
.kb-badges { display: flex; flex-wrap: wrap; gap: 0.25rem; }
.kb-badges:empty { display: none; }
.kb-progress { display: flex; flex-direction: column; gap: 0.25rem; }
.kb-progress-label { color: var(--oc-muted); font-size: 0.8em; font-variant-numeric: tabular-nums; }
.kb-wizard { display: flex; flex-direction: column; gap: 0.75rem; max-width: 34rem; margin: 1rem auto; padding: 1rem;
  background: var(--oc-elevated); color: var(--oc-elevated-fg); border: 1px solid var(--oc-border); border-radius: var(--oc-radius); }
.kb-wizard-title { margin: 0; font-size: 1.1em; font-weight: 600; }
.kb-wizard-body { margin: 0; color: var(--oc-muted); font-size: 0.9em; }
.kb-wizard-actions { display: flex; justify-content: flex-end; }
.kb-loading { display: flex; justify-content: center; padding: 2rem 0; }
.kb-card { cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; touch-action: manipulation; }
.kb-card:focus-visible { outline: 2px solid var(--oc-focus); outline-offset: 1px; }
/* The Selected card (keyboard navigation): marked also while focus is elsewhere, e.g. in the search field. */
.kb-card.is-selected { border-color: var(--oc-focus); }
/* A Marked card (Mod/Shift+click): moved together with the other Marked cards. */
.kb-card.is-marked { border-color: var(--oc-primary); box-shadow: inset 0 0 0 1px var(--oc-primary);
  background: color-mix(in srgb, var(--oc-primary) 10%, var(--oc-elevated)); }
.kb-card.is-dragging { opacity: 0.4; }
.kb-ghost-count { position: absolute; top: -0.5rem; right: -0.5rem; min-width: 1.5rem; height: 1.5rem; padding: 0 0.375rem;
  border-radius: 999px; display: flex; align-items: center; justify-content: center; font-size: 0.8em; font-weight: 600;
  background: var(--oc-primary); color: var(--oc-bg); }
.kb-card.is-busy { opacity: 0.6; cursor: progress; }
.kb-card.is-archived { opacity: 0.55; border-style: dashed; }
.kb-column-tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.375rem 0.5rem;
  padding: 0 0.25rem; font-size: 0.85em; }
.kb-archive-buttons { display: flex; flex-wrap: wrap; align-items: center; gap: 0.375rem; }
.kb-ghost { position: fixed; left: 0; top: 0; z-index: 60; pointer-events: none; margin: 0; cursor: grabbing;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.25); }
:root.kb-dragging, :root.kb-dragging * { cursor: grabbing !important; }
.kb-column.is-drop-target { border-color: var(--oc-primary); box-shadow: inset 0 0 0 1px var(--oc-primary); }
.kb-card.is-link-target { border-color: var(--oc-primary); border-style: dashed; box-shadow: 0 0 0 2px var(--oc-primary); }
/* Where a card dragged within its column goes: a line in the gap (no layout shift above it). */
.kb-card.is-insert-before { position: relative; }
.kb-card.is-insert-before::before { content: ''; position: absolute; left: -1px; right: -1px; top: calc(-0.25rem - 2.5px); height: 3px;
  border-radius: 2px; background: var(--oc-primary); pointer-events: none; }
.kb-cards.is-insert-end::after { content: ''; height: 3px; margin-top: calc(-0.25rem - 1.5px); border-radius: 2px;
  background: var(--oc-primary); pointer-events: none; }
.kb-add-error:empty { display: none; }
.kb-fields { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.kb-field { flex: 1 1 10rem; min-width: 0; }
.kb-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 0.5rem; }
.kb-actions-start { justify-content: flex-start; }
.kb-actions-label { color: var(--oc-muted); font-size: 0.85em; }
.kb-backdrop { position: fixed; inset: 0; z-index: 40; background: rgb(0 0 0 / 0.35); display: flex; justify-content: flex-end; }
.kb-sheet { width: min(36rem, 100%); height: 100%; overflow-y: auto; display: flex; flex-direction: column; gap: 0.75rem;
  padding: 1rem; background: var(--oc-bg); color: var(--oc-fg); border-left: 1px solid var(--oc-border); outline: none; }
.kb-sheet-head { display: flex; align-items: flex-start; gap: 0.5rem; }
.kb-icon-close { font-size: 1.25em; line-height: 1; padding-inline: 0.5rem; }
.kb-sheet-titles { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 0.25rem; }
.kb-sheet-title { margin: 0; font-size: 1.1em; font-weight: 600; overflow-wrap: anywhere; }
.kb-inline-spin { display: inline-flex; align-items: center; }
.kb-meta { display: grid; grid-template-columns: auto 1fr; gap: 0.25rem 0.75rem; margin: 0; font-size: 0.85em; }
.kb-meta dt { color: var(--oc-muted); }
.kb-meta dd { margin: 0; font-family: var(--oc-mono); overflow-wrap: anywhere; }
.kb-card-summary { margin: 0; font-size: 0.85em; color: var(--oc-muted); overflow-wrap: anywhere;
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; overflow: hidden; }
.kb-summary { display: flex; flex-direction: column; gap: 0.5rem; }
.kb-summary-text { margin: 0; line-height: 1.5; overflow-wrap: anywhere; white-space: pre-wrap; }
.kb-summary-note { margin: 0; color: var(--oc-muted); font-size: 0.85em; display: flex; align-items: center; gap: 0.5rem; }
.kb-muted { margin: 0; color: var(--oc-muted); font-size: 0.85em; }
.kb-start-note { margin-top: 0.5em; }
.kb-modal-backdrop { justify-content: center; align-items: flex-start; padding: 2rem 1rem; overflow-y: auto; }
.kb-modal { width: min(900px, 100%); max-height: calc(100vh - 4rem); overflow-y: auto; display: flex; flex-direction: column;
  gap: 0.25rem; padding: 0 1.25rem 1.25rem; background: var(--oc-bg); color: var(--oc-fg); border: 1px solid var(--oc-border);
  border-radius: var(--oc-radius); box-shadow: 0 16px 48px rgb(0 0 0 / 0.3); outline: none; }
.kb-modal.kb-session-tasks { width: min(560px, 100%); }
.kb-session-task-list { padding-top: 0.75rem; }
:root[data-oc-surface="panel"] .kb-modal-backdrop { padding: 0; }
:root[data-oc-surface="panel"] .kb-modal { width: 100%; height: 100%; max-height: none; border: 0; border-radius: 0; padding: 0 0.75rem 0.75rem; }
.kb-modal-head { position: sticky; top: 0; z-index: 1; background: var(--oc-bg); display: flex; flex-direction: column; gap: 0.5rem;
  padding: 1rem 0 0.75rem; border-bottom: 1px solid var(--oc-border); }
.kb-modal-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; }
.kb-modal-session { display: flex; align-items: center; gap: 0.5rem; }
.kb-modal-session:empty { display: none; }
.kb-quick { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem 0; border-bottom: 1px solid var(--oc-border); }
.kb-quick:empty { display: none; }
.kb-quick-fields { display: flex; flex-wrap: wrap; gap: 0.5rem; }
.kb-quick-fields > .kb-field { flex: 1 1 8.5rem; }
.kb-quick-moves { gap: 0.375rem; }
.kb-quick-row { display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
/* A panel wide enough for the fields side by side (a media query: container queries would make
   .kb-quick the containing block of the selects' popovers): fields and the row below share their columns, so Publish
   to GitHub (the last cell) starts exactly under Parent (the last field). Narrower, both wrap. */
@media (min-width: 30rem) {
  .kb-quick-fields, .kb-quick-row { display: grid; grid-template-columns: repeat(var(--kb-quick-cols, 3), minmax(0, 1fr)); gap: 0.5rem; }
  .kb-quick-row > .kb-quick-moves { grid-column: 1 / -2; }
  .kb-quick-row > .kb-quick-moves:only-child { grid-column: 1 / -1; }
  .kb-quick-row > .kb-quick-publish { grid-column: -2 / -1; }
}
.kb-section { border-bottom: 1px solid var(--oc-border); }
.kb-section[hidden] { display: none; }
.kb-section-head { cursor: pointer; font-weight: 600; font-size: 0.95em; padding: 0.75rem 0; user-select: none; }
.kb-section-head:focus-visible { outline: 2px solid var(--oc-focus); outline-offset: 2px; }
.kb-section-body { display: flex; flex-direction: column; gap: 0.75rem; padding-bottom: 1rem; }
.kb-md { line-height: 1.55; overflow-wrap: anywhere; }
.kb-md > :first-child { margin-top: 0; }
.kb-md > :last-child { margin-bottom: 0; }
.kb-md h1, .kb-md h2, .kb-md h3, .kb-md h4, .kb-md h5, .kb-md h6 { margin: 1.1em 0 0.4em; line-height: 1.3; }
.kb-md h1 { font-size: 1.35em; } .kb-md h2 { font-size: 1.2em; } .kb-md h3 { font-size: 1.05em; }
.kb-md h4, .kb-md h5, .kb-md h6 { font-size: 1em; }
.kb-md p, .kb-md ul, .kb-md ol, .kb-md blockquote, .kb-md pre, .kb-md table { margin: 0 0 0.75em; }
.kb-md ul, .kb-md ol { padding-left: 1.5em; }
.kb-md li > ul, .kb-md li > ol { margin: 0.25em 0; }
.kb-md li:has(> .kb-md-check) { list-style: none; margin-left: -1.3em; }
.kb-md-check { margin: 0 0.4em 0 0; vertical-align: -0.1em; }
.kb-md a { color: var(--oc-primary); text-decoration: underline; cursor: pointer; }
.kb-md code { font-family: var(--oc-mono); font-size: 0.88em; background: var(--oc-muted-surface); border-radius: 4px; padding: 0.1em 0.3em; }
.kb-md pre { padding: 0.75rem; overflow-x: auto; background: var(--oc-muted-surface); border: 1px solid var(--oc-border); border-radius: var(--oc-radius); }
.kb-md pre code { background: none; padding: 0; white-space: pre; }
.kb-md blockquote { padding-left: 0.75rem; border-left: 3px solid var(--oc-border); color: var(--oc-muted); }
.kb-md hr { border: 0; border-top: 1px solid var(--oc-border); margin: 1em 0; }
.kb-md table { border-collapse: collapse; display: block; overflow-x: auto; }
.kb-md th, .kb-md td { border: 1px solid var(--oc-border); padding: 0.3em 0.6em; text-align: left; }
.kb-confirm-backdrop { z-index: 70; justify-content: center; align-items: center; padding: 1rem; }
.kb-confirm { width: min(26rem, 100%); display: flex; flex-direction: column; gap: 0.75rem; padding: 1rem;
  background: var(--oc-elevated); color: var(--oc-elevated-fg); border: 1px solid var(--oc-border); border-radius: var(--oc-radius); }
.kb-confirm-title { margin: 0; font-size: 1em; font-weight: 600; overflow-wrap: anywhere; }
.kb-confirm-body { margin: 0; color: var(--oc-muted); font-size: 0.9em; }
.kb-confirm-links { display: flex; flex-direction: column; align-items: flex-start; gap: 0.375rem; }
.kb-cheat-backdrop { z-index: 70; justify-content: center; align-items: center; padding: 1rem; }
.kb-cheat { width: min(34rem, 100%); max-height: calc(100vh - 2rem); }
.kb-cheat-body { display: flex; flex-direction: column; gap: 1rem; overflow-y: auto; min-height: 0; }
.kb-cheat-group { display: flex; flex-direction: column; gap: 0.375rem; }
.kb-cheat-list { display: grid; grid-template-columns: 1fr auto; gap: 0.25rem 1rem; margin: 0; font-size: 0.9em; }
.kb-cheat-list dt { margin: 0; overflow-wrap: anywhere; }
.kb-cheat-list dd { margin: 0; text-align: right; }
.kb-kbd { font-family: var(--oc-mono); font-size: 0.9em; padding: 0.05em 0.4em; white-space: nowrap;
  border: 1px solid var(--oc-border); border-radius: 4px; background: var(--oc-muted-surface); }
.kb-sheet-part { display: flex; flex-direction: column; gap: 0.75rem; }
.kb-sheet-part:empty, .kb-sheet-part[hidden] { display: none; }
.kb-start { padding: 0.75rem; border: 1px solid var(--oc-border); border-radius: var(--oc-radius); background: var(--oc-muted-surface); }
.kb-settings-tabs { display: flex; }
.kb-settings-body { display: flex; flex-direction: column; gap: 1rem; }
.kb-settings-section { display: flex; flex-direction: column; gap: 0.5rem; }
.kb-settings-heading { margin: 0; font-size: 0.95em; font-weight: 600; }
.kb-settings-hint { margin: 0; color: var(--oc-muted); font-size: 0.85em; }
.kb-keys { display: flex; flex-direction: column; gap: 0.25rem; }
.kb-keys-context { margin: 0.5rem 0 0; font-size: 0.85em; font-weight: 600; color: var(--oc-muted); }
.kb-keys-row { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; align-items: center; gap: 0.5rem; min-height: 1.75rem; }
.kb-keys-action { min-width: 0; overflow-wrap: anywhere; }
.kb-keys-key { min-width: 5rem; text-align: end; }
.kb-keys-buttons { display: flex; align-items: center; justify-content: flex-end; gap: 0.25rem; min-width: 8rem; }
.kb-keys-recording { color: var(--oc-primary); font-size: 0.85em; }
.kb-keys-note { margin: 0; font-size: 0.85em; }
.kb-keys-error { color: var(--oc-error-text, var(--oc-fg)); }
.kb-keys-warning { color: var(--oc-warning-text, var(--oc-fg)); }
.kb-kbd { font-family: var(--oc-mono, ui-monospace, monospace); font-size: 0.85em; padding: 0.05rem 0.35rem;
  border: 1px solid var(--oc-border); border-radius: 0.25rem; white-space: nowrap; }
.kb-inherit { display: flex; flex-direction: column; gap: 0.125rem; }
.kb-inherit-reset { display: flex; justify-content: flex-end; }
.kb-preset { display: flex; flex-direction: column; gap: 0.5rem; padding: 0.75rem;
  border: 1px solid var(--oc-border); border-radius: var(--oc-radius); background: var(--oc-muted-surface); }
.kb-preset-head { display: flex; align-items: flex-end; gap: 0.5rem; }
.kb-preset-head > :first-child { flex: 1 1 auto; min-width: 0; }
.kb-add-modal { width: min(44rem, 100%); }
.kb-add-form { display: flex; flex-direction: column; gap: 0.75rem; padding-top: 0.75rem; }
.kb-add-group { gap: 0.5rem; }
.kb-start.is-locked { opacity: 0.6; }
.kb-add-checks { display: flex; flex-direction: column; gap: 0.25rem; max-height: 14rem; overflow-y: auto;
  padding: 0.25rem 0.5rem; border: 1px solid var(--oc-border); border-radius: var(--oc-radius); }
.kb-add-check[hidden] { display: none; }
.kb-add-sub-row { display: flex; align-items: flex-end; gap: 0.5rem; }
.kb-add-sub-row > .kb-field { flex: 1 1 auto; }
.kb-add-sub-row .kb-add-sub-type { flex: 0 1 11rem; }
.kb-add-sub-row .kb-add-sub-title { flex: 1 1 14rem; }
.kb-add-sub { padding-top: 0.25rem; }
.kb-add-sub-head { display: flex; align-items: center; gap: 0.5rem; }
.kb-add-sub-modes { flex: 1 1 auto; min-width: 0; }
.kb-add-sub-cancel { flex: 0 0 auto; }
.kb-sheet-part.kb-sub-rows { gap: 0.25rem; }
.kb-sub-row { display: flex; align-items: center; gap: 0.5rem; }
.kb-sub-row-item { flex: 1 1 auto; min-width: 0; }
.kb-sub-row-action { flex: 0 0 auto; }
:root[data-oc-surface="panel"] .kb-columns { flex-direction: column; align-items: stretch; overflow-x: visible; }
:root[data-oc-surface="panel"] .kb-column { flex: 0 0 auto; min-width: 0; }
/* Phone and iPad. device.ts writes the host's device hints on <html>; without them (older host,
   desktop) the width and (pointer: coarse) media rules below still apply. */
.kb { padding: max(0.75rem, var(--kb-safe-top, 0px)) max(0.75rem, var(--kb-safe-right, 0px))
  calc(0.75rem + var(--kb-safe-bottom, 0px) + var(--kb-keyboard, 0px)) max(0.75rem, var(--kb-safe-left, 0px)); }
html { scroll-padding-bottom: calc(var(--kb-safe-bottom, 0px) + var(--kb-keyboard, 0px)); -webkit-text-size-adjust: 100%; }
.kb-sheet, .kb-modal { padding-bottom: calc(1rem + var(--kb-safe-bottom, 0px) + var(--kb-keyboard, 0px)); }
:root[data-device-form-factor="phone"] .kb-columns { flex-direction: column; align-items: stretch; overflow-x: visible; }
:root[data-device-form-factor="phone"] .kb-column { flex: 0 0 auto; min-width: 0; }
:root[data-device-form-factor="phone"] .kb-project { max-width: none; }
:root[data-device-form-factor="phone"] .kb-modal-backdrop { padding: 0; }
:root[data-device-form-factor="phone"] .kb-modal { width: 100%; height: 100%; max-height: none; border: 0; border-radius: 0;
  padding-left: max(0.75rem, var(--kb-safe-left, 0px)); padding-right: max(0.75rem, var(--kb-safe-right, 0px)); }
:root[data-device-form-factor="phone"] .kb-sheet { width: 100%; border-left: 0; padding-top: max(1rem, var(--kb-safe-top, 0px)); }
/* The way back to the Board gets its own row above the title (ui/closeButton.ts). */
.kb-sheet-head:has(> .kb-sheet-back) { flex-wrap: wrap; }
.kb-sheet-back { order: -1; flex: 0 0 100%; margin: -0.5rem 0 0 -0.5rem; }
:root[data-device-form-factor="tablet"] .kb-columns { scroll-snap-type: x proximity; -webkit-overflow-scrolling: touch; }
:root[data-device-form-factor="tablet"] .kb-column { scroll-snap-align: start; }
@media (max-width: 600px) {
  .kb-columns { flex-direction: column; align-items: stretch; overflow-x: visible; }
  .kb-column { flex: 0 0 auto; min-width: 0; }
  .kb-project { max-width: none; }
  .kb-modal-backdrop { padding: 0; }
  .kb-modal { width: 100%; height: 100%; max-height: none; border: 0; border-radius: 0; padding-left: 0.75rem; padding-right: 0.75rem; }
  .kb-sheet { width: 100%; border-left: 0; }
}
/* A finger needs 44px targets and 16px text in fields (smaller text makes iOS zoom on focus). */
:root[data-device-pointer="coarse"] :is(button, select, [role="button"], input:not([type="checkbox"]):not([type="radio"])) { min-height: 44px; }
:root[data-device-pointer="coarse"] :is(input, select, textarea) { font-size: 16px; }
:root[data-device-pointer="coarse"] .kb-card { cursor: pointer; }
:root[data-device-pointer="coarse"] .kb-section-head { padding: 0.875rem 0; }
@media (pointer: coarse) {
  :root:not([data-device-pointer="fine"]) :is(button, select, [role="button"], input:not([type="checkbox"]):not([type="radio"])) { min-height: 44px; }
  :root:not([data-device-pointer="fine"]) :is(input, select, textarea) { font-size: 16px; }
}
`;

let injected = false;

export const injectStyles = (): void => {
  if (injected) return;
  injected = true;
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
};
