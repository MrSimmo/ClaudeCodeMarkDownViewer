// ADR-0001: a function-hooks mod that draws the browser as a pane.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { View } from '../types'
import {
  MAX_BYTES,
  baseName,
  cleanMarkdown,
  cleanName,
  fitLeft,
  isMarkdown,
  joinPath,
  parentOf,
  reasonOf,
  resolvePath,
  sizeText,
  unquote,
} from './lib'

const PANE = 'md-browser'
const TITLE = 'Files'

// Change the tag when View's fields change: what an earlier version stored
// outlives a reload, and the tag is how this code declines it.
const view = atom({ plugin: 'md-browser', key: 'view' } as const, null, {
  shape: 'view-1',
})

type Row = { name: string; kind: 'dir' | 'md' | 'other' }

// Prefixed so no entry name can take the `up` or `back` key.
const rowKey = (row: Row): string => `${row.kind}:${row.name}`

const byName = (a: Row, b: Row): number => {
  if ((a.kind === 'dir') !== (b.kind === 'dir')) return a.kind === 'dir' ? -1 : 1
  const left = a.name.toLowerCase()
  const right = b.name.toLowerCase()
  if (left !== right) return left < right ? -1 : 1

  return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

async function listRows($: EngineInterface, dir: string): Promise<Row[]> {
  const entries = await $.fs.list(dir)
  const rows = await Promise.all(
    entries.map(async ({ name, kind, isLink }): Promise<Row> => {
      // A symbolic link lists as `other`; stat follows it to what it leads to.
      // A broken link or a loop rejects and stays `other`.
      const target = isLink
        ? await $.fs.stat(joinPath(dir, name)).then(
            stat => stat.kind,
            () => 'other' as const,
          )
        : kind
      if (target === 'dir') return { name, kind: 'dir' }

      return { name, kind: target === 'file' && isMarkdown(name) ? 'md' : 'other' }
    }),
  )

  return rows.sort(byName)
}

type Doc = { text: string; note?: string } | { error: string }

async function readDoc($: EngineInterface, path: string): Promise<Doc> {
  try {
    const { size } = await $.fs.stat(path)
    const text = cleanMarkdown(await $.fs.read(path, { length: MAX_BYTES }))
    if (size <= MAX_BYTES) return { text }
    const shown = sizeText(MAX_BYTES)
    const total = sizeText(size)
    // Whole KiB rounds a file just over the cut to the cut's own size, which
    // would read as nothing cut: say it in bytes then.
    const note =
      shown === total
        ? `Showing the first ${MAX_BYTES} of ${size} bytes.`
        : `Showing the first ${shown} of ${total}.`

    return { text, note }
  } catch (error) {
    return { error: reasonOf(error) }
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'browse',
      description: 'Browse files in a pane and read markdown files',
      argumentHint: '[dir]',
    })

    return next(e)
  })

  on('command.run', { command: 'browse' }, async ($, e) => {
    const cwd = await $.session.cwd()
    const asked = unquote(e.args.trim())
    const dir = asked === '' ? cwd : resolvePath(cwd, asked)
    const problem = await $.fs.list(dir).then(
      () => undefined,
      (error: unknown) => reasonOf(error),
    )

    if (problem !== undefined) {
      return {
        text: `Cannot browse ${cleanName(dir)}: ${problem}`,
        isTextDisplayOnly: true,
      }
    }

    await update($, view, () => ({ dir, file: null, focus: null }))
    const opened = await $.ui.open({ id: PANE, title: TITLE, focus: true })

    return opened.isPlaced
      ? {}
      : { text: `The Files pane is waiting: ${opened.reason}`, isTextDisplayOnly: true }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Markdown, Text } = $.ui.resolve(e)
    const shown: View = (await read($, view)) ?? {
      dir: await $.session.cwd(),
      file: null,
      focus: null,
    }
    const columns = e.props.bodyColumns

    // Each target is absolute, taken from what this drawing shows, so a press
    // landing twice before the redraw goes to the same place both times.
    const go = (target: View) => async () => {
      await update($, view, () => target)
      // Best effort: the ring moves only while the pane holds the keyboard
      // (else `{ deny }`), and the test kit rejects the call outright. The
      // row is also drawn `autoFocus`, for the next time the pane takes keys.
      if (target.focus !== null) {
        await $.ui.focus({ requestId: PANE, key: target.focus }).catch(() => undefined)
      }
    }

    if (shown.file !== null) {
      const doc = await readDoc($, joinPath(shown.dir, shown.file))
      const back = go({ dir: shown.dir, file: null, focus: `md:${shown.file}` })

      return (
        <Box flexDirection="column">
          <Button key="back" plain autoFocus onPress={back}>
            Back
          </Button>
          <Box marginY={1}>
            <Text bold>{fitLeft(cleanName(shown.file), columns)}</Text>
          </Box>
          {'error' in doc ? (
            <Text>Cannot read this file: {doc.error}</Text>
          ) : (
            <Box flexDirection="column" overflowY="scroll">
              {doc.note !== undefined && <Text dimColor>{doc.note}</Text>}
              {doc.text.trim() === '' ? (
                <Text dimColor>Empty file.</Text>
              ) : (
                <Markdown text={doc.text} />
              )}
            </Box>
          )}
        </Box>
      )
    }

    const listed = await listRows($, shown.dir).then(
      rows => ({ rows }),
      (error: unknown) => ({ error: reasonOf(error) }),
    )
    const isRoot = shown.dir === '/'
    const keys = [
      ...(isRoot ? [] : ['up']),
      ...('rows' in listed ? listed.rows.filter(row => row.kind !== 'other').map(rowKey) : []),
    ]
    const ringKey = shown.focus !== null && keys.includes(shown.focus) ? shown.focus : keys[0]
    const press = (row: Row) =>
      row.kind === 'dir'
        ? go({ dir: joinPath(shown.dir, row.name), file: null, focus: 'up' })
        : go({ dir: shown.dir, file: row.name, focus: 'back' })

    return (
      <Box flexDirection="column">
        <Box marginBottom={1}>
          <Text bold>{fitLeft(cleanName(shown.dir), columns)}</Text>
        </Box>
        <Box flexDirection="column" overflowY="scroll">
          {!isRoot && (
            <Button
              key="up"
              plain
              autoFocus={ringKey === 'up' || undefined}
              onPress={go({
                dir: parentOf(shown.dir),
                file: null,
                focus: `dir:${baseName(shown.dir)}`,
              })}
            >
              ..
            </Button>
          )}
          {'error' in listed ? (
            <Text>Cannot read this folder: {listed.error}</Text>
          ) : listed.rows.length === 0 ? (
            <Text dimColor>Empty folder.</Text>
          ) : (
            listed.rows.map(row =>
              row.kind === 'other' ? (
                <Text dimColor>{cleanName(row.name)}</Text>
              ) : (
                <Button
                  key={rowKey(row)}
                  plain
                  autoFocus={rowKey(row) === ringKey || undefined}
                  onPress={press(row)}
                >
                  {row.kind === 'dir' ? `${cleanName(row.name)}/` : cleanName(row.name)}
                </Button>
              ),
            )
          )}
        </Box>
      </Box>
    )
  })
}
