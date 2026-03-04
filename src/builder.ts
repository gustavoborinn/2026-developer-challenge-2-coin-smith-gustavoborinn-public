/**
 * builder.ts — Orquestrador do pipeline de construção de PSBT.
 *
 * Sem lógica própria — encadeia os módulos na ordem correta e
 * converte qualquer exceção em ErrorReport.
 *
 * Pipeline:
 *   validateFixture
 *     → computeSequence
 *     → selectCoins
 *     → calculateFeeAndChange
 *     → buildOutputs
 *     → buildPsbt
 *     → assertPsbtMagic
 *     → collectWarnings
 *     → assembleReport
 *
 * Tratamento de erros:
 *   StructuredError   → assembleErrorReport (code + message preservados)
 *   qualquer outro    → assembleUnknownErrorReport (INTERNAL_ERROR)
 */

import type { Report, ErrorReport } from './types.js'
import { StructuredError } from './types.js'
import { validateFixture } from './validate.js'
import { computeSequence, classifyLocktime, isRbfSignaling } from './sequence.js'
import { selectCoins } from './coinselect.js'
import { calculateFeeAndChange, buildOutputs } from './feecalc.js'
import { buildPsbt, assertPsbtMagic } from './psbt.js'
import { collectWarnings } from './warnings.js'
import { assembleReport, assembleErrorReport, assembleUnknownErrorReport } from './report.js'

/**
 * Processa um fixture bruto e retorna Report (ok: true) ou ErrorReport (ok: false).
 * Nunca lança — toda exceção é capturada e convertida em ErrorReport.
 */
export function build(raw: unknown): Report | ErrorReport {
  try {
    // ── 1. Validar e normalizar fixture ──────────────────────────────────────
    const fixture = validateFixture(raw)

    // ── 2. Calcular nSequence / nLockTime ────────────────────────────────────
    const { nSequence, nLockTime } = computeSequence(
      fixture.rbf,
      fixture.locktime,
      fixture.current_height,
    )
    const rbfSignaling = isRbfSignaling(nSequence)
    const locktimeType = classifyLocktime(nLockTime)

    // ── 3. Selecionar inputs (greedy largest-first) ──────────────────────────
    const selectedInputs = selectCoins(
      fixture.utxos,
      fixture.payments,
      fixture.fee_rate_sat_vb,
      fixture.change.script_type,
      fixture.policy?.max_inputs,
    )

    // ── 4. Calcular fee e change (two-pass) ──────────────────────────────────
    const feeCalcResult = calculateFeeAndChange(
      selectedInputs,
      fixture.payments,
      fixture.change,
      fixture.fee_rate_sat_vb,
    )

    // ── 5. Montar outputs (payments + change opcional) ───────────────────────
    const outputs = buildOutputs(
      fixture.payments,
      fixture.change,
      feeCalcResult.changeValue,
    )

    // ── 6. Construir PSBT ────────────────────────────────────────────────────
    const psbtBase64 = buildPsbt(
      feeCalcResult.selectedInputs,
      outputs,
      nSequence,
      nLockTime,
      fixture.network,
    )

    // ── 7. Verificar magic bytes (assertion final) ───────────────────────────
    assertPsbtMagic(psbtBase64)

    // ── 8. Coletar warnings ──────────────────────────────────────────────────
    const effectiveFeeRate = feeCalcResult.feeSats / feeCalcResult.vbytes
    const warnings = collectWarnings(
      feeCalcResult.feeSats,
      effectiveFeeRate,
      feeCalcResult.changeValue,
      rbfSignaling,
    )

    // ── 9. Montar relatório final ────────────────────────────────────────────
    return assembleReport({
      network: fixture.network,
      selectedInputs: feeCalcResult.selectedInputs,
      outputs,
      feeSats: feeCalcResult.feeSats,
      vbytes: feeCalcResult.vbytes,
      rbfSignaling,
      nLockTime,
      locktimeType,
      psbtBase64,
      warnings,
    })
  } catch (e) {
    if (e instanceof StructuredError) {
      return assembleErrorReport(e)
    }
    return assembleUnknownErrorReport(e)
  }
}
