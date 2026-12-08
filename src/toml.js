// The part of TOML that Codex's MCP settings use: tables, dotted and quoted keys, strings, numbers, booleans,
// arrays and inline tables.

/** @param {string} text */
export function parseToml(text) {
  const root = {}
  let table = root
  const lines = text.replace(/^﻿/, '').split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    let line = stripComment(lines[i]).trim()
    if (!line) continue
    if (line.startsWith('[')) {
      const inner = line.startsWith('[[') ? line.slice(2, line.lastIndexOf(']]')) : line.slice(1, line.lastIndexOf(']'))
      table = root
      for (const k of keys(inner)) table = table[k] ??= {}
      continue
    }
    const eq = outside(line, '=')
    if (eq === -1) throw new SyntaxError(`Line ${i + 1} isn't a key = value pair`)
    let raw = line.slice(eq + 1).trim()
    while (!balanced(raw) && i + 1 < lines.length) raw += ' ' + stripComment(lines[++i]).trim()
    const path = keys(line.slice(0, eq))
    let t = table
    for (const k of path.slice(0, -1)) t = t[k] ??= {}
    t[path.at(-1)] = new Reader(raw).value()
  }
  return root
}

class Reader {
  constructor(s) {
    this.s = s
    this.i = 0
  }

  space() {
    while (/[\s,]/.test(this.s[this.i] ?? '')) this.i++
  }

  value() {
    this.space()
    const c = this.s[this.i]
    if (c === '"' || c === "'") return this.string()
    if (c === '[') {
      this.i++
      const list = []
      for (this.space(); this.s[this.i] !== ']'; this.space()) {
        if (this.i >= this.s.length) throw new SyntaxError('An array is missing its ]')
        list.push(this.value())
      }
      this.i++
      return list
    }
    if (c === '{') {
      this.i++
      const obj = {}
      for (this.space(); this.s[this.i] !== '}'; this.space()) {
        if (this.i >= this.s.length) throw new SyntaxError('An inline table is missing its }')
        const eq = outside(this.s, '=', this.i)
        if (eq === -1) throw new SyntaxError('An inline table has a key with no value')
        const path = keys(this.s.slice(this.i, eq))
        this.i = eq + 1
        let t = obj
        for (const k of path.slice(0, -1)) t = t[k] ??= {}
        t[path.at(-1)] = this.value()
      }
      this.i++
      return obj
    }
    const word = /^[^\s,\]}]+/.exec(this.s.slice(this.i))?.[0] ?? ''
    this.i += word.length
    if (word === 'true' || word === 'false') return word === 'true'
    const n = Number(word.replace(/_/g, ''))
    if (word && !Number.isNaN(n)) return n
    throw new SyntaxError(`Can't read the value ${word || this.s.slice(this.i, this.i + 12)}`)
  }

  string() {
    const q = this.s[this.i++]
    let out = ''
    while (this.s[this.i] !== q) {
      if (this.i >= this.s.length) throw new SyntaxError('A string is missing its closing quote')
      const c = this.s[this.i++]
      if (q === "'" || c !== '\\') {
        out += c
        continue
      }
      const e = this.s[this.i++]
      if (e === 'u' || e === 'U') {
        const len = e === 'u' ? 4 : 8
        out += String.fromCodePoint(parseInt(this.s.slice(this.i, this.i + len), 16))
        this.i += len
      } else out += { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', '"': '"', '\\': '\\' }[e] ?? e
    }
    this.i++
    return out
  }
}

/** Splits a.b."c d" into its keys. */
function keys(text) {
  const out = []
  const r = new Reader(text.trim())
  while (r.i < r.s.length) {
    while (r.s[r.i] === ' ' || r.s[r.i] === '.') r.i++
    if (r.s[r.i] === '"' || r.s[r.i] === "'") out.push(r.string())
    else {
      const word = /^[A-Za-z0-9_-]+/.exec(r.s.slice(r.i))?.[0]
      if (!word) break
      out.push(word)
      r.i += word.length
    }
  }
  return out
}

/** Where `ch` first appears outside quotes, or -1. */
function outside(s, ch, from = 0) {
  let q = ''
  for (let i = from; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '\\' && q === '"') i++
      else if (c === q) q = ''
    } else if (c === '"' || c === "'") q = c
    else if (c === ch) return i
  }
  return -1
}

function stripComment(line) {
  const hash = outside(line, '#')
  return hash === -1 ? line : line.slice(0, hash)
}

function balanced(s) {
  let depth = 0
  let q = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '\\' && q === '"') i++
      else if (c === q) q = ''
    } else if (c === '"' || c === "'") q = c
    else if (c === '[' || c === '{') depth++
    else if (c === ']' || c === '}') depth--
  }
  return depth <= 0
}

export const tomlKey = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k))

export function tomlValue(v) {
  if (Array.isArray(v)) return `[${v.map(tomlValue).join(', ')}]`
  if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${tomlKey(k)} = ${tomlValue(x)}`).join(', ')} }`
  return typeof v === 'string' ? JSON.stringify(v) : String(v)
}
