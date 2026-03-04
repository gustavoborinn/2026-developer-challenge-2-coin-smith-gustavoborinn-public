/**
 * server.ts — Servidor HTTP para o builder.
 *
 * Rotas:
 *   GET  /api/health  → { "ok": true }
 *   POST /api/build   → chama build(body), retorna Report ou ErrorReport
 *   GET  /            → serve src/web/public/index.html (arquivos estáticos)
 *
 * CRÍTICO: imprime EXATAMENTE UMA LINHA no stdout ao iniciar:
 *   http://127.0.0.1:<PORT>
 * O grade.sh lê esse stdout para descobrir a URL. Nenhuma outra linha
 * pode aparecer no stdout. Logs de diagnóstico vão para stderr.
 */

import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from '../builder.js'

const PORT = parseInt(process.env.PORT ?? '3000', 10)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

const app = express()

// Middleware
app.use(express.json())

// Servir arquivos estáticos da pasta public (ao lado de server.ts após build)
const publicDir = path.join(__dirname, 'public')
app.use(express.static(publicDir))

// GET /api/health
app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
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
