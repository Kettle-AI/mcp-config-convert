import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FORMATS, convert, parse, write } from '../src/index.js'
import { parseToml } from '../src/toml.js'

const github = {
  name: 'github',
  type: 'stdio',
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-github'],
  env: { GITHUB_PERSONAL_ACCESS_TOKEN: '${GITHUB_TOKEN}' }
}
const linear = { name: 'linear', type: 'http', url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer ${LINEAR_API_KEY}' } }
const events = { name: 'events', type: 'sse', url: 'https://example.com/sse' }

test('reads a copied snippet with comments, trailing commas and no outer braces', () => {
  const { servers } = parse(`
    // from the server's README
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"], /* the token */
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "\${GITHUB_TOKEN}" },
    },`)
  assert.deepEqual(servers, [github])
})

test('names a server pasted on its own', () => {
  assert.equal(parse('{"command": "npx", "args": ["-y", "@playwright/mcp@latest"]}').servers[0].name, 'playwright')
  assert.equal(parse('{"command": "uvx", "args": ["mcp-server-fetch"]}').servers[0].name, 'fetch')
  assert.equal(parse('{"url": "https://mcp.linear.app/sse"}').servers[0].name, 'linear')
})

test("reads every app's own shape", () => {
  const cases = {
    'VS Code': '{"servers": {"linear": {"type": "http", "url": "https://mcp.linear.app/mcp", "headers": {"Authorization": "Bearer ${env:LINEAR_API_KEY}"}}}}',
    Windsurf: '{"mcpServers": {"linear": {"serverUrl": "https://mcp.linear.app/mcp", "headers": {"Authorization": "Bearer ${env:LINEAR_API_KEY}"}}}}',
    Gemini: '{"mcpServers": {"linear": {"httpUrl": "https://mcp.linear.app/mcp", "headers": {"Authorization": "Bearer ${LINEAR_API_KEY}"}}}}',
    opencode: '{"mcp": {"servers": {"linear": {"type": "remote", "url": "https://mcp.linear.app/mcp", "headers": {"Authorization": "Bearer {env:LINEAR_API_KEY}"}}}}}',
    Zed: '{"context_servers": {"linear": {"url": "https://mcp.linear.app/mcp", "headers": {"Authorization": "Bearer ${LINEAR_API_KEY}"}}}}',
    Codex: '[mcp_servers.linear]\nurl = "https://mcp.linear.app/mcp"\nbearer_token_env_var = "LINEAR_API_KEY"\n'
  }
  for (const [app, text] of Object.entries(cases)) assert.deepEqual(parse(text).servers, [linear], app)
})

test('reads older shapes: Zed command objects, opencode without servers, Gemini SSE urls', () => {
  const zed = parse('{"context_servers": {"git": {"command": {"path": "uvx", "args": ["mcp-server-git"], "env": {"A": "1"}}, "settings": {}}}}')
  assert.deepEqual(zed.servers, [{ name: 'git', type: 'stdio', command: 'uvx', args: ['mcp-server-git'], env: { A: '1' } }])

  const opencode = parse('{"mcp": {"git": {"type": "local", "command": ["uvx", "mcp-server-git"], "environment": {"A": "1"}, "enabled": false}}}')
  assert.deepEqual(opencode.servers, [{ name: 'git', type: 'stdio', command: 'uvx', args: ['mcp-server-git'], env: { A: '1' }, disabled: true }])

  const gemini = parse('{"mcpServers": {"a": {"url": "https://example.com/events"}, "b": {"httpUrl": "https://example.com/mcp"}}}')
  assert.deepEqual(gemini.servers.map((s) => s.type), ['sse', 'http'])
})

test('turns VS Code prompts into environment variables, and says so', () => {
  const { servers, warnings } = parse(`{
    "inputs": [{ "type": "promptString", "id": "github-token", "password": true }],
    "servers": { "github": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "\${input:github-token}" } } }
  }`)
  assert.equal(servers[0].env.GITHUB_PERSONAL_ACCESS_TOKEN, '${GITHUB_TOKEN}')
  assert.match(warnings[0], /VS Code asked for "github-token" each time/)
})

test('writes environment variables the way each app reads them', () => {
  const header = (to, pick) => pick(JSON.parse(write([linear], to).text)).headers.Authorization
  assert.equal(header('claude-code', (j) => j.mcpServers.linear), 'Bearer ${LINEAR_API_KEY}')
  assert.equal(header('cursor', (j) => j.mcpServers.linear), 'Bearer ${env:LINEAR_API_KEY}')
  assert.equal(header('vscode', (j) => j.servers.linear), 'Bearer ${env:LINEAR_API_KEY}')
  assert.equal(header('windsurf', (j) => j.mcpServers.linear), 'Bearer ${env:LINEAR_API_KEY}')
  assert.equal(header('opencode', (j) => j.mcp.servers.linear), 'Bearer {env:LINEAR_API_KEY}')

  const desktop = write([github], 'claude-desktop')
  assert.match(desktop.warnings[0], /Claude Desktop may not fill in \$\{GITHUB_TOKEN\}/)
})

test('writes Codex TOML, using its own fields for variables', () => {
  const forwarded = { ...github, env: { GITHUB_TOKEN: '${GITHUB_TOKEN}', LOG: 'debug' } }
  const api = { name: 'my api', type: 'http', url: 'https://example.com/mcp', headers: { 'X-Key': '${API_KEY}', 'X-Team': 'design' } }
  const { text, warnings } = write([forwarded, linear, api, { ...events, disabled: true }], 'codex')
  assert.equal(
    text,
    [
      '[mcp_servers.github]',
      'command = "npx"',
      'args = ["-y", "@modelcontextprotocol/server-github"]',
      'env_vars = ["GITHUB_TOKEN"]',
      '',
      '[mcp_servers.github.env]',
      'LOG = "debug"',
      '',
      '[mcp_servers.linear]',
      'url = "https://mcp.linear.app/mcp"',
      'bearer_token_env_var = "LINEAR_API_KEY"',
      '',
      '[mcp_servers."my api"]',
      'url = "https://example.com/mcp"',
      'http_headers = { X-Team = "design" }',
      'env_http_headers = { X-Key = "API_KEY" }',
      '',
      '[mcp_servers.events]',
      'command = "npx"',
      'args = ["-y", "mcp-remote", "https://example.com/sse"]',
      'enabled = false',
      ''
    ].join('\n')
  )
  assert.deepEqual(warnings, [`Codex doesn't connect to SSE servers itself, so "events" runs through mcp-remote, which needs Node.js.`])
  assert.deepEqual(parse(text).servers.slice(0, 3), [forwarded, linear, api])
})

test('runs remote servers through mcp-remote for apps that only start local ones', () => {
  const { text, warnings } = write([linear], 'claude-desktop')
  assert.deepEqual(JSON.parse(text).mcpServers.linear, {
    command: 'npx',
    args: ['-y', 'mcp-remote', 'https://mcp.linear.app/mcp', '--header', 'Authorization:${MCP_HEADER_AUTHORIZATION}'],
    env: { MCP_HEADER_AUTHORIZATION: 'Bearer ${LINEAR_API_KEY}' }
  })
  assert.ok(warnings.some((w) => /runs through mcp-remote/.test(w)))
})

test('leaves out what an app has no setting for, and says what', () => {
  const inFolder = { ...github, env: undefined, cwd: '/srv/tools' }
  const off = { ...events, name: 'old', disabled: true }
  const cursor = write([inFolder, off], 'cursor')
  assert.deepEqual(Object.keys(JSON.parse(cursor.text).mcpServers), ['github'])
  assert.equal(JSON.parse(cursor.text).mcpServers.github.cwd, undefined)
  assert.equal(cursor.warnings.length, 2)

  const vscode = JSON.parse(write([inFolder], 'vscode').text)
  assert.equal(vscode.servers.github.cwd, '/srv/tools')
  const opencode = JSON.parse(write([off], 'opencode').text)
  assert.equal(opencode.mcp.servers.old.disabled, true)
})

test('converts to every app and back without losing anything it can hold', () => {
  const all = [github, linear]
  for (const to of Object.keys(FORMATS)) {
    const out = convert(JSON.stringify({ mcpServers: Object.fromEntries(all.map(({ name, ...s }) => [name, s])) }), { to })
    const back = parse(out.text).servers
    const bridged = !FORMATS[to].remote.includes('http')
    assert.deepEqual(back[0], github, to)
    if (!bridged) assert.deepEqual(back[1], linear, to)
    else assert.equal(back[1].command, 'npx', to)
  }
})

test('says clearly when it can not read something', () => {
  assert.throws(() => parse('{"mcpServers": {"a": {"args": []}}}'), /No MCP servers in that/)
  assert.throws(() => parse('{"mcpServers": {'), /isn't valid JSON/)
  assert.throws(() => write([github], 'notepad'), /isn't a format this knows/)
  assert.match(parse('{"mcpServers": {"a": {"url": "ftp://x"}, "b": {"command": "x"}}}').warnings[0], /isn't an http or https address/)
})

test('reads the TOML Codex writes', () => {
  const toml = parseToml(`
model = "gpt-5" # not ours
[mcp_servers.docs]
command = 'C:\\tools\\docs.exe'   # a literal string keeps its backslashes
args = [
  "--title", "Say \\"hi\\" # not a comment",
]
env = { "API URL" = "https://x", N = 3, ON = true }
[mcp_servers."two words".env]
A = "\\u00e9"
`)
  assert.deepEqual(toml.mcp_servers.docs, {
    command: 'C:\\tools\\docs.exe',
    args: ['--title', 'Say "hi" # not a comment'],
    env: { 'API URL': 'https://x', N: 3, ON: true }
  })
  assert.deepEqual(toml.mcp_servers['two words'], { env: { A: 'é' } })
})
