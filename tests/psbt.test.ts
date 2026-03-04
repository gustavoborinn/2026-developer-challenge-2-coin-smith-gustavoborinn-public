/**
 * tests/psbt.test.ts
 *
 * Testes unitários para src/psbt.ts
 * REQUER: npm install (bitcoinjs-lib + tiny-secp256k1)
 *
 * Cobre:
 *   - Magic bytes 70736274ff
 *   - witnessUtxo presente para p2wpkh, p2tr
 *   - nonWitnessUtxo presente para p2pkh
 *   - redeemScript presente para p2sh-p2wpkh
 *   - nSequence e nLockTime corretos
 *   - Número correto de inputs/outputs
 *   - Outputs usam script_pubkey_hex diretamente
 */

import { describe, it, expect } from 'vitest'
import * as bitcoin from 'bitcoinjs-lib'
import * as ecc from 'tiny-secp256k1'
import { buildPsbt, extractRedeemScript, buildSyntheticPrevTx, assertPsbtMagic } from '../src/psbt.js'
import type { Utxo, OutputEntry } from '../src/types.js'

bitcoin.initEccLib(ecc)

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeUtxo(type: string, index = 0): Utxo {
  const hexByType: Record<string, string> = {
    p2wpkh: '0014' + 'ab'.repeat(20),
    p2tr:    '5120' + 'aa'.repeat(32),
    p2pkh:   '76a914' + 'bb'.repeat(20) + '88ac',
    'p2sh-p2wpkh': 'a914' + 'cc'.repeat(20) + '87',
    p2wsh:   '0020' + 'dd'.repeat(32),
  }
  return {
    txid: index.toString(16).padStart(64, '0'),
    vout: 0,
    value_sats: 100_000,
    script_pubkey_hex: hexByType[type] ?? '0014' + 'ab'.repeat(20),
    script_type: type as any,
    address: '',
  }
}

function makeOutput(type: string, value = 70_000): OutputEntry {
  const hexByType: Record<string, string> = {
    p2wpkh: '0014' + 'cd'.repeat(20),
    p2tr:    '5120' + 'ee'.repeat(32),
    p2pkh:   '76a914' + 'ff'.repeat(20) + '88ac',
    p2sh:    'a914' + 'aa'.repeat(20) + '87',
  }
  return {
    n: 0,
    value_sats: value,
    script_pubkey_hex: hexByType[type] ?? '0014' + 'cd'.repeat(20),
    script_type: type as any,
    address: '',
    is_change: false,
  }
}

function decodePsbt(base64: string): bitcoin.Psbt {
  return bitcoin.Psbt.fromBase64(base64)
}

// ─── Magic bytes ──────────────────────────────────────────────────────────────

describe('buildPsbt — magic bytes', () => {
  it('PSBT base64 decodificado começa com 70736274ff', () => {
    const psbtB64 = buildPsbt(
      [makeUtxo('p2wpkh')],
      [makeOutput('p2wpkh')],
      0xfffffffd, 0, 'mainnet',
    )
    const buf = Buffer.from(psbtB64, 'base64')
    expect(buf.slice(0, 5).toString('hex')).toBe('70736274ff')
  })

  it('assertPsbtMagic não lança para PSBT válido', () => {
    const psbtB64 = buildPsbt(
      [makeUtxo('p2wpkh')],
      [makeOutput('p2wpkh')],
      0xffffffff, 0, 'mainnet',
    )
    expect(() => assertPsbtMagic(psbtB64)).not.toThrow()
  })

  it('assertPsbtMagic lança para base64 inválido', () => {
    expect(() => assertPsbtMagic(Buffer.from('notapsbt').toString('base64'))).toThrow()
  })
})

// ─── Inputs: witnessUtxo para segwit ─────────────────────────────────────────

describe('buildPsbt — p2wpkh input', () => {
  it('input p2wpkh tem witnessUtxo presente', () => {
    const utxo = makeUtxo('p2wpkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2wpkh')], 0xfffffffd, 0, 'mainnet'))
    const input = psbt.data.inputs[0]
    expect(input.witnessUtxo).toBeDefined()
    expect(input.nonWitnessUtxo).toBeUndefined()
    expect(input.witnessUtxo!.value).toBe(100_000)
    expect(input.witnessUtxo!.script.toString('hex')).toBe(utxo.script_pubkey_hex)
  })
})

describe('buildPsbt — p2tr input', () => {
  it('input p2tr tem witnessUtxo presente', () => {
    const utxo = makeUtxo('p2tr')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2wpkh')], 0xfffffffd, 0, 'mainnet'))
    const input = psbt.data.inputs[0]
    expect(input.witnessUtxo).toBeDefined()
    expect(input.witnessUtxo!.value).toBe(100_000)
    expect(input.witnessUtxo!.script.toString('hex')).toBe(utxo.script_pubkey_hex)
  })
})

// ─── Input: nonWitnessUtxo para p2pkh ────────────────────────────────────────

describe('buildPsbt — p2pkh input', () => {
  it('input p2pkh tem nonWitnessUtxo presente', () => {
    const utxo = makeUtxo('p2pkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2pkh')], 0xffffffff, 0, 'mainnet'))
    const input = psbt.data.inputs[0]
    expect(input.nonWitnessUtxo).toBeDefined()
    expect(input.witnessUtxo).toBeUndefined()
  })

  it('nonWitnessUtxo serializa como transação válida', () => {
    const utxo = makeUtxo('p2pkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2pkh')], 0xffffffff, 0, 'mainnet'))
    const nonWitnessBuf = psbt.data.inputs[0].nonWitnessUtxo!
    // Deve deserializar sem erros
    expect(() => bitcoin.Transaction.fromBuffer(nonWitnessBuf)).not.toThrow()
  })

  it('nonWitnessUtxo contém output com valor e script corretos na posição vout', () => {
    const utxo = makeUtxo('p2pkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2pkh')], 0xffffffff, 0, 'mainnet'))
    const prevTx = bitcoin.Transaction.fromBuffer(psbt.data.inputs[0].nonWitnessUtxo!)
    const vout = utxo.vout
    expect(prevTx.outs).toHaveLength(vout + 1)
    expect(prevTx.outs[vout].value).toBe(100_000)
    expect(prevTx.outs[vout].script.toString('hex')).toBe(utxo.script_pubkey_hex)
  })
})

// ─── Input: p2sh-p2wpkh com redeemScript ─────────────────────────────────────

describe('buildPsbt — p2sh-p2wpkh input', () => {
  it('input p2sh-p2wpkh tem witnessUtxo E redeemScript', () => {
    const utxo = makeUtxo('p2sh-p2wpkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2wpkh')], 0xfffffffd, 0, 'mainnet'))
    const input = psbt.data.inputs[0]
    expect(input.witnessUtxo).toBeDefined()
    expect(input.redeemScript).toBeDefined()
    expect(input.witnessUtxo!.value).toBe(100_000)
  })

  it('redeemScript tem 22 bytes (OP_0 OP_DATA_20 <20bytes>)', () => {
    const utxo = makeUtxo('p2sh-p2wpkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2wpkh')], 0xfffffffd, 0, 'mainnet'))
    const redeemScript = psbt.data.inputs[0].redeemScript!
    expect(redeemScript).toHaveLength(22)
    expect(redeemScript[0]).toBe(0x00) // OP_0
    expect(redeemScript[1]).toBe(0x14) // OP_DATA_20 (20 bytes)
  })

  it('witnessUtxo.script é o scriptPubKey externo (p2sh)', () => {
    const utxo = makeUtxo('p2sh-p2wpkh')
    const psbt = decodePsbt(buildPsbt([utxo], [makeOutput('p2wpkh')], 0xfffffffd, 0, 'mainnet'))
    expect(psbt.data.inputs[0].witnessUtxo!.script.toString('hex')).toBe(utxo.script_pubkey_hex)
  })
})

// ─── nSequence e nLockTime ────────────────────────────────────────────────────

describe('buildPsbt — nSequence e nLockTime', () => {
  it('nSequence RBF (0xFFFFFFFD) é aplicado a todos os inputs', () => {
    const inputs = [makeUtxo('p2wpkh', 0), makeUtxo('p2tr', 1)]
    const psbt = decodePsbt(buildPsbt(inputs, [makeOutput('p2wpkh')], 0xfffffffd, 0, 'mainnet'))
    const tx = psbt.txInputs
    expect(tx[0].sequence).toBe(0xfffffffd)
    expect(tx[1].sequence).toBe(0xfffffffd)
  })

  it('nLockTime é aplicado à transação', () => {
    const psbt = decodePsbt(buildPsbt(
      [makeUtxo('p2wpkh')],
      [makeOutput('p2wpkh')],
      0xfffffffd, 850000, 'mainnet',
    ))
    expect(psbt.locktime).toBe(850000)
  })

  it('nSequence final (0xFFFFFFFF) sem RBF', () => {
    const psbt = decodePsbt(buildPsbt(
      [makeUtxo('p2wpkh')],
      [makeOutput('p2wpkh')],
      0xffffffff, 0, 'mainnet',
    ))
    expect(psbt.txInputs[0].sequence).toBe(0xffffffff)
  })
})

// ─── Número de inputs e outputs ───────────────────────────────────────────────

describe('buildPsbt — inputs/outputs corretos', () => {
  it('número de inputs bate com UTXOs passados', () => {
    const inputs = [makeUtxo('p2wpkh', 0), makeUtxo('p2wpkh', 1), makeUtxo('p2tr', 2)]
    const psbt = decodePsbt(buildPsbt(inputs, [makeOutput('p2wpkh')], 0xffffffff, 0, 'mainnet'))
    expect(psbt.txInputs).toHaveLength(3)
  })

  it('número de outputs bate com OutputEntry[] passados', () => {
    const outputs = [makeOutput('p2wpkh', 60_000), makeOutput('p2tr', 5_000)]
    const psbt = decodePsbt(buildPsbt([makeUtxo('p2wpkh')], outputs, 0xffffffff, 0, 'mainnet'))
    expect(psbt.txOutputs).toHaveLength(2)
  })

  it('outputs usam script_pubkey_hex diretamente (não recalculado)', () => {
    const output = makeOutput('p2wpkh')
    const psbt = decodePsbt(buildPsbt([makeUtxo('p2wpkh')], [output], 0xffffffff, 0, 'mainnet'))
    expect(psbt.txOutputs[0].script.toString('hex')).toBe(output.script_pubkey_hex)
    expect(psbt.txOutputs[0].value).toBe(output.value_sats)
  })
})

// ─── Redes ────────────────────────────────────────────────────────────────────

describe('buildPsbt — redes', () => {
  it('mainnet, testnet e regtest constroem PSBTs válidos', () => {
    for (const net of ['mainnet', 'testnet', 'regtest'] as const) {
      expect(() =>
        buildPsbt([makeUtxo('p2wpkh')], [makeOutput('p2wpkh')], 0xffffffff, 0, net),
      ).not.toThrow()
    }
  })
})

// ─── Helpers puros ────────────────────────────────────────────────────────────

describe('extractRedeemScript', () => {
  it('retorna Buffer de 22 bytes', () => {
    const hex = 'a914' + 'cc'.repeat(20) + '87'
    const rs = extractRedeemScript(hex)
    expect(rs).toHaveLength(22)
  })

  it('começa com 0x00 0x14 (OP_0 OP_DATA_20)', () => {
    const rs = extractRedeemScript('a914' + 'cc'.repeat(20) + '87')
    expect(rs[0]).toBe(0x00)
    expect(rs[1]).toBe(0x14)
  })

  it('os 20 bytes do payload são extraídos do hex outer corretamente', () => {
    const hash20 = 'cd'.repeat(20)
    const outerHex = 'a914' + hash20 + '87'
    const rs = extractRedeemScript(outerHex)
    expect(rs.slice(2).toString('hex')).toBe(hash20)
  })
})

describe('buildSyntheticPrevTx', () => {
  it('retorna Buffer que deserializa como Transaction', () => {
    const utxo = makeUtxo('p2pkh')
    const buf = buildSyntheticPrevTx(utxo)
    expect(() => bitcoin.Transaction.fromBuffer(buf)).not.toThrow()
  })

  it('output na posição vout tem value e script corretos', () => {
    const utxo: Utxo = { ...makeUtxo('p2pkh'), vout: 0 }
    const tx = bitcoin.Transaction.fromBuffer(buildSyntheticPrevTx(utxo))
    expect(tx.outs[0].value).toBe(100_000)
    expect(tx.outs[0].script.toString('hex')).toBe(utxo.script_pubkey_hex)
  })

  it('vout=2: cria 3 outputs (0, 1, 2) com o correto na posição 2', () => {
    const utxo: Utxo = { ...makeUtxo('p2pkh'), vout: 2 }
    const tx = bitcoin.Transaction.fromBuffer(buildSyntheticPrevTx(utxo))
    expect(tx.outs).toHaveLength(3)
    expect(tx.outs[2].value).toBe(100_000)
    expect(tx.outs[2].script.toString('hex')).toBe(utxo.script_pubkey_hex)
  })
})
