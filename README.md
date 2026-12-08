<p align="center">
  <img src="assets/kettle.svg" width="72" height="72" alt="Kettle">
</p>

<h1 align="center">mcp-config-convert</h1>

<p align="center">
  Move MCP servers from one app to another.<br>
  Reads the settings of 11 apps and writes them for any of the others, variables and remote servers included.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022-11F691?style=flat-square&labelColor=141415" alt="Node 22 or newer">
  <img src="https://img.shields.io/badge/dependencies-none-11F691?style=flat-square&labelColor=141415" alt="No dependencies">
  <img src="https://img.shields.io/badge/types-included-11F691?style=flat-square&labelColor=141415" alt="TypeScript types included">
  <img src="https://img.shields.io/badge/license-MIT-11F691?style=flat-square&labelColor=141415" alt="MIT licence">
</p>

<p align="center">
  <a href="#usage">Usage</a> · <a href="#apps">Apps</a> · <a href="#api">API</a> · <a href="#how-it-works">How it works</a> · <a href="#whats-in-the-repo">What's in the repo</a>
</p>

<br>

## What it is

MCP servers give AI apps tools: GitHub, a browser, your files. Every app that runs them keeps the same few facts (a command to start, or an address to connect to, plus some keys), but each writes them its own way. Claude Desktop uses `mcpServers`, VS Code uses `servers` and needs a `type`, Zed calls them `context_servers`, Windsurf wants `serverUrl`, Gemini CLI tells HTTP from SSE by the key's name, opencode wants the command as a list, and Codex uses TOML. Even an environment variable is `${NAME}` in one app, `${env:NAME}` in the next and `{env:NAME}` in a third.

mcp-config-convert reads any of them and writes any of them. When the target app can't do something the source could, it changes the settings so they still work where it can, and tells you what it changed.

It grew out of the settings reader in [Kettle](https://github.com/Kettle-AI), which copies MCP servers from the apps you already use. About 550 lines, no dependencies.

- **Forgiving reader.** Takes a whole settings file or a snippet copied from a server's README: comments, trailing commas, a `"name": { ... }` entry without the outer braces, or one server on its own, which it names from its package or address.
- **Variables carried over.** `${env:GITHUB_TOKEN}` from Cursor becomes `${GITHUB_TOKEN}` in Claude Code, `{env:GITHUB_TOKEN}` in opencode, and `env_vars = ["GITHUB_TOKEN"]` in Codex.
- **Remote servers bridged.** Apps that only start local servers get the remote one through [mcp-remote](https://github.com/geelen/mcp-remote), with its headers moved into `env` so they survive Windows.
- **Nothing dropped quietly.** A starting folder the target has no setting for, a server that's turned off, a VS Code prompt, a variable the app may not fill in: each comes back as a plain-English warning.
- **Text in, text out.** It never touches your files, so it works anywhere you have the text: a script, an app, a web page.

## Usage

Needs Node.js 22 or newer. Copy `src` into your project, or add it from GitHub:

```sh
npm install github:Kettle-AI/mcp-config-convert
```

```js
import { convert } from 'mcp-config-convert'

const { text, warnings } = convert(claudeCodeSettings, { to: 'vscode' })
```

Given Claude Code's `.mcp.json`:

```json
{
  "mcpServers": {
    "github": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": { "GITHUB_PERSONAL_ACCESS_TOKEN": "${GITHUB_PERSONAL_ACCESS_TOKEN}" }
    },
    "linear": {
      "type": "http",
      "url": "https://mcp.linear.app/mcp",
      "headers": { "Authorization": "Bearer ${LINEAR_API_KEY}" }
    }
  }
}
```

### For VS Code

```json
{
  "servers": {
    "github": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-github"],
      "env": {
        "GITHUB_PERSONAL_ACCESS_TOKEN": "${env:GITHUB_PERSONAL_ACCESS_TOKEN}"
      }
    },
    "linear": {
      "type": "http",
      "url": "https://mcp.linear.app/mcp",
      "headers": {
        "Authorization": "Bearer ${env:LINEAR_API_KEY}"
      }
    }
  }
}
```

### For Codex

```toml
[mcp_servers.github]
command = "npx"
args = ["-y", "@modelcontextprotocol/server-github"]
env_vars = ["GITHUB_PERSONAL_ACCESS_TOKEN"]

[mcp_servers.linear]
url = "https://mcp.linear.app/mcp"
bearer_token_env_var = "LINEAR_API_KEY"
```

### For Claude Desktop

Claude Desktop only starts local servers, so Linear goes through mcp-remote:

```json
"linear": {
  "command": "npx",
  "args": [
    "-y",
    "mcp-remote",
    "https://mcp.linear.app/mcp",
    "--header",
    "Authorization:${MCP_HEADER_AUTHORIZATION}"
  ],
  "env": {
    "MCP_HEADER_AUTHORIZATION": "Bearer ${LINEAR_API_KEY}"
  }
}
```

And `warnings` says what to check:

```text
Claude Desktop may not fill in ${GITHUB_PERSONAL_ACCESS_TOKEN} for "github". If the server can't sign in, put the value in instead.
Claude Desktop may not fill in ${LINEAR_API_KEY} for "linear". If the server can't sign in, put the value in instead.
Claude Desktop doesn't connect to remote servers itself, so "linear" runs through mcp-remote, which needs Node.js.
```

### From the command line

```sh
node examples/convert.js claude_desktop_config.json cursor
```

Prints the converted settings, with any warnings after them.

### In two steps

`parse()` and `write()` are the two halves of `convert()`. In between, every server is the same plain object, whatever app it came from, so you can list, pick or edit them:

```js
import { parse, write } from 'mcp-config-convert'

const { servers } = parse(cursorSettings)
const chosen = servers.filter((s) => s.name !== 'filesystem')
const { text } = write(chosen, 'zed')
```

## Apps

| Id | App | Settings file | Variables | Remote servers |
| --- | --- | --- | --- | --- |
| `claude-desktop` | Claude Desktop | `claude_desktop_config.json` | Not filled in | Through mcp-remote |
| `claude-code` | Claude Code | `.mcp.json` | `${NAME}` | HTTP and SSE, with `type` |
| `cursor` | Cursor | `.cursor/mcp.json` | `${env:NAME}` | HTTP and SSE |
| `vscode` | VS Code | `.vscode/mcp.json` | `${env:NAME}` | HTTP and SSE, with `type` |
| `windsurf` | Windsurf | `~/.codeium/windsurf/mcp_config.json` | `${env:NAME}` | HTTP and SSE, as `serverUrl` |
| `zed` | Zed | `settings.json`, under `context_servers` | Not filled in | HTTP and SSE |
| `gemini` | Gemini CLI | `~/.gemini/settings.json` | `${NAME}` | HTTP as `httpUrl`, SSE as `url` |
| `codex` | Codex | `~/.codex/config.toml` | `env_vars`, `bearer_token_env_var`, `env_http_headers` | HTTP. SSE through mcp-remote |
| `opencode` | opencode | `opencode.json`, under `mcp.servers` | `{env:NAME}` | HTTP. SSE through mcp-remote |
| `lm-studio` | LM Studio | `~/.lmstudio/mcp.json` | Not filled in | HTTP and SSE |
| `kettle` | Kettle | Paste into Settings > MCP servers | Not filled in | HTTP and SSE |

"Not filled in" means the app doesn't document filling in variables, so `${NAME}` is left as it is and a warning says so. For files that hold other settings too (Zed, Gemini CLI, opencode), the output is just the MCP part, ready to merge in.

The reader also takes a few shapes the writer doesn't make: Zed's older `command: { path, args }`, opencode's older `mcp` block without `servers`, VS Code's `mcp` section in its main settings, and Cline's `disabled` and `streamableHttp`.

## API

### `convert(text, { to, from? })`

Reads settings and writes them for another app. Returns `{ text, servers, warnings }`.

### `parse(text, { from? })`

Returns `{ servers, warnings }`, where each server is:

| Field | What it is |
| --- | --- |
| `name` | The name the app shows |
| `type` | `'stdio'` to run a command here, `'http'` or `'sse'` to connect to an address |
| `command`, `args`, `env`, `cwd` | For stdio servers |
| `url`, `headers` | For remote servers |
| `disabled` | `true` when the settings turn it off |

Environment variables always come back as `${NAME}`. `from` only matters for a bare `url`: Gemini CLI means SSE by it, and every other app means "work it out". Files with any `httpUrl` in them are read the Gemini way without being told.

### `write(servers, to)`

Returns `{ text, warnings }` for one of the ids above. Throws for an id it doesn't know.

### `FORMATS`

What each app can do, as `{ name, file, vars, remote, cwd, off }`. Handy for building a picker.

## How it works

```mermaid
flowchart LR
    A[Settings from any app] --> B[Read JSON or TOML]
    B --> C[Every server in one shape]
    C --> D[Variables rewritten]
    D --> E[mcp-remote where needed]
    E --> F[The target app's shape]
    C -.-> W[Warnings]
    D -.-> W
    E -.-> W
```

1. **Read.** Text that looks like TOML goes to a small TOML reader (`src/toml.js`). Anything else is JSON, after comments and trailing commas are taken out and missing outer braces are put back. The servers are found under `mcpServers`, `servers`, `context_servers`, `mcp.servers` or `mcp_servers`, or the text is one server on its own.
2. **One shape.** Each server becomes `{ name, type, command, args, env, cwd, url, headers, disabled }`. The type comes from a `type` or `transport` field, from `httpUrl`, or from an address ending in `/sse`. Codex's `bearer_token_env_var`, `env_http_headers` and `env_vars` turn back into ordinary headers and variables.
3. **Variables.** Every `${env:NAME}` and `{env:NAME}` becomes `${NAME}` (`src/vars.js`). VS Code's `${input:id}` prompts have no match anywhere else, so they become environment variables, with a warning. Editor variables like `${workspaceFolder}` are left alone.
4. **Write.** For each server, in order: leave it out if it's turned off and the app can't hold that; write its variables the app's way; run it through mcp-remote if the app can't reach it; drop `cwd` if the app has no setting for it. Then it's shaped and wrapped the app's way (`src/formats.js`). JSON comes out the way people write it, with short lists on one line.

## What's in the repo

| File | What it does |
| --- | --- |
| `src/index.js` | `parse()`, `write()` and `convert()`: the forgiving reader and the one shape every server goes through |
| `src/formats.js` | What each app can do, and how to write for it, mcp-remote and Codex's TOML included |
| `src/vars.js` | Environment variable references, read and written each app's way |
| `src/toml.js` | Reads and writes the part of TOML that Codex settings use |
| `index.d.ts` | TypeScript types for all of it |
| `examples/convert.js` | Converts a settings file from the command line |
| `tests/convert.test.js` | Every app's shape in and out, variables, bridging, warnings and round trips |

## Development

```sh
npm test
```

Runs Node's own test runner. One test converts the same settings to every app and reads them back, to check nothing an app can hold is lost on the way.

## Related

- [gguf-peek](https://github.com/Kettle-AI/gguf-peek) reads a GGUF model's header without loading it.
- [llama-server-node](https://github.com/Kettle-AI/llama-server-node) starts llama.cpp's server from Node.js.

## Licence

MIT. Made for [Kettle](https://github.com/Kettle-AI), local AI made easy.
