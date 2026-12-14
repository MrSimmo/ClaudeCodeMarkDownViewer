// MDB-001: attack pass (independent of the lead), against the same in-memory fs.
// Copied helpers from browser.test.tsx.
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
// Attack-only: `first` answers a call before the tree does (undefined falls
// through), since a hook name may be registered once per test.
type Override = (e: { path: string; offset?: number; length?: number }) => unknown
type Overrides = Partial<Record<'fs.list' | 'fs.stat' | 'fs.read', Override>>

function engine(on: On, tree: Record<string, Node> = TREE, first: Overrides = {}) {
  const opened: string[] = []

  on('session.cwd', () => ({ value: CWD }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'browse' } }))
  on('ui.open', (_, e) => {
    opened.push(e.id)

    return { value: { isPlaced: true } }
  })
  on('fs.list', (_, e) => {
    const early = first['fs.list']?.(e)
    if (early !== undefined) return early as never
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
    const early = first['fs.stat']?.(e)
    if (early !== undefined) return early as never
    const node = follow(tree, e.path)
    if (node === undefined || node.kind === 'link') return missing('fs.stat', e.path)
    const size = node.kind === 'file' ? (node.size ?? node.text.length) : 0

    return {
      value: { kind: node.kind, size, mtimeMs: 0, isLink: tree[e.path]?.kind === 'link', version: 1 },
    }
  })
  on('fs.read', (_, e) => {
    const early = first['fs.read']?.(e)
    if (early !== undefined) return early as never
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

const keysOf = async (ui: { findAll: (q: { type: string }) => Promise<{ key: string | undefined }[]> }) =>
  (await ui.findAll({ type: 'Button' })).map(b => b.key)

const header = async (ui: { findAll: (q: { type: string }) => Promise<{ text: string; props: Record<string, unknown> }[]> }) =>
  (await ui.findAll({ type: 'Text' })).find(t => t.props.bold === true)?.text

test('attack: /browse path edge cases resolve as a shell cd would', async ($, on) => {
  const { opened } = engine(on)
  const cases: Record<string, string> = {
    '/': '/',
    '//': '/',
    '///home//me/': '/home/me',
    '.': CWD,
    './': CWD,
    '../../../../../..': '/',
    '/../..': '/',
    '   ': CWD,
    '\t Docs \t': `${CWD}/Docs`,
    "'Docs'": `${CWD}/Docs`,
    '"/home"': '/home',
  }
  for (const [args, dir] of Object.entries(cases)) {
    expect((await browse($, args)).text).toBeUndefined()
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await header(ui)).toBe(dir)
    await ui.unmount()
  }
  expect(opened.length).toBe(Object.keys(cases).length)
})

test('attack: mismatched quotes and an inner quote are kept as part of the name', async ($, on) => {
  const tree: Record<string, Node> = {
    ...TREE,
    [CWD]: { kind: 'dir', entries: ['say "hi"', '"odd'] },
    [`${CWD}/say "hi"`]: { kind: 'dir', entries: [] },
    [`${CWD}/"odd`]: { kind: 'dir', entries: [] },
  }
  engine(on, tree)
  // Mismatched: nothing stripped.
  expect((await browse($, '"Docs')).text).toBe(`Cannot browse ${CWD}/"Docs: not found`)
  expect((await browse($, `'Docs"`)).text).toBe(`Cannot browse ${CWD}/'Docs": not found`)
  // A lone quote is a name, not an empty quoted pair.
  expect((await browse($, '"odd')).text).toBeUndefined()
  // Outer pair dropped, inner quotes kept.
  for (const args of ['"say "hi""', 'say "hi"']) {
    expect((await browse($, args)).text).toBeUndefined()
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
    expect(await header(ui)).toBe(`${CWD}/say "hi"`)
    await ui.unmount()
  }
  // An empty quoted pair means the working directory.
  expect((await browse($, '""')).text).toBeUndefined()
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await header(ui)).toBe(CWD)
  await ui.unmount()
})

test('attack: names that look like keys, .. or . never collide with up/back', async ($, on) => {
  const names = ['up', 'back', 'dir:x', 'md:y.md', '...', '..md', 'up.md', 'back.md']
  const tree: Record<string, Node> = { ...TREE, [CWD]: { kind: 'dir', entries: names } }
  tree[`${CWD}/up`] = { kind: 'dir', entries: [] }
  tree[`${CWD}/back`] = { kind: 'dir', entries: [] }
  tree[`${CWD}/dir:x`] = { kind: 'dir', entries: ['in.md'] }
  tree[`${CWD}/dir:x/in.md`] = { kind: 'file', text: '# in' }
  tree[`${CWD}/md:y.md`] = { kind: 'file', text: '# y' }
  tree[`${CWD}/...`] = { kind: 'dir', entries: [] }
  tree[`${CWD}/..md`] = { kind: 'file', text: '# dotdot' }
  tree[`${CWD}/up.md`] = { kind: 'file', text: '# up' }
  tree[`${CWD}/back.md`] = { kind: 'file', text: '# back' }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const keys = await keysOf(ui)
  expect(new Set(keys).size).toBe(keys.length)
  expect(keys.filter(k => k === 'up')).toHaveLength(1)

  await ui.press({ key: 'dir:up' })
  expect(await header(ui)).toBe(`${CWD}/up`)
  await ui.press({ key: 'up' })
  expect(await header(ui)).toBe(CWD)

  await ui.press({ key: 'dir:dir:x' })
  expect(await header(ui)).toBe(`${CWD}/dir:x`)
  await ui.press({ key: 'md:in.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# in')
  await ui.press({ key: 'back' })
  await ui.press({ key: 'up' })
  expect(await header(ui)).toBe(CWD)

  await ui.press({ key: 'dir:...' })
  expect(await header(ui)).toBe(`${CWD}/...`)
  await ui.press({ key: 'up' })

  for (const [name, text] of [['md:y.md', '# y'], ['..md', '# dotdot'], ['back.md', '# back']]) {
    await ui.press({ key: `md:${name}` })
    expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe(text)
    await ui.press({ key: 'back' })
    expect(await header(ui)).toBe(CWD)
  }
  await ui.unmount()
})

test('attack: a folder named x.md is a folder; .MD and .Markdown open; .mdx and md are other', async ($, on) => {
  const names = ['x.md', 'UP.MD', 'Mixed.MarkDown', 'page.mdx', 'md', 'file.md.txt', '.md']
  const tree: Record<string, Node> = { ...TREE, [CWD]: { kind: 'dir', entries: names } }
  tree[`${CWD}/x.md`] = { kind: 'dir', entries: ['inner.md'] }
  tree[`${CWD}/x.md/inner.md`] = { kind: 'file', text: '# inner' }
  for (const name of names.slice(1)) tree[`${CWD}/${name}`] = { kind: 'file', text: `# ${name}` }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await buttons(ui)).toEqual(['..', 'x.md/', '.md', 'Mixed.MarkDown', 'UP.MD'])
  for (const name of ['page.mdx', 'md', 'file.md.txt']) {
    expect((await ui.find({ type: 'Text', text: name }))?.props.dimColor).toBe(true)
  }
  await ui.press({ key: 'dir:x.md' })
  expect(await buttons(ui)).toEqual(['..', 'inner.md'])
  await ui.press({ key: 'up' })
  await ui.press({ key: 'md:UP.MD' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# UP.MD')
  await ui.unmount()
})

test('attack: a folder deleted between listing and press shows not found, .. still works', async ($, on) => {
  const tree: Record<string, Node> = { ...TREE }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  delete tree[`${CWD}/alpha`]
  await ui.press({ key: 'dir:alpha' })
  expect(await ui.find({ type: 'Text', text: 'Cannot read this folder: not found' })).toBeDefined()
  expect(await buttons(ui)).toEqual(['..'])
  await ui.press({ key: 'up' })
  // alpha is gone from the listing; the ring falls back to the first row.
  expect(await buttons(ui)).not.toContain('alpha/')
  const ring = (await ui.findAll({ type: 'Button' })).filter(b => b.props.autoFocus === true).map(b => b.key)
  expect(ring).toEqual(['up'])
  await ui.unmount()
})

test('attack: a markdown file deleted while open shows not found on redraw; Back works', async ($, on) => {
  const tree: Record<string, Node> = { ...TREE }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:zeta.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# Zeta')
  delete tree[`${CWD}/zeta.md`]
  tree[CWD] = { kind: 'dir', entries: (TREE[CWD] as { entries: string[] }).entries.filter(n => n !== 'zeta.md') }
  await ui.redraw()
  expect(await ui.find({ type: 'Text', text: 'Cannot read this file: not found' })).toBeDefined()
  expect(await buttons(ui)).toEqual(['Back'])
  await ui.press({ key: 'back' })
  expect(await header(ui)).toBe(CWD)
  expect(await buttons(ui)).not.toContain('zeta.md')
  await ui.unmount()
})

test('attack: a markdown file replaced by a folder while open says why in words', async ($, on) => {
  const tree: Record<string, Node> = { ...TREE }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:zeta.md' })
  tree[`${CWD}/zeta.md`] = { kind: 'dir', entries: [] }
  await ui.redraw()
  // Attack-pass finding F2 (fixed): EISDIR showed as the raw code.
  expect(await ui.find({ type: 'Text', text: 'Cannot read this file: is a folder' })).toBeDefined()
  await ui.unmount()
})

test('attack: a link to a markdown file in another folder opens it; Back returns to the link folder', async ($, on) => {
  const tree: Record<string, Node> = {
    ...TREE,
    [CWD]: { kind: 'dir', entries: ['guide-link.md', 'top-link.md'] },
    [`${CWD}/guide-link.md`]: { kind: 'link', to: `${CWD}/Docs/Guide.MARKDOWN` },
    [`${CWD}/top-link.md`]: { kind: 'link', to: '/top.md' },
  }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:guide-link.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('## Guide\n\nRead me.')
  await ui.press({ key: 'back' })
  expect(await header(ui)).toBe(CWD)
  await ui.press({ key: 'md:top-link.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# Top')
  await ui.unmount()
})

test('attack: a link whose name is not markdown, to a markdown file, stays other', async ($, on) => {
  const tree: Record<string, Node> = {
    ...TREE,
    [CWD]: { kind: 'dir', entries: ['readme-link', 'loop.md'] },
    [`${CWD}/readme-link`]: { kind: 'link', to: `${CWD}/README.md` },
    [`${CWD}/loop.md`]: { kind: 'link', to: `${CWD}/loop.md` },
  }
  // A loop: the fake follow() would spin, so answer stat for it as the OS would.
  engine(on, tree, {
    'fs.stat': e => (e.path === `${CWD}/loop.md` ? failed('fs.stat', e.path, 'ELOOP') : undefined),
  })
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await buttons(ui)).toEqual(['..'])
  expect((await ui.find({ type: 'Text', text: 'readme-link' }))?.props.dimColor).toBe(true)
  expect((await ui.find({ type: 'Text', text: 'loop.md' }))?.props.dimColor).toBe(true)
  await ui.unmount()
})

const sized = (text: string): Node => ({ kind: 'file', text, size: new TextEncoder().encode(text).length })

test('attack: a file exactly at the cut has no note; one byte over has a note', async ($, on) => {
  const at = 'b'.repeat(MAX_BYTES)
  const over = 'c'.repeat(MAX_BYTES + 1)
  const tree: Record<string, Node> = {
    ...TREE,
    [CWD]: { kind: 'dir', entries: ['at.md', 'over.md'] },
    [`${CWD}/at.md`]: sized(at),
    [`${CWD}/over.md`]: sized(over),
  }
  engine(on, tree)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:at.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe(at)
  expect((await ui.findAll({ type: 'Text' })).some(t => t.text.startsWith('Showing the first'))).toBe(false)
  await ui.press({ key: 'back' })
  await ui.press({ key: 'md:over.md' })
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toHaveLength(MAX_BYTES)
  const note = (await ui.findAll({ type: 'Text' })).find(t => t.text.startsWith('Showing the first'))?.text
  // Attack-pass finding F1 (fixed): whole KiB read "96 KiB of 96 KiB".
  expect(note).toBe(`Showing the first ${MAX_BYTES} of ${MAX_BYTES + 1} bytes.`)
  await ui.unmount()
})

test('attack: multi-byte text cut at the boundary (host gives U+FFFD at the edge) still draws', async ($, on) => {
  // 3-byte characters; the host reads 96 KiB of bytes, which ends mid-character
  // (98304 / 3 = 32768 exactly, so add one ASCII byte up front to misalign).
  const text = `x${'語'.repeat(40000)}`
  const bytes = new TextEncoder().encode(text)
  const tree: Record<string, Node> = {
    ...TREE,
    [CWD]: { kind: 'dir', entries: ['cjk.md'] },
    [`${CWD}/cjk.md`]: { kind: 'file', text, size: bytes.length },
  }
  // Answer reads by bytes, as the host does (the shared engine() cuts by
  // UTF-16 units), decoding with replacement at the cut edge.
  engine(on, tree, {
    'fs.read': e => {
      const start = e.offset ?? 0
      const piece = bytes.slice(start, e.length === undefined ? undefined : start + e.length)

      return { value: new TextDecoder().decode(piece) }
    },
  })
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:cjk.md' })
  const shown = (await ui.find({ type: 'Markdown' }))?.props.text as string
  expect(shown.startsWith('x語')).toBe(true)
  expect(shown.endsWith('�')).toBe(true)
  expect(shown.length).toBeLessThan(100000)
  expect((await ui.findAll({ type: 'Text' })).some(t => t.text === 'Showing the first 96 KiB of 117 KiB.')).toBe(true)
  await ui.unmount()
})

test('attack: bodyColumns 0, 1 and 2 keep the header to at most one cell or the end', async ($, on) => {
  engine(on)
  await browse($)
  for (const [columns, expected] of [[0, '…'], [1, '…'], [2, '…t']] as const) {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: columns } })
    expect(await header(ui)).toBe(expected)
    await ui.press({ key: 'md:README.md' })
    expect((await ui.findAll({ type: 'Text' })).some(t => t.props.bold === true && Array.from(t.text).length <= Math.max(1, columns))).toBe(true)
    await ui.press({ key: 'back' })
    await ui.unmount()
  }
})

test('attack: vscode and mobile draw the listing and the viewer, and presses work', async ($, on) => {
  engine(on)
  await browse($)
  for (const surface of ['vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await header(ui)).toBe(CWD)
    expect(await buttons(ui)).toContain('README.md')
    await ui.press({ key: 'dir:Docs' })
    expect(await header(ui)).toBe(`${CWD}/Docs`)
    await ui.press({ key: 'md:Guide.MARKDOWN' })
    expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('## Guide\n\nRead me.')
    await ui.press({ key: 'back' })
    await ui.press({ key: 'up' })
    await ui.unmount()
  }
})

test('attack: an earlier shape tag is declined; the current tag is read', async ($, on) => {
  engine(on)
  let stored: unknown = { shape: 'view-0', value: { dir: '/home' } }
  on('state.get', () => ({ value: { value: stored, version: 1 } }))
  const old = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await header(old)).toBe(CWD)
  await old.unmount()

  stored = { shape: 'view-1', value: { dir: '/home', file: null, focus: 'dir:me' } }
  const cur = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await header(cur)).toBe('/home')
  const ring = (await cur.findAll({ type: 'Button' })).filter(b => b.props.autoFocus === true).map(b => b.key)
  expect(ring).toEqual(['dir:me'])
  await cur.unmount()
})

test('attack: a stored focus key that no longer exists falls back to the first row', async ($, on) => {
  engine(on)
  on('state.get', () => ({
    value: { value: { shape: 'view-1', value: { dir: CWD, file: null, focus: 'md:gone.md' } }, version: 1 },
  }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const ring = (await ui.findAll({ type: 'Button' })).filter(b => b.props.autoFocus === true).map(b => b.key)
  expect(ring).toEqual(['up'])
  await ui.unmount()
})

test('attack: rapid alternating presses end in a consistent view', async ($, on) => {
  engine(on)
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  for (let i = 0; i < 20; i++) {
    await ui.press({ key: 'dir:Docs' })
    await ui.press({ key: 'up' })
  }
  expect(await header(ui)).toBe(CWD)
  await Promise.all([ui.press({ key: 'md:README.md' }), ui.press({ key: 'md:README.md' })])
  expect(await buttons(ui)).toEqual(['Back'])
  await Promise.all([ui.press({ key: 'back' }), ui.press({ key: 'back' })])
  expect(await header(ui)).toBe(CWD)
  await ui.unmount()
})

test('attack: a file that fails stat but reads (race) shows an error, not a crash', async ($, on) => {
  engine(on, TREE, {
    'fs.stat': e => (e.path === `${CWD}/README.md` ? denied('fs.stat', e.path) : undefined),
  })
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'md:README.md' })
  expect(await ui.find({ type: 'Text', text: 'Cannot read this file: permission denied' })).toBeDefined()
  await ui.unmount()
})

test('attack: an fs error with an unexpected message shape is still shown cleanly', async ($, on) => {
  engine(on, TREE, {
    'fs.list': e => (e.path === `${CWD}/alpha` ? { deny: 'weird\nmulti-line\u0007 reason' } : undefined),
  })
  await browse($)
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'dir:alpha' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
  const line = texts.find(t => t.startsWith('Cannot read this folder:'))
  expect(line).toBeDefined()
  expect(/[\u0000-\u001f]/.test(line ?? '')).toBe(false)
  await ui.unmount()
})
