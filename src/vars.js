// Each app writes "the environment variable NAME" its own way: ${NAME}, ${env:NAME} or {env:NAME}.
// While converting, every reference is kept as ${NAME}, or ${NAME:-fallback}.

const EDITOR_VARS = new Set(['workspaceFolder', 'workspaceFolderBasename', 'userHome', 'pathSeparator'])
const REF = /\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g

/** @param {string} text @param {(message: string) => void} note */
export function readVars(text, note) {
  return text
    .replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, '${$1}')
    .replace(/(?<!\$)\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, '${$1}')
    .replace(/\$\{input:([\w.-]+)\}/g, (_, id) => {
      const name = id.replace(/\W/g, '_').toUpperCase()
      note(`VS Code asked for "${id}" each time. It's now read from the environment variable ${name}.`)
      return '${' + name + '}'
    })
}

/** The environment variables a piece of text refers to. */
export const varsIn = (text) => [...text.matchAll(REF)].map((m) => m[1]).filter((n) => !EDITOR_VARS.has(n))

/**
 * @param {string} text
 * @param {'dollar' | 'env' | 'opencode' | null} style
 * @param {(message: string) => void} note
 */
export function writeVars(text, style, note) {
  if (style === 'dollar' || style === null) return text
  return text.replace(REF, (whole, name, fallback) => {
    if (EDITOR_VARS.has(name)) return whole
    if (fallback !== undefined) note(`The fallback "${fallback}" for ${name} was dropped, since this app has no way to write one.`)
    return style === 'env' ? '${env:' + name + '}' : '{env:' + name + '}'
  })
}

/** Applies `fn` to every string inside a value. */
export function mapStrings(value, fn) {
  if (typeof value === 'string') return fn(value)
  if (Array.isArray(value)) return value.map((v) => mapStrings(v, fn))
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapStrings(v, fn)]))
  return value
}
