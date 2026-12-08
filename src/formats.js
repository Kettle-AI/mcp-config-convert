import { tomlKey, tomlValue } from './toml.js'
import { mapStrings, varsIn, writeVars } from './vars.js'

/**
 * What each app can do: how it writes environment variables, which remote transports it connects to itself,
 * and whether it has settings for a starting folder and for turning a server off.
 */
export const FORMATS = Object.freeze({
  'claude-desktop': { name: 'Claude Desktop', file: 'claude_desktop_config.json', vars: null, remote: [], cwd: false, off: false },
  'claude-code': { name: 'Claude Code', file: '.mcp.json', vars: 'dollar', remote: ['http', 'sse'], cwd: false, off: false },
  cursor: { name: 'Cursor', file: '.cursor/mcp.json', vars: 'env', remote: ['http', 'sse'], cwd: false, off: false },
  vscode: { name: 'VS Code', file: '.vscode/mcp.json', vars: 'env', remote: ['http', 'sse'], cwd: true, off: false },
  windsurf: { name: 'Windsurf', file: '~/.codeium/windsurf/mcp_config.json', vars: 'env', remote: ['http', 'sse'], cwd: false, off: false },
  zed: { name: 'Zed', file: 'settings.json', vars: null, remote: ['http', 'sse'], cwd: false, off: false },
  gemini: { name: 'Gemini CLI', file: '~/.gemini/settings.json', vars: 'dollar', remote: ['http', 'sse'], cwd: true, off: false },
  codex: { name: 'Codex', file: '~/.codex/config.toml', vars: 'codex', remote: ['http'], cwd: true, off: true },
  opencode: { name: 'opencode', file: 'opencode.json', vars: 'opencode', remote: ['http'], cwd: true, off: true },
  'lm-studio': { name: 'LM Studio', file: '~/.lmstudio/mcp.json', vars: null, remote: ['http', 'sse'], cwd: false, off: false },
  kettle: { name: 'Kettle', file: 'Settings > MCP servers', vars: null, remote: ['http', 'sse'], cwd: true, off: false }
})

const clean = (o) =>
  Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== false && !(typeof v === 'object' && !Object.keys(v).length))
  )

const local = (s) => clean({ command: s.command, args: s.args, env: s.env, cwd: s.cwd })
const urlOnly = (s) => (s.type === 'stdio' ? local(s) : clean({ url: s.url, headers: s.headers }))
const typed = (s) => (s.type === 'stdio' ? { type: 'stdio', ...local(s) } : clean({ type: s.type, url: s.url, headers: s.headers }))

const SHAPES = {
  'claude-desktop': local,
  'claude-code': typed,
  cursor: urlOnly,
  vscode: typed,
  windsurf: (s) => (s.type === 'stdio' ? local(s) : clean({ serverUrl: s.url, headers: s.headers })),
  zed: urlOnly,
  gemini: (s) => (s.type === 'stdio' ? local(s) : clean({ [s.type === 'sse' ? 'url' : 'httpUrl']: s.url, headers: s.headers })),
  opencode: (s) =>
    s.type === 'stdio'
      ? clean({ type: 'local', command: [s.command, ...(s.args ?? [])], cwd: s.cwd, environment: s.env, disabled: s.disabled })
      : clean({ type: 'remote', url: s.url, headers: s.headers, disabled: s.disabled }),
  'lm-studio': urlOnly,
  kettle: urlOnly
}

const WRAP = {
  vscode: (servers) => ({ servers }),
  zed: (servers) => ({ context_servers: servers }),
  opencode: (servers) => ({ $schema: 'https://opencode.ai/config.json', mcp: { servers } })
}

/** Runs a remote server through mcp-remote, for apps that only start local ones. */
function bridge(s, app, note) {
  const args = ['-y', 'mcp-remote', s.url]
  const env = {}
  for (const [name, value] of Object.entries(s.headers ?? {})) {
    const v = `MCP_HEADER_${name.replace(/\W/g, '_').toUpperCase()}`
    args.push('--header', `${name}:\${${v}}`)
    env[v] = value
  }
  note(`${app} doesn't connect to ${s.type === 'sse' ? 'SSE' : 'remote'} servers itself, so "${s.name}" runs through mcp-remote, which needs Node.js.`)
  return { name: s.name, type: 'stdio', command: 'npx', args, env, disabled: s.disabled }
}

function translate(s, f, note) {
  if (f.vars === null) {
    const names = [...new Set(varsIn(JSON.stringify(s)))]
    if (names.length) {
      const list = names.map((n) => '${' + n + '}').join(', ')
      note(`${f.name} may not fill in ${list} for "${s.name}". If the server can't sign in, put the value in instead.`)
    }
    return s
  }
  if (f.vars === 'dollar' || f.vars === 'codex') return s
  return { ...mapStrings(s, (t) => writeVars(t, f.vars, note)), name: s.name }
}

/**
 * @param {import('../index').McpServer[]} servers
 * @param {keyof typeof FORMATS} to
 * @param {(message: string) => void} note
 */
export function render(servers, to, note) {
  const f = FORMATS[to]
  const ready = []
  for (const original of servers) {
    if (original.disabled && !f.off) {
      note(`Left out "${original.name}", which is turned off. ${f.name} has no setting for that.`)
      continue
    }
    let s = translate(original, f, note)
    if (s.type !== 'stdio' && !f.remote.includes(s.type)) s = bridge(s, f.name, note)
    if (s.cwd && !f.cwd) {
      note(`${f.name} has no setting for the folder a server starts in, so "${s.name}" leaves out cwd (${s.cwd}).`)
      s = { ...s, cwd: undefined }
    }
    ready.push(s)
  }
  if (to === 'codex') return codex(ready, note)
  const map = Object.fromEntries(ready.map((s) => [s.name, SHAPES[to](s)]))
  return pretty((WRAP[to] ?? ((mcpServers) => ({ mcpServers })))(map))
}

const STRING = '"(?:[^"\\\\\\n]|\\\\.)*"'
const LIST = new RegExp(`\\[\\n\\s+(${STRING}(?:,\\n\\s+${STRING})*)\\n\\s*\\]`, 'g')

/** JSON the way people write these files by hand: short lists like args stay on one line. */
function pretty(value) {
  return (
    JSON.stringify(value, null, 2).replace(LIST, (whole, items) => {
      const line = `[${items.split(/,\n\s+/).join(', ')}]`
      return line.length <= 72 ? line : whole
    }) + '\n'
  )
}

const WHOLE = /^\$\{([A-Za-z_][A-Za-z0-9_]*)\}$/

function codex(servers, note) {
  return (
    servers
      .map((s) => {
        const head = `mcp_servers.${tomlKey(s.name)}`
        const table = {}
        let env = null
        const stuck = new Set()
        const check = (text) => varsIn(text).forEach((n) => n.startsWith('MCP_HEADER_') || stuck.add(n))
        if (s.type === 'stdio') {
          table.command = s.command
          if (s.args?.length) table.args = s.args
          if (s.cwd) table.cwd = s.cwd
          for (const text of [s.command, ...(s.args ?? []), s.cwd ?? '']) check(text)
          const forward = []
          for (const [k, v] of Object.entries(s.env ?? {})) {
            if (WHOLE.exec(v)?.[1] === k) forward.push(k)
            else {
              env ??= {}
              env[k] = v
              check(v)
            }
          }
          if (forward.length) table.env_vars = forward
        } else {
          table.url = s.url
          check(s.url)
          const fixed = {}
          const fromEnv = {}
          for (const [k, v] of Object.entries(s.headers ?? {})) {
            const bearer = k.toLowerCase() === 'authorization' ? /^Bearer \$\{([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(v) : null
            if (bearer) table.bearer_token_env_var = bearer[1]
            else if (WHOLE.test(v)) fromEnv[k] = WHOLE.exec(v)[1]
            else {
              fixed[k] = v
              check(v)
            }
          }
          if (Object.keys(fixed).length) table.http_headers = fixed
          if (Object.keys(fromEnv).length) table.env_http_headers = fromEnv
        }
        if (s.disabled) table.enabled = false
        if (stuck.size) {
          const list = [...stuck].map((n) => '${' + n + '}').join(', ')
          note(`Codex can't fill in ${list} inside a value for "${s.name}". Put the value in instead.`)
        }
        const lines = [`[${head}]`, ...Object.entries(table).map(([k, v]) => `${k} = ${tomlValue(v)}`)]
        if (env) lines.push('', `[${head}.env]`, ...Object.entries(env).map(([k, v]) => `${tomlKey(k)} = ${tomlValue(v)}`))
        return lines.join('\n')
      })
      .join('\n\n') + '\n'
  )
}
