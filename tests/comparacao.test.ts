import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compararEntregue } from '../ingest/sources/sinsoft';

const colunas = ['empenho', 'credor', 'dataLiquidacao', 'dataPagamento', 'empenhado', 'liquidado', 'pago'];
function pasta() {
  const dir = mkdtempSync(join(tmpdir(), 'cmp-'));
  for (const a of ['2025', '2026']) mkdirSync(join(dir, a));
  writeFileSync(join(dir, '2025/api.json'), JSON.stringify({ colunas, linhas: [
    [1, 'A', '2025-01-10', null, 100, 100, 0], [2, 'A', '2025-02-10', null, 100, 100, 0], [3, 'A', '2025-02-20', null, 100, 100, 0]] }));
  writeFileSync(join(dir, '2026/api.json'), JSON.stringify({ colunas, linhas: [
    [1, 'A', '2026-01-10', null, 900, 150, 0], [2, 'A', '2026-02-12', null, 90, 90, 0], [3, 'A', '2026-02-18', null, 70, 70, 0]] }));
  writeFileSync(join(dir, '2026/movimento.json'), JSON.stringify({ colunas: [], fornecedores: ['A'], rubricas: {}, projetos: {},
    linhas: [['', '', '', '', 0, 1, '2026-02-15', '1', 900, 0, 0]] }));
  return dir;
}

test('compara só o liquidado, até o mesmo dia nos dois anos', () => {
  const c = compararEntregue(2026, '2026-02-25', pasta())!;
  assert.equal(c.ate, '2026-02-15');
  assert.deepEqual(c.atual.slice(0, 3), [150, 90, 0]);
  assert.deepEqual(c.anterior.slice(0, 3), [100, 100, 0]);
  assert.deepEqual(c.anteriorInteiro.slice(0, 3), [100, 200, 0]);
});

test('ano encerrado: compara os dois anos inteiros', () => {
  const c = compararEntregue(2026, '2027-01-05', pasta())!;
  assert.deepEqual([c.atual[1], c.anterior[1]], [160, 200]);
});

test('sem diferença de fonte, mantém a comparação normal', () => {
  const dir = pasta();
  assert.equal(compararEntregue(2025, '2026-02-25', dir), null);
  writeFileSync(join(dir, '2025/movimento.json'), '{}');
  assert.equal(compararEntregue(2026, '2026-02-25', dir), null);
});
