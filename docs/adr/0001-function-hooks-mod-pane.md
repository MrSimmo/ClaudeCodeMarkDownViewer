# ADR-0001 — Build the browser as a function-hooks mod that draws a pane

Date: 2026-12-13
Status: Accepted
Supersedes: –
Ticket: MDB-001
Spec: –

## Context
The person wants to browse files, starting in the session's working directory, and read markdown files rendered, inside Claude Code. Claude Code 2.1.346 offers several extension points: skills, slash-command files, MCP servers, settings hooks, and function-hooks plugins ("mods") that can draw panes beside the transcript with their own keyboard handling and read files through `$.fs`.

## Decision
A function-hooks plugin `md-browser` (`.claude-plugin/plugin.json`, `hooks/hooks.json` naming `hooks/register.tsx`). It registers `/browse [dir]`, opens a pane with `$.ui.open`, draws it from a `ui.render` hook on `{ component: 'Pane', requestId: 'md-browser' }`, lists with `$.fs.list` / `$.fs.stat`, reads with `$.fs.read`, renders with the surface's `Markdown` element, and keeps what the drawing reads in `$.state`.

## Alternatives Considered
- Skill or slash-command file: the model would read files into the conversation; costs tokens, needs a turn, and the reading happens in the chat, not a browser.
- MCP server: same problem, plus a process and a dependency to install.
- External TUI launched with `!`: takes over the terminal instead of sitting beside the chat; no Claude Code integration.

## Consequences
- Works without the model and without dependencies; loads with `claude --plugin-dir md-browser` or from a marketplace.
- Bound to the mod API of Claude Code 2.1.346 and later; the API's types are regenerated per build, so a breaking change there means updating the module.
- Rendering quality is whatever the surface's `Markdown` element draws (the same as an assistant reply).
