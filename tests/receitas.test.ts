import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classificarReceita, lerReceitas } from '../ingest/receitas';

test('naturezas de receita viram nomes que qualquer pessoa entende', () => {
  assert.equal(classificarReceita('17115111')?.nome, 'FPM (Fundo de Participação dos Municípios)');
  assert.equal(classificarReceita('17215001')?.nome, 'ICMS');
  assert.equal(classificarReceita('17215101')?.nome, 'IPVA');
  assert.equal(classificarReceita('17515001')?.grupo, 'fundeb');
  assert.equal(classificarReceita('11125003')?.nome, 'IPTU'); // dívida ativa do IPTU continua sendo IPTU
  assert.equal(classificarReceita('11145111')?.nome, 'ISS');
  assert.equal(classificarReceita('24149901')?.grupo, 'obras');
  assert.equal(classificarReceita('72155111'), null); // intraorçamentária: não é dinheiro novo
});

test('acumulado no ano: total, valor do mês pela diferença, deduções e grupos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rec-'));
  mkdirSync(dir, { recursive: true });
  const mes = (m: number, nat: Record<string, [number, number]>) =>
    writeFileSync(join(dir, `2026-${String(m).padStart(2, '0')}.json`), JSON.stringify({ ano: 2026, mes: m, acumulado: true, naturezas: nat }));
  mes(1, { '17115111': [1000, 200], '11125001': [300, 0], '72155111': [999, 0] });
  mes(2, { '17115111': [2000, 400], '11125001': [300, 0], '17515001': [500, 0] }); // acumulado de janeiro a fevereiro
  const r = lerReceitas(2026, undefined, dir)!;
  assert.deepEqual(r.meses, [1, 2]);
  assert.equal(r.bruto, 2800);
  assert.equal(r.deducoes, 400);
  assert.equal(r.total, 2400);
  assert.equal(r.grupos[0].id, 'federal');
  assert.equal(r.grupos[0].valor, 2000);
  assert.deepEqual(r.mensal, [{ mes: 1, valor: 1100 }, { mes: 2, valor: 1300 }]);
  assert.equal(lerReceitas(2026, 2, dir)!.total, 1300);
  assert.equal(lerReceitas(2026, 3, dir), null);
  assert.equal(lerReceitas(2026, 1, dir)!.total, 1100);
});
