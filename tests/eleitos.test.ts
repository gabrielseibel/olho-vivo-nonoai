import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerEleitos } from '../ingest/eleitos';

test('eleitos: mostra a eleição cujo mandato inclui o ano', () => {
  const dir = mkdtempSync(join(tmpdir(), 'eleitos-'));
  const base = { fonte: 'TSE', prefeitos: [], vereadores: [], vereadoresPorPartido: [], candidatosVereador: 0 };
  writeFileSync(join(dir, '2020.json'), JSON.stringify({ ...base, ano: 2020 }));
  writeFileSync(join(dir, '2024.json'), JSON.stringify({ ...base, ano: 2024 }));
  assert.equal(lerEleitos(2024, dir)?.ano, 2020); // em 2024 ainda governa quem foi eleito em 2020
  assert.equal(lerEleitos(2025, dir)?.ano, 2024);
  assert.deepEqual(lerEleitos(2028, dir)?.mandato, [2025, 2028]);
  assert.equal(lerEleitos(2029, dir), null);
  assert.equal(lerEleitos(2026, join(dir, 'nada')), null);
});

test('eleitos: arquivo real tem prefeito eleito, vice e vereadores, sem dados pessoais', async () => {
  const e = lerEleitos(2026)!;
  assert.ok(e, 'falta ingest/cache/eleitos/2024.json');
  const pref = e.prefeitos.filter((p) => p.eleito);
  assert.equal(pref.length, 1);
  assert.ok(pref[0].vice?.nome);
  assert.ok(e.vereadores.length >= 9 && e.vereadores.every((v) => v.eleito));
  const texto = JSON.stringify(e);
  assert.doesNotMatch(texto, /CPF|TITULO|EMAIL|NASCIMENTO/i);
});
