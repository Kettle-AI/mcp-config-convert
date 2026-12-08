import { FORMATS, render } from './formats.js'
import { parseToml } from './toml.js'
import { mapStrings, readVars } from './vars.js'

export { FORMATS }

const ID = Object.keys(FORMATS)

/**
 * Reads MCP server settings from any of the apps in FORMATS, or a snippet copied from a server's instructions:
 * JSON with comments and trailing commas, a "name": { ... } entry without the outer braces, one server on its own,
 * or Codex's TOML.
 *
 * @param {string} text
 * @param {{ from?: string }} [options] Only changes how a bare "url" is read: Gemini CLI means SSE by it.
 * @returns {{ servers: import('../index').McpServer[], warnings: string[] }}
 */
export function parse(text, options = {}) {
  const warnings = []
  const note = (m) => warnings.push(m)
  const root = read(text)
  const map =
    root.mcpServers ?? root.servers ?? root.context_servers ?? root.mcp_servers ?? root.mcp?.servers ?? serversIn(root.mcp) ?? null
  const entries = map
    ? Object.entries(map)
    : ['command', 'url', 'serverUrl', 'httpUrl'].some((k) => k in root)
      ? [[typeof root.name === 'string' ? root.name : guessName(root), root]]
      : Object.entries(serversIn(root) ?? {})

  const from = options.from ?? (entries.some(([, raw]) => raw && typeof raw === 'object' && 'httpUrl' in raw) ? 'gemini' : undefined)
  const servers = []
  for (const [name, raw] of entries) {
    const s = server(name.trim(), raw, from, note)
    if (s) servers.push({ ...mapStrings(s, (t) => readVars(t, note)), name: s.name })
  }
  if (!servers.length) throw new Error('No MCP servers in that. Each one needs a "command" to run or a "url" to connect to.')
  return { servers, warnings }
}

/**
 * Writes servers in an app's format. Settings files with other things in them (Zed, Gemini CLI, opencode) get
 * just their MCP part, to merge into the file.
 *
 * @param {import('../index').McpServer[]} servers
 * @param {string} to One of the keys of FORMATS
 * @returns {{ text: string, warnings: string[] }}
 */
export function write(servers, to) {
  if (!(to in FORMATS)) throw new TypeError(`"${to}" isn't a format this knows. Use one of: ${ID.join(', ')}`)
  const warnings = []
  const text = render(servers, /** @type {keyof typeof FORMATS} */ (to), (m) => warnings.includes(m) || warnings.push(m))
  return { text, warnings }
}

/**
 * @param {string} text
 * @param {{ to: string, from?: string }} options
 */
export function convert(text, options) {
  const parsed = parse(text, options)
  const written = write(parsed.servers, options.to)
  return { text: written.text, servers: parsed.servers, warnings: [...parsed.warnings, ...written.warnings] }
}

function read(text) {
  const t = text.replace(/^﻿/, '').trim()
  if (/^\[|^[A-Za-z0-9_."'-]+\s*=/m.test(t) && !t.startsWith('{')) {
    try {
      return parseToml(t)
    } catch (e) {
      throw new Error(`That isn't valid TOML: ${e.message}`)
    }
  }
  const json = relax(t.startsWith('{') ? t : `{${t}}`)
  try {
    const value = JSON.parse(json)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch (e) {
    throw new Error(`That isn't valid JSON: ${e.message}`)
  }
  throw new Error('Expected an object of MCP servers.')
}

/** Drops comments and trailing commas, which JSON doesn't allow but settings files often have. */
function relax(text) {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '"') {
      const end = closingQuote(text, i)
      out += text.slice(i, end + 1)
      i = end
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end === -1 ? text.length : end + 1
    } else if (c === ',' && /^\s*[}\]]/.test(text.slice(i + 1))) {
      continue
    } else out += c
  }
  return out
}

function closingQuote(text, start) {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '"') return i
  }
  return text.length - 1
}

const isServer = (v) =>
  !!v && typeof v === 'object' && ['command', 'url', 'serverUrl', 'httpUrl'].some((k) => k in /** @type {object} */ (v))

function serversIn(obj) {
  if (!obj || typeof obj !== 'object') return null
  const found = Object.entries(obj).filter(([, v]) => isServer(v))
  return found.length ? Object.fromEntries(found) : null
}

/** A name from a server's package or address, for a server pasted without one. */
function guessName(raw) {
  const url = raw.url ?? raw.serverUrl ?? raw.httpUrl
  if (typeof url === 'string') {
    try {
      return new URL(url).hostname.replace(/^(?:www|mcp|api)\./, '').split('.')[0] || 'server'
    } catch {
      return 'server'
    }
  }
  const parts = [raw.command, ...(Array.isArray(raw.args) ? raw.args : [])].flat().map(String)
  const pkg = (parts.slice(1).find((a) => !a.startsWith('-')) ?? parts[0] ?? '').replace(/(.)@[^/]*$/, '$1')
  const [scope, base = ''] = pkg.startsWith('@') ? pkg.slice(1).split('/') : [undefined, pkg]
  const short = base
    .split(/[\\/]/)
    .pop()
    .replace(/\.(?:[cm]?js|ts|py)$/, '')
    .replace(/^(?:mcp-server-|server-)/, '')
    .replace(/[-_]?mcp(?:[-_]?server)?$/i, '')
  return short || scope || 'server'
}

const strings = (v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, String(x)])) : undefined

/** One server, from whichever app's shape it's in. */
function server(name, raw, from, note) {
  if (!name || !raw || typeof raw !== 'object') return null
  const r = /** @type {Record<string, any>} */ (raw)
  const kind = String(r.type ?? r.transport ?? '').toLowerCase()
  const disabled = r.disabled === true || r.enabled === false || undefined

  if (kind === 'ws') {
    note(`Left out "${name}": it connects over WebSocket, which only Claude Code supports.`)
    return null
  }

  const url = [r.url, r.serverUrl, r.httpUrl].find((u) => typeof u === 'string')
  if (url) {
    if (!/^https?:\/\//i.test(url) && !/^\$\{/.test(url)) {
      note(`Left out "${name}": ${url} isn't an http or https address.`)
      return null
    }
    const headers = { ...strings(r.requestInit?.headers), ...strings(r.headers), ...strings(r.http_headers) }
    if (typeof r.bearer_token_env_var === 'string') headers.Authorization = `Bearer \${${r.bearer_token_env_var}}`
    for (const [h, v] of Object.entries(strings(r.env_http_headers) ?? {})) headers[h] = `\${${v}}`
    const type =
      typeof r.httpUrl === 'string' || /^(?:http|streamable-?http|remote)$/.test(kind)
        ? 'http'
        : kind === 'sse' || (from === 'gemini' && typeof r.url === 'string') || /\/sse\/?(?:\?.*)?$/.test(url)
          ? 'sse'
          : 'http'
    return clean({ name, type, url, headers, disabled })
  }

  let command = r.command
  let args = Array.isArray(r.args) ? r.args.map(String) : []
  let env = strings(r.env) ?? strings(r.environment)
  if (command && typeof command === 'object' && !Array.isArray(command)) {
    args = Array.isArray(command.args) ? command.args.map(String) : args
    env = strings(command.env) ?? env
    command = command.path
  }
  if (Array.isArray(command)) [command, ...args] = [...command.map(String), ...args]
  if (typeof command !== 'string' || !command.trim()) {
    note(`Left out "${name}": it has no command to run and no url.`)
    return null
  }
  if (Array.isArray(r.env_vars)) for (const v of r.env_vars.map(String)) (env ??= {})[v] = `\${${v}}`
  const cwd = typeof r.cwd === 'string' && r.cwd ? r.cwd : undefined
  return clean({ name, type: 'stdio', command: command.trim(), args, env, cwd, disabled })
}

const clean = (o) =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && !(typeof v === 'object' && !Object.keys(v).length)))
