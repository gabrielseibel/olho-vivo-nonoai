// Limpeza de texto e privacidade: o que sai da API da prefeitura antes de ir para o site.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatarDocumento, limparDescricao, modalidadeCidada, nomeEmpresa, ocultarPacientes } from '../ingest/normalize';

test('descrição: tira o grito das maiúsculas sem estragar palavras, siglas e números', () => {
  assert.equal(limparDescricao('REFORMA DA ESCOLA MUNICIPAL LINHA 5'), 'Reforma da escola municipal Linha 5');
  assert.equal(limparDescricao('PAGAMENTO DE AQUISIÇÃO DE ÓLEO DIESEL S10 PARA A FROTA'), 'Pagamento de aquisição de óleo diesel S10 para a frota');
});

test('nome de empresa em caixa normal', () => {
  assert.equal(nomeEmpresa('GROSSI DIESEL LTDA'), 'Grossi Diesel Ltda');
});

test('modalidade em linguagem simples', () => {
  assert.equal(modalidadeCidada('Dispensa Pequeno Valor'), 'Dispensa por pequeno valor');
  assert.equal(modalidadeCidada('Dispensa Exceto Pequeno Valor'), 'Dispensa de licitação');
  assert.equal(modalidadeCidada('Não se aplica'), null);
});

test('privacidade: nome de paciente some da descrição', () => {
  const t = ocultarPacientes('Diária para levar a paciente Maria Silva para consulta');
  assert.ok(!t.includes('Maria'), t);
  assert.match(t, /\(nome omitido\)/);
});

test('privacidade: CPF mascarado, CNPJ completo', () => {
  assert.equal(formatarDocumento('12345678901', 'PF'), '***.456.789-**');
  assert.equal(formatarDocumento('87613428000198', 'PJ'), '87.613.428/0001-98');
});

test('privacidade: CPF escrito na descrição sai mascarado', () => {
  const t = ocultarPacientes('Bloqueio judicial da paciente Ana Souza CPF (123.456.789-00), processo 50168123420264047117');
  assert.ok(!t.includes('123.456.789-00') && !t.includes('Ana Souza'), t);
  assert.ok(t.includes('***.456.789-**') && t.includes('50168123420264047117'), t);
  assert.equal(ocultarPacientes('Diária CPF: 12345678900'), 'Diária CPF: ***.456.789-**');
  assert.equal(ocultarPacientes('CNPJ 12.345.678/0001-90'), 'CNPJ 12.345.678/0001-90');
});
