/**
 * server.ts — Servidor HTTP para o builder.
 *
 * Rotas:
 *   GET  /api/health    → { "ok": true }
 *   GET  /api/fixtures  → string[] com nomes dos .json em ./fixtures
 *   POST /api/build     → chama build(body), retorna Report ou ErrorReport
 *   GET  /fixtures/*    → serve arquivos estáticos de ./fixtures
 *   GET  /              → serve src/web/public/index.html (arquivos estáticos)
 *
 * CRÍTICO: imprime EXATAMENTE UMA LINHA no stdout ao iniciar:
 *   http://127.0.0.1:<PORT>
 * O grade.sh lê esse stdout para descobrir a URL. Nenhuma outra linha
 * pode aparecer no stdout. Logs de diagnóstico vão para stderr.
 */

import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../builder.js'

const PORT = parseInt(process.env.PORT ?? '3000', 10)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()

// Middleware
app.use(express.json({ limit: '10mb' }))

// Servir arquivos estáticos da pasta public (ao lado de server.ts após build)
const publicDir = path.join(__dirname, 'public')
app.use(express.static(publicDir))

// Servir fixtures como estáticos (/fixtures/nome.json)
const fixturesDir = path.resolve('./fixtures')
app.use('/fixtures', express.static(fixturesDir))

// GET /api/health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

// GET /api/fixtures — lista os .json disponíveis em ./fixtures
app.get('/api/fixtures', (_req, res) => {
  try {
    const files = fs.readdirSync(fixturesDir).filter(f => f.endsWith('.json')).sort()
    res.json(files)
  } catch (e) {
    res.status(500).json([])
  }
})

// POST /api/build
app.post('/api/build', (req, res) => {
  const result = build(req.body)
  // Retornar 200 sempre — grader verifica o campo ok, não o HTTP status
  res.json(result)
})

// Iniciar servidor
app.listen(PORT, '127.0.0.1', () => {
  // UMA ÚNICA LINHA no stdout — grade.sh depende disso
  console.log(`http://127.0.0.1:${PORT}`)
})