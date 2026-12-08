// Converts a settings file for another app:  node examples/convert.js claude_desktop_config.json vscode
import { readFile } from 'node:fs/promises'
import { FORMATS, convert } from '../src/index.js'

const [file, to] = process.argv.slice(2)
if (!file || !(to in FORMATS)) {
  console.error(`Usage: node examples/convert.js <settings file> <${Object.keys(FORMATS).join(' | ')}>`)
  process.exit(1)
}

const { text, warnings } = convert(await readFile(file, 'utf8'), { to })
process.stdout.write(text)
for (const w of warnings) console.error(`\n  ${w}`)
if (warnings.length) console.error()
