// Itens da compra: conferência com o valor do gasto e unidades por extenso.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conciliar, quantidade } from '../lib/itens';

test('itens que somam o valor do gasto ficam como estão', () => {
  const c = { rotulo: 'x', itens: [['A', 2, 'UN', 5, 10], ['B', 1, 'UN', 5, 5]] as never };
  assert.equal(conciliar(c, 15).modo, 'confere');
});

test('corrige quando o sistema gravou o total no campo do preço unitário (gasto 8194/2026)', () => {
  const c = { rotulo: 'x', itens: [['Calendários de Evento', 1000, 'UN', 10400, 10400000]] as never };
  const r = conciliar(c, 10400);
  assert.equal(r.modo, 'calculado');
  assert.equal(r.itens[0][3], 10.4);
  assert.equal(r.itens[0][4], 10400);
});

test('gasto que é só parte da compra', () => {
  const c = { rotulo: 'x', itens: [['A', 10, 'UN', 5, 50]] as never };
  assert.equal(conciliar(c, 20).modo, 'parte');
});

test('unidades por extenso, singular e plural', () => {
  assert.equal(quantidade(1000, 'UN'), '1.000 unidades');
  assert.equal(quantidade(1, 'PC'), '1 peça');
  assert.equal(quantidade(2.5, 'LT'), '2,5 litros');
  assert.equal(quantidade(3, 'XYZ'), '3 XYZ');
});
