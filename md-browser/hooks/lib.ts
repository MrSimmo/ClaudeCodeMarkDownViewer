// Pure helpers: paths (POSIX only, MDB-001 out of scope: Windows) and the text
// the surfaces will draw.

// A drawing draws the first 100 000 characters of its texts and cuts the rest.
// 96 KiB of ASCII stays under that with room for the header, so our own note
// about a cut file is the one the person sees (MDB-001 D2).
export const MAX_BYTES = 96 * 1024

const MARKDOWN = /\.(md|markdown)$/i

export const isMarkdown = (name: string): boolean => MARKDOWN.test(name)

export const joinPath = (dir: string, name: string): string =>
  dir === '/' ? `/${name}` : `${dir}/${name}`

export const parentOf = (dir: string): string => {
  const cut = dir.lastIndexOf('/')

  return cut <= 0 ? '/' : dir.slice(0, cut)
}

export const baseName = (path: string): string =>
  path.slice(path.lastIndexOf('/') + 1)

/**
 * An absolute, normalised path for what the person typed after `/browse`:
 * relative to `base`, `.` and `..` folded lexically (as a shell's `cd` does),
 * repeated and trailing slashes dropped.
 */
export function resolvePath(base: string, input: string): string {
  const parts: string[] = []
  const joined = input.startsWith('/') ? input : `${base}/${input}`

  for (const part of joined.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }

  return `/${parts.join('/')}`
}

/** One pair of matching quotes around the whole argument, as a shell would drop. */
export const unquote = (text: string): string =>
  /^(["'])(.*)\1$/s.exec(text)?.[2] ?? text

// A control character in a name would break its row in two or have the
// surface refuse the tree; the person still sees that something is there.
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g

export const cleanName = (name: string): string =>
  name.replace(CONTROL, '�')

// The Markdown element takes tab and newline as its only control characters.
const MARKDOWN_CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g

export const cleanMarkdown = (text: string): string =>
  text.replace(/\r\n?/g, '\n').replace(MARKDOWN_CONTROL, '�')

/** Keeps the end of a long path, where the folder's own name is. */
export function fitLeft(text: string, columns: number): string {
  // By code point, so an emoji is never cut in half.
  const chars = Array.from(text)
  const room = Math.max(1, columns)

  return chars.length <= room
    ? text
    : `…${chars.slice(chars.length - room + 1).join('')}`
}

export function sizeText(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KiB`

  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`
}

const CODES: Record<string, string> = {
  EACCES: 'permission denied',
  EPERM: 'permission denied',
  ENOENT: 'not found',
  ENOTDIR: 'not a folder',
  EISDIR: 'is a folder',
  ELOOP: 'too many symbolic links',
}

/**
 * Why a `$.fs` call failed, in words. Its message repeats the call and the
 * path the pane already shows (`md-browser: $.fs.list(/a/b) failed: EACCES`),
 * so only what follows `failed: ` is kept, a known OS code said plainly.
 */
export function reasonOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const cut = message.lastIndexOf('failed: ')
  const reason = cut === -1 ? message : message.slice(cut + 'failed: '.length)

  return cleanName(CODES[reason] ?? reason)
}
