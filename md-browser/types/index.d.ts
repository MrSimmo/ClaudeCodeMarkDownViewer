/**
 * What the pane shows: the folder listed, the markdown file open in it (an
 * entry name within `dir`) or null for the listing, and the key of the row
 * that should hold the focus ring, or null for the first row.
 */
export type View = { dir: string; file: string | null; focus: string | null }

declare module 'claude-code' {
  interface PluginState {
    'md-browser': { view: Shaped<View | null> }
  }
}
