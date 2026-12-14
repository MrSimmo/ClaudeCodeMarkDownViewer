// MDB-001: acceptance criteria and attack cases, against an in-memory
// file system answered beneath the plugin (a test has no fs of its own).
import { expect, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { FsEntry, On } from 'claude-code'

import { MAX_BYTES } from '../hooks/lib'

const CWD = '/home/me/project'

type Node =
  | { kind: 'dir'; entries?: string[]; isDenied?: true }
  | { kind: 'file'; text: string; size?: number; isDenied?: true }
  | { kind: 'link'; to: string }

const BIG = 'a'.repeat(MAX_BYTES + 5000)

const TREE: Record<string, Node> = {
  '/': { kind: 'dir', entries: ['home', 'top.md'] },
  '/top.md': { kind: 'file', text: '# Top' },
  '/home': { kind: 'dir', entries: ['me'] },
  '/home/me': { kind: 'dir', entries: ['project'] },
  [CWD]: {
    kind: 'dir',
    entries: [
      'zeta.md',
      'Docs',
      'alpha',
      'notes.txt',
      'README.md',
      'crlf.markdown',
      'big.md',
      'empty.md',
      'locked',
      'secret.md',
      'linked-docs',
      'linked-readme.md',
      'broken.md',
      'empty-dir',
    ],
  },
  [`${CWD}/zeta.md`]: { kind: 'file', text: '# Zeta' },
  [`${CWD}/Docs`]: { kind: 'dir', entries: ['Guide.MARKDOWN', 'image.png'] },
  [`${CWD}/Docs/Guide.MARKDOWN`]: { kind: 'file', text: '## Guide\n\nRead me.' },
  [`${CWD}/Docs/image.png`]: { kind: 'file', text: '' },
  [`${CWD}/alpha`]: { kind: 'dir', entries: [] },
  [`${CWD}/notes.txt`]: { kind: 'file', text: 'plain' },
  [`${CWD}/README.md`]: { kind: 'file', text: '# Hello\n\nWorld' },
  [`${CWD}/crlf.markdown`]: { kind: 'file', text: '# Title\r\n\r\nLine\u0007 two\u0000\r\n' },
  [`${CWD}/big.md`]: { kind: 'file', text: BIG, size: BIG.length },
  [`${CWD}/empty.md`]: { kind: 'file', text: '' },
  [`${CWD}/locked`]: { kind: 'dir', isDenied: true },
  [`${CWD}/secret.md`]: { kind: 'file', text: '', isDenied: true },
  [`${CWD}/linked-docs`]: { kind: 'link', to: `${CWD}/Docs` },
  [`${CWD}/linked-readme.md`]: { kind: 'link', to: `${CWD}/README.md` },
  [`${CWD}/broken.md`]: { kind: 'link', to: `${CWD}/nowhere.md` },
  [`${CWD}/empty-dir`]: { kind: 'dir', entries: [] },
}

// As a session words it: `md-browser: $.fs.list(/a/b) failed: EACCES`.
const failed = (op: string, path: string, code: string) => ({
  deny: `md-browser: $.${op}(${path}) failed: ${code}`,
})
const denied = (op: string, path: string) => failed(op, path, 'EACCES')
const missing = (op: string, path: string) => failed(op, path, 'ENOENT')

// Follows links in every component of the path, as the OS would; `undefined`
// where it leads nowhere.
const follow = (tree: Record<string, Node>, path: string): Node | undefined => {
  let real = ''
  for (const part of path.split('/').filter(Boolean)) {
    real = `${real}/${part}`
    for (let node = tree[real]; node?.kind === 'link'; node = tree[real]) real = node.to
  }

  return tree[real === '' ? '/' : real]
}

/** Answers `$.fs`, `$.session.cwd` and `$.ui.open` beneath the plugin. */
function engine(on: On, tree: Record<string, Node> = TREE) {
  const opened: string[] = []

  on('session.cwd', () => ({ value: CWD }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'browse' } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('fs.list', (_, e) => {
    const node = follow(tree, e.path)
    if (node === undefined) return missing('fs.list', e.path)
    if (node.kind !== 'dir') return failed('fs.list', e.path, 'ENOTDIR')
    if (node.isDenied) return denied('fs.list', e.path)
    const real = Object.keys(tree).find(path => tree[path] === node) ?? e.path
    const entries: FsEntry[] = (node.entries ?? []).map(name => {
      const child = tree[`${real === '/' ? '' : real}/${name}`]
      const isLink = child?.kind === 'link'
      const kind = isLink ? 'other' : (child?.kind as 'dir' | 'file')
      const size = child?.kind === 'file' ? (child.size ?? child.text.length) : 0

      return { name, kind, size, mtimeMs: 0, isLink }
    })

    return { value: entries }
  })
  on('fs.stat', (_, e) => {
    const node = follow(tree, e.path)
    if (node === undefined || node.kind === 'link') return missing('fs.stat', e.path)
    const size = node.kind === 'file' ? (node.size ?? node.text.length) : 0

    return {
      value: { kind: node.kind, size, mtimeMs: 0, isLink: tree[e.path]?.kind === 'link', version: 1 },
    }
  })
  on('fs.read', (_, e) => {
    const node = follow(tree, e.path)
    if (node === undefined) return missing('fs.read', e.path)
    if (node.kind !== 'file') return failed('fs.read', e.path, 'EISDIR')
    if (node.isDenied) return denied('fs.read', e.path)
    const start = e.offset ?? 0

    return { value: node.text.slice(start, e.length === undefined ? undefined : start + e.length) }
  })

  return { opened }
}

const PANE = {
  plugin: 'md-browser',
  component: 'Pane',
  requestId: 'md-browser',
  props: {
    title: 'Files',
    isFocused: true,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const SURFACES = ['terminal', 'desktop'] as const

const browse = ($: Engine, args = '') =>
  $.command.run({
    command: 'browse',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen: true, columns: 160 },
  })

const buttons = async (ui: { findAll: (q: { type: string }) => Promise<{ key: string | undefined; text: string }[]> }) =>
  (await ui.findAll({ type: 'Button' })).map(b => b.text)

test('AC1: /browse opens the Files pane on the working directory, dirs first, sorted', async ($, on) => {
  const { opened } = engine(on)
  await $.session.start({ cwd: CWD, surface: 'terminal', isInteractive: true })
  const ran = await browse($)
  expect(ran.text).toBeUndefined()
  expect(opened).toEqual(['md-browser'])

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: CWD }))?.props.bold).toBe(true)
    expect(await buttons(ui)).toEqual([
      '..',
      'alpha/',
      'Docs/',
      'empty-dir/',
      'linked-docs/',
      'locked/',
      'big.md',
      'crlf.markdown',
      'empty.md',
      'linked-readme.md',
      'README.md',
      'secret.md',
      'zeta.md',
    ])
    await ui.unmount()
  }
})

test('AC1: at / there is no .. row', async ($, on) => {
  engine(on)
  await browse($, '/')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await buttons(ui)).toEqual(['home/', 'top.md'])
  expect(await ui.find({ type: 'Button', key: 'up' })).toBeUndefined()
  await ui.unmount()
})

test('AC2: /browse <dir> opens there, relative or absolute, quoted, with trailing slashes', async ($, on) => {
  engine(on)
  for (const args of ['Docs', `${CWD}/Docs/`, '"Docs"', './alpha/../Docs//']) {
    expect((await browse($, args)).text).toBeUndefined()
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await ui.find({ type: 'Text', text: `${CWD}/Docs` })).toBeDefined()
    expect(await buttons(ui)).toEqual(['..', 'Guide.MARKDOWN'])
    await ui.unmount()
  }
})

test('AC2: a path that is not a readable directory answers an error and leaves the pane', async ($, on) => {
  const { opened } = engine(on)
  await browse($, 'Docs')
  const cases = { nowhere: 'not found', 'README.md': 'not a folder', locked: 'permission denied' }
  for (const [args, reason] of Object.entries(cases)) {
    const ran = await browse($, args)
    expect(ran.text).toBe(`Cannot browse ${CWD}/${args}: ${reason}`)
    expect(ran.isTextDisplayOnly).toBe(true)
  }
  expect(opened).toEqual(['md-browser'])
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: `${CWD}/Docs` })).toBeDefined()
  await ui.unmount()
})

test('AC3: a directory row lists it, .. lists the parent, a link to a dir is a dir', async ($, on) => {
  engine(on)
  await browse($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'dir:Docs' })
    expect(await ui.find({ type: 'Text', text: `${CWD}/Docs` })).toBeDefined()
    await ui.press({ key: 'up' })
    expect(await ui.find({ type: 'Text', text: CWD })).toBeDefined()
    await ui.press({ key: 'dir:linked-docs' })
    expect(await ui.find({ type: 'Text', text: `${CWD}/linked-docs` })).toBeDefined()
    expect(await buttons(ui)).toEqual(['..', 'Guide.MARKDOWN'])
    await ui.press({ key: 'up' })
    await ui.unmount()
  }
})

test('AC4: a markdown file opens rendered with its name and Back; Back returns', async ($, on) => {
  engine(on)
  await browse($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    await ui.press({ key: 'md:README.md' })
    expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# Hello\n\nWorld')
    expect((await ui.find({ type: 'Text', text: 'README.md' }))?.props.bold).toBe(true)
    expect(await buttons(ui)).toEqual(['Back'])
    await ui.press({ key: 'back' })
    expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: CWD })).toBeDefined()

    await ui.press({ key: 'dir:Docs' })
    await ui.press({ key: 'md:Guide.MARKDOWN' })
    expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('## Guide\n\nRead me.')
    await ui.press({ key: 'back' })
    expect(await ui.find({ type: 'Text', text: `${CWD}/Docs` })).toBeDefined()
    await ui.press({ key: 'up' })

    await ui.press({ key: 'md:linked-readme.md' })
    expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# Hello\n\nWorld')
    await ui.press({ key: 'back' })
    await ui.unmount()
  }
})

test('AC5: other files are listed dim and are not buttons', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  for (const name of ['notes.txt', 'broken.md']) {
    expect((await ui.find({ type: 'Text', text: name }))?.props.dimColor).toBe(true)
    expect(await ui.find({ type: 'Button', text: name })).toBeUndefined()
  }
  await ui.press({ key: 'dir:Docs' })
  expect((await ui.find({ type: 'Text', text: 'image.png' }))?.props.dimColor).toBe(true)
  expect(await ui.find({ type: 'Button', text: 'image.png' })).toBeUndefined()
  await ui.unmount()
})

test('AC6: an unreadable folder or file shows an error, and .. or Back still work', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:secret.md' })
  expect(await ui.find({ type: 'Text', text: 'Cannot read this file: permission denied' })).toBeDefined()
  await ui.press({ key: 'back' })
  expect(await ui.find({ type: 'Text', text: CWD })).toBeDefined()
  await ui.unmount()
})

test('AC6: a folder that cannot be listed shows the error with .. still there', async ($, on) => {
  const tree: Record<string, Node> = {
    ...TREE,
    [CWD]: { kind: 'dir', entries: ['locked'] },
    [`${CWD}/locked`]: { kind: 'dir', entries: [] },
  }
  engine(on, tree)
  await browse($)
  // Permissions change between the listing and the press.
  tree[`${CWD}/locked`] = { kind: 'dir', isDenied: true }
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'dir:locked' })
  expect(await ui.find({ type: 'Text', text: 'Cannot read this folder: permission denied' })).toBeDefined()
  expect(await buttons(ui)).toEqual(['..'])
  await ui.press({ key: 'up' })
  expect(await buttons(ui)).toEqual(['..', 'locked/'])
  await ui.unmount()
})

test('AC7: CR and control characters are normalised; a long file is cut with a note', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:crlf.markdown' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# Title\n\nLine� two�\n')
  await ui.press({ key: 'back' })

  await ui.press({ key: 'md:big.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toHaveLength(MAX_BYTES)
  expect(await ui.find({ type: 'Text', text: 'Showing the first 96 KiB of 101 KiB.' })).toBeDefined()
  await ui.press({ key: 'back' })

  await ui.press({ key: 'md:empty.md' })
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: 'Empty file.' })).toBeDefined()
  await ui.unmount()
})

// The kit cannot carry the plugin's `$.ui.focus` (it rejects it), so this
// checks the row drawn `autoFocus` after each move; the real ring is checked
// on the terminal (ticket Test evidence).
const ringOf = async (ui: { findAll: (q: { type: string }) => Promise<{ key: string | undefined; props: Record<string, unknown> }[]> }) =>
  (await ui.findAll({ type: 'Button' })).filter(b => b.props.autoFocus === true).map(b => b.key)

test('AC8: focus starts on the first row and follows each navigation', async ($, on) => {
  engine(on)
  for (const surface of SURFACES) {
    await browse($)
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ringOf(ui)).toEqual(['up'])
    await ui.press({ key: 'dir:Docs' })
    expect(await ringOf(ui)).toEqual(['up'])
    await ui.press({ key: 'up' })
    expect(await ringOf(ui)).toEqual(['dir:Docs'])
    await ui.press({ key: 'md:zeta.md' })
    expect(await ringOf(ui)).toEqual(['back'])
    await ui.press({ key: 'back' })
    expect(await ringOf(ui)).toEqual(['md:zeta.md'])
    await ui.unmount()
  }

  await browse($, '/')
  const root = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ringOf(root)).toEqual(['dir:home'])
  await root.unmount()
})

test('attack: odd names draw on one row each and still open', async ($, on) => {
  const names = ['with space.md', `quote's "x".md`, '🙂 emoji.md', 'שלום.md', 'new\nline.md', 'tab\tand\u0007bell.md']
  const tree: Record<string, Node> = { ...TREE, [CWD]: { kind: 'dir', entries: names } }
  for (const name of names) tree[`${CWD}/${name}`] = { kind: 'file', text: `# ${name.length}` }
  engine(on, tree)
  await browse($)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const labels = await buttons(ui)
    expect(labels).toContain('new�line.md')
    expect(labels).toContain('tab�and�bell.md')
    expect(labels.every(label => !/[\u0000-\u001f]/.test(label))).toBe(true)
    for (const name of names) {
      await ui.press({ key: `md:${name}` })
      expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe(`# ${name.length}`)
      await ui.press({ key: 'back' })
    }
    await ui.unmount()
  }
})

test('attack: an empty folder, and one with 3000 entries', async ($, on) => {
  const many = Array.from({ length: 3000 }, (_, i) => `file-${String(i).padStart(4, '0')}.md`)
  const tree: Record<string, Node> = { ...TREE, [`${CWD}/alpha`]: { kind: 'dir', entries: many } }
  for (const name of many) tree[`${CWD}/alpha/${name}`] = { kind: 'file', text: 'x' }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'dir:empty-dir' })
  expect(await ui.find({ type: 'Text', text: 'Empty folder.' })).toBeDefined()
  await ui.press({ key: 'up' })
  await ui.press({ key: 'dir:alpha' })
  const labels = await buttons(ui)
  expect(labels).toHaveLength(3001)
  expect(labels[3000]).toBe('file-2999.md')
  await ui.unmount()
})

test('attack: a long path keeps its end in the header', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 12 } })
  expect(await ui.find({ type: 'Text', text: '…/me/project' })).toBeDefined()
  await ui.unmount()
})

test('attack: a double press lands once', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await Promise.all([ui.press({ key: 'dir:Docs' }), ui.press({ key: 'dir:Docs' })])
  expect(await ui.find({ type: 'Text', text: `${CWD}/Docs` })).toBeDefined()
  await ui.unmount()
})

test('attack: /browse while a file is open returns to a listing', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:README.md' })
  await browse($, '..')
  await ui.redraw()
  expect(await ui.find({ type: 'Markdown' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: '/home/me' })).toBeDefined()
  await ui.unmount()
})

test('a value an earlier version stored is declined', async ($, on) => {
  engine(on)
  on('state.get', () => ({ value: { value: { path: '/old' }, version: 1 } }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: CWD })).toBeDefined()
  await ui.unmount()
})
