// Categorias de gasto, itens comparáveis e tipos de produto das fotos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { categorizar, itemComparavel } from '../ingest/categorize';
import { tipoDoItem } from '../ingest/fotos';

test('combustível não engole peças de veículo', () => {
  assert.equal(categorizar('AQUISIÇÃO DE ÓLEO DIESEL S10'), 'combustivel');
  assert.notEqual(categorizar('FILTRO DE COMBUSTÍVEL PARA RETROESCAVADEIRA'), 'combustivel');
  assert.equal(categorizar('PAGAMENTO DE DIÁRIA A SERVIDOR'), 'diarias');
});

test('comparação de preço só com a unidade certa', () => {
  assert.equal(itemComparavel('Óleo diesel S10', 'LT'), 'oleo-diesel-s10');
  assert.equal(itemComparavel('Gasolina comum', 'LT'), 'gasolina-comum');
  assert.equal(itemComparavel('Óleo 2 tempos', 'LT'), null);
});

test('tipo de produto para a foto ilustrativa', () => {
  const casos: [string, string | null][] = [
    ['Luva sol. 32', 'conexao-pvc'],            // luva de encanamento, não de proteção
    ['Luva nitrilica', 'luva-epi'],
    ['Broca Carbide nº 05', 'odonto'],          // material de dentista, não de furadeira
    ['Broca Videa p/ concreto 8mm', 'broca'],
    ['Meio Fio em Concreto', null],             // não é fio elétrico
    ['Cabo PP 2x2.5', 'cabo-eletrico'],
    ['Kit 4 bolsas de tinta epson', null],      // tinta de impressora, não de parede
    ['Esmalte sintético 3600ml', 'tinta'],
    ['Calendários de Evento', 'calendario'],
    ['Conserto porta com solda', null],         // serviço: sem foto
    ['Parafusadeira', null],
    ['Aluguel de tobogã com escada alta', 'inflavel'],
  ];
  for (const [d, esperado] of casos) assert.equal(tipoDoItem(d), esperado, d);
});
