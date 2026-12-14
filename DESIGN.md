# Design spec — md-browser

The pane is drawn by Claude Code's own surfaces (terminal, desktop, VS Code, mobile). It inherits the person's theme; this spec keeps it that way.

## Tokens
- Colour: none of our own. Only the surface defaults plus `dimColor` for secondary text. No hex values, no theme keys.
- Emphasis: `bold` for the header line (path or file name). Nothing else bold.
- Secondary: `dimColor` for non-openable files, sizes, notes and empty/error states' detail.
- Errors: plain text prefixed `Cannot read`, never colour alone.
- Spacing: one blank row between the header and the body; no padding or borders inside the pane (the engine draws the frame).

## Layout
- Header row: absolute path (listing) or file name (viewer), cut from the left with `…` to fit `bodyColumns`.
- Listing: one row per entry; directories end in `/`; `..` first.
- Viewer: Back control first, then the header, then the rendered markdown in a scrolling box.

## Avoid
- No icons or emoji glyphs for file types, no box-drawing trees, no coloured badges, no numbered rows, no bracketed buttons for rows (rows are `plain` Buttons).
