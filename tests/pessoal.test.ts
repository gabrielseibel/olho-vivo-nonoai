// Folha de pagamento: limpeza de nomes, setores, vínculos, FG e Câmara.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { funcaoCidada, paraPessoal, rubricaFg, setorDaLotacao, titulo, vinculoDo } from '../ingest/pessoal';

test('setor e lotação legíveis', () => {
  assert.deepEqual(setorDaLotacao('SECRETARIA MUNICIPAL DE EDUCAÇÃO, CULTURA E TURISMO/Servidores Educ. Infantil - Creche - FUNDEB'),
    { setor: 'Educação, Cultura e Turismo', lotacao: 'Servidores Educ. Infantil - Creche - FUNDEB' });
  assert.equal(setorDaLotacao('SECRETARIA  MUNICIPAL DE SAÚDE/Enfermagem').setor, 'Saúde');
  assert.equal(setorDaLotacao('PODER LEGISLATIVO/Câmara Municipal de Vereadores').setor, 'Poder Legislativo');
});

test('vínculo a partir do regime do portal', () => {
  assert.equal(vinculoDo('Efetivo'), 'concursado');
  assert.equal(vinculoDo('Contrato Temporário'), 'contratado');
  assert.equal(vinculoDo('Cargo em Comissão'), 'cc');
  assert.equal(vinculoDo('Agente Político'), 'politico');
  assert.equal(vinculoDo('Sem Enquadramento'), 'outro');
});

test('rubricas de FG e gratificação', () => {
  assert.equal(rubricaFg('Função Gratificada - FG6'), 'FG6');
  assert.equal(rubricaFg('Função Gratif.-Coordenador Pedagógico Es'), 'FG: Coordenador Pedagógico');
  assert.equal(rubricaFg('Gratificação-Junta Alistamento Militar'), 'Gratificação: Junta Alistamento Militar');
  assert.equal(rubricaFg('Direção de Escola'), 'Direção de Escola');
});

test('função e nome em linguagem simples', () => {
  assert.equal(funcaoCidada('CC4 - Assessor Jurídico Câmara Municipal'), 'Assessor Jurídico');
  assert.equal(funcaoCidada('Vereadores'), 'Vereador');
  assert.equal(titulo('ELIEZER VAGNER ZANATTA DOS SANTOS'), 'Eliezer Vagner Zanatta dos Santos');
});

const pessoa = (nome: string, bruto: number, regime = 'Efetivo', funcao = 'Professor') =>
  ({ nome, funcao, lotacao: 'SECRETARIA MUNICIPAL DE EDUCAÇÃO/Escola', regime, admissao: '01/02/2010', rescisao: '', bruto, partes: { salario: bruto }, fg: [] });

test('ranking por pessoa soma os dois vínculos e a Câmara tem ids próprios', () => {
  const p = paraPessoal({
    referencia: '2026-11', coletadoEm: '2026-12-14T00:00:00+00:00', fonte: 'x',
    pessoas: [pessoa('Ana', 3000), pessoa('Bruno', 5000), pessoa('Ana', 2500, 'Contrato Temporário')],
    fora: { aposentadosPensionistas: { n: 0, total: 0 }, estagiariosAprendizes: { n: 0, total: 0 } },
    camara: { referencia: '2026-11', pessoas: [pessoa('Carla', 4418.24, 'Agente Político', 'Vereadores')], fora: { aposentadosPensionistas: { n: 0, total: 0 }, estagiariosAprendizes: { n: 0, total: 0 } } },
  });
  assert.deepEqual(p.servidores.map((s) => [s.posicao, s.nome, s.total]), [[1, 'Ana', 5500], [2, 'Bruno', 5000]]);
  assert.equal(p.servidores[0].vinculos.length, 2);
  assert.equal(p.servidores[0].vinculos[0].admissao, '2010-02-01');
  assert.equal(p.camara?.servidores[0].id, 10001);
  assert.equal(p.camara?.servidores[0].vinculos[0].funcao, 'Vereador');
});
