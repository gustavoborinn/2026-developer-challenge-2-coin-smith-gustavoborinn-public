/**
 * cli.ts — Interface de linha de comando para o builder.
 *
 * Uso: node dist/cli.js <fixture_path>
 *
 * Lê o fixture JSON, chama build(), escreve resultado em out/<basename>.json.
 * Logs vão para stderr — stdout permanece limpo.
 * Exit 0 em sucesso (ok=true), exit 1 em erro (ok=false ou exceção).
 */

import fs from 'node:fs'
import path from 'node:path'
import { build } from './builder.js'

const fixturePath = process.argv[2]

if (!fixturePath) {
  console.error('Usage: node dist/cli.js <fixture_path>')
  process.exit(1)
}

let raw: unknown
try {
  const content = fs.readFileSync(fixturePath, 'utf-8')
  raw = JSON.parse(content)
} catch (e: any) {
  console.error(`Error reading fixture: ${e.message}`)
  process.exit(1)
}

const result = build(raw)

// Escrever resultado em out/<basename_sem_extensao>.json
const basename = path.basename(fixturePath, '.json')
fs.mkdirSync('out', { recursive: true })
const outPath = path.join('out', `${basename}.json`)
fs.writeFileSync(outPath, JSON.stringify(result, null, 2))

if (result.ok) {
  console.error(`✓ ${basename}: ok — fee=${result.fee_sats} sats, vbytes=${result.vbytes}`)
  process.exit(0)
} else {
  console.error(`✗ ${basename}: error — ${result.error.code}: ${result.error.message}`)
  process.exit(1)
}
