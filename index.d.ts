/** One MCP server, the same whichever app it came from. Environment variables are written ${NAME}. */
export interface McpServer {
  name: string
  /** stdio runs a command on this computer. http and sse connect to a server at an address. */
  type: 'stdio' | 'http' | 'sse'
  command?: string
  args?: string[]
  env?: Record<string, string>
  cwd?: string
  url?: string
  headers?: Record<string, string>
  disabled?: boolean
}

export type FormatId =
  | 'claude-desktop'
  | 'claude-code'
  | 'cursor'
  | 'vscode'
  | 'windsurf'
  | 'zed'
  | 'gemini'
  | 'codex'
  | 'opencode'
  | 'lm-studio'
  | 'kettle'

export interface Format {
  name: string
  /** Where the settings usually live. */
  file: string
  /** How it writes environment variables: ${NAME}, ${env:NAME}, {env:NAME}, Codex's own fields, or not at all. */
  vars: 'dollar' | 'env' | 'opencode' | 'codex' | null
  /** The remote transports it connects to itself. Others go through mcp-remote. */
  remote: Array<'http' | 'sse'>
  cwd: boolean
  /** Whether it can keep a server in its settings but turned off. */
  off: boolean
}

export const FORMATS: Readonly<Record<FormatId, Format>>

export interface Parsed {
  servers: McpServer[]
  /** Anything left out or changed on the way in, in plain words. */
  warnings: string[]
}

export interface Written {
  text: string
  /** Anything the target app can't do the same way, in plain words. */
  warnings: string[]
}

export function parse(text: string, options?: { from?: FormatId }): Parsed
export function write(servers: McpServer[], to: FormatId): Written
export function convert(text: string, options: { to: FormatId; from?: FormatId }): Written & { servers: McpServer[] }
