import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerEmendas, nomeLegivel, tipoEmenda } from '../ingest/emendas';

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'emendas-'));
  const cam = join(dir, 'camara');
  mkdirSync(cam);
  writeFileSync(join(dir, 'emendas.json'), JSON.stringify({
    municipio: 'Vila X', fonte: 'CGU', baixadoEm: '2026-12-22',
    recebimentos: [
      { emenda: 'A', autor: 'FULANO DE TAL', tipo: 'Emenda Individual - Transferências Especiais', mes: '2026-11', favorecido: 'Municipio de X', valor: 100 },
      { emenda: 'B', autor: 'FULANO DE TAL', tipo: 'Emenda Individual - Transferências com Finalidade Definida', mes: '2026-12', favorecido: 'Fundo Municipal de Saude de X', valor: 50 },
      { emenda: 'C', autor: 'COM. DA SAUDE', tipo: 'Emenda de Comissão', mes: '2026-12', favorecido: 'Fundo Municipal de Saude de X', valor: 200 },
      { emenda: 'D', autor: 'BANCADA DE SANTA CATARINA', tipo: 'Emenda de Bancada', mes: '2025-05', favorecido: 'Municipio de X', valor: 70 },
    ],
    emendas: {
      A: { ano: 2026, area: 'Encargos especiais', acao: 'Transferencias especiais', objetos: ['Compra de trator para vila x'] },
      B: { ano: 2025, area: 'Saúde', acao: 'Atenção primária', objetos: [] },
      C: { ano: 2026, area: 'Saúde', acao: 'Custeio', objetos: [] },
    },
  }));
  writeFileSync(join(cam, '2026.json'), JSON.stringify({
    votacoesPlenario: 10,
    parlamentares: { 'FULANO DE TAL': { cargo: 'deputado', id: 1, nome: 'Fulano de Tal', partido: 'XX', uf: 'RS', votou: 8, ultimos: [] } },
  }));
  return { dir, cam };
}

test('emendas: total do ano, por autor, com partido e votações do deputado', () => {
  const { dir, cam } = fixture();
  const e = lerEmendas(2026, undefined, dir, cam)!;
  assert.equal(e.total, 350);
  assert.equal(e.quantidade, 3);
  assert.deepEqual(e.autores.map((a) => a.autor), ['Comissão da Saúde', 'Fulano de Tal']);
  const f = e.autores[1];
  assert.equal(f.rotulo, 'XX-RS, Câmara dos Deputados');
  assert.equal(f.parlamentar?.votou, 8);
  assert.deepEqual(f.itens.map((i) => i.tipo), ['definida', 'pix']); // mais recente primeiro
  assert.equal(f.itens[1].objeto, 'Compra de trator para Vila X');
  assert.equal(f.itens[1].area, ''); // emenda Pix: "Encargos especiais" não aparece
  assert.equal(f.itens[0].objeto, 'Atenção primária'); // sem objeto, vale a ação do orçamento
  assert.equal(e.votacoesPlenario, 10);
  assert.deepEqual(e.porAno, [{ ano: 2025, total: 70 }, { ano: 2026, total: 350 }]);
});

test('emendas: mês e ano sem votações da Câmara', () => {
  const { dir, cam } = fixture();
  const m = lerEmendas(2026, 11, dir, cam)!;
  assert.equal(m.total, 100);
  assert.equal(m.mes, 11);
  const a = lerEmendas(2025, undefined, dir, cam)!;
  assert.equal(a.autores[0].autor, 'Bancada de Santa Catarina');
  assert.match(a.autores[0].rotulo, /bancada/);
  assert.equal(a.votacoesPlenario, null); // 2025 sem arquivo: sem contagem de votações
  assert.equal(lerEmendas(2026, undefined, join(dir, 'nada'), cam), null);
});

test('emendas: nomes e tipos legíveis', () => {
  assert.equal(nomeLegivel('COM. AGRICULTURA E REFORMA AGRARIA'), 'Comissão Agricultura e Reforma Agrária');
  assert.equal(tipoEmenda('Emenda Individual - Transferências Especiais'), 'pix');
  assert.equal(tipoEmenda('Emenda de Relator'), 'relator');
});
