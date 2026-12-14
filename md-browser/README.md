# md-browser

A Claude Code mod that browses files in a pane beside the chat and shows markdown files rendered, without asking the model anything.

## Use

```
/browse            # the session's working directory
/browse docs       # a folder, relative to the working directory
/browse /etc       # or absolute
```

In the pane:

- **Up / Down** move between rows, **Enter** opens the focused row (a click works too).
- A folder row (ending in `/`) lists that folder; `..` goes to the parent.
- A markdown file (`.md`, `.markdown`) opens rendered. **Enter** on **Back** returns to the listing. While reading, Up/Down and Page Up/Page Down scroll the file.
- Other files are listed dimmed and do not open.
- **Esc** hands the keyboard back to the prompt and leaves the pane open; **ctrl+x** then **Tab** gives the keyboard back to the pane. The pane's `✕` closes it.

Files over 96 KiB show their first 96 KiB, with a note saying so. Folders and files that cannot be read show the reason in the pane.

## Install

In a Claude Code terminal session:

```
/plugin install md-browser --marketplace MrSimmo/ClaudeCodeMarkDownViewer
```

Answer `y` to add the marketplace, then press Enter for the user scope. From a shell: `claude plugin install md-browser --marketplace MrSimmo/ClaudeCodeMarkDownViewer`. More options, including the desktop app, are in the repository's README.

Built and tested with Claude Code 2.1.346. To run it from a clone for one session, from the repository's root:

```
claude --plugin-dir ./md-browser
```

## Develop

```
claude plugin validate md-browser
claude plugin test md-browser
```

The mod is read-only: it lists folders and reads files through Claude Code's `$.fs`, and never writes, moves or deletes anything. Paths are POSIX; Windows paths are not supported.
