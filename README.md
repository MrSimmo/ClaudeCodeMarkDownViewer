# md-browser: a file browser and markdown viewer for Claude Code

A Claude Code plugin that opens a **Files** pane beside the chat. Browse folders with the arrow keys, starting in the folder Claude Code is running in, and press **Enter** on a markdown file to read it rendered, the way Claude's own replies are drawn.

It works without the model: nothing is sent to Claude and no tokens are used. It only reads files; it never writes, moves or deletes anything.

## Install

In a Claude Code terminal session, type:

```
/plugin install md-browser --marketplace MrSimmo/ClaudeCodeMarkDownViewer
```

Answer `y` to add the marketplace, then press Enter to install for your user (the first scope offered). The plugin is active straight away, in this session and every session after.

From a shell instead:

```
claude plugin install md-browser --marketplace MrSimmo/ClaudeCodeMarkDownViewer
```

In the Claude desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `MrSimmo/ClaudeCodeMarkDownViewer`, then **Add plugin**.

If the repository is private, only people who can read it on GitHub can install it, and their machine needs a git credential for github.com (an SSH key, or `gh auth login` then `gh auth setup-git`). The install never prompts for one.

Built and tested with Claude Code 2.1.346.

### Try it without installing

```
git clone https://github.com/MrSimmo/ClaudeCodeMarkDownViewer.git
cd ClaudeCodeMarkDownViewer
claude --plugin-dir ./md-browser
```

## Use

```
/browse            # the folder Claude Code is running in
/browse docs       # a folder, relative to that one
/browse /etc       # or an absolute path
```

In the pane:

- **Up / Down** move between rows; **Enter** opens the highlighted row. A click works too.
- A folder (shown with a trailing `/`) opens its listing; `..` goes up one level.
- A markdown file (`.md`, `.markdown`) opens rendered, with **Back** at the top: press **Enter** on Back to return to the list. While reading, **Up / Down** and **Page Up / Page Down** scroll.
- Other files are listed greyed out and do not open.
- **Esc** gives the keyboard back to the prompt and leaves the pane open; **ctrl+x** then **Tab** gives it back to the pane. The pane's `✕` closes it.

Files over 96 KiB show their first 96 KiB, with a note saying so. A folder or file that cannot be read shows why (for example "permission denied") in the pane.

In a wide terminal the pane docks beside the conversation; in a narrow one it opens above the prompt.

## Update and uninstall

```
claude plugin marketplace update md-browser
claude plugin update md-browser@md-browser
claude plugin uninstall md-browser@md-browser
```

## Limits

- Only markdown files open; other files are listed but cannot be viewed.
- Links inside a rendered file are not followed to other files in the pane.
- `~` is not expanded in `/browse ~/docs`; type the full path.
- macOS and Linux paths only; Windows paths are not supported.
- Running `/browse` again returns the pane to its starting folder.

## Repository layout

| Path | What it is |
|---|---|
| `md-browser/` | The plugin: manifest, hooks module, tests and its own README |
| `.claude-plugin/marketplace.json` | Makes this repository a marketplace that lists the plugin |
| `docs/adr/` | Architecture decisions |
| `DESIGN.md` | The pane's design rules |

## Develop

```
claude plugin validate md-browser    # manifest, hooks module and types
claude plugin test md-browser        # the test suite
claude --plugin-dir ./md-browser     # run it in a session; saves reload it
```

## Licence

MIT. See [LICENSE](LICENSE).
