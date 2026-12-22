import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lerContas } from '../ingest/contas';
import { classificarReceita } from '../ingest/receitas';

const A14 = 'RREO-Anexo 14';
const SEM_SIOPE = '/nao/existe';
const S = 'DemonstrativoSimplificadoBalancoOrcamentario';
const SAUDE = 'AplicacaoTotalDasDespesasComAcoesEServicosPublicosDeSaude';
const MDE = 'MinimoAnualDasReceitasDeImpostosNaManutencaoEDesenvolvimentoDoEnsinoDemonstrativoSimplificado';

function arquivo(bimestre: number, extra: unknown[][] = [], pessoal = 41.11) {
  const dir = mkdtempSync(join(tmpdir(), 'contas-'));
  const linhas = [
    [A14, `ReceitasRealizadas${S}`, 'Receitas Realizadas', 'Até o Bimestre', 1000],
    [A14, `DespesasEmpenhadas${S}`, 'Despesas Empenhadas', 'Até o Bimestre', 900],
    [A14, `DespesasLiquidadas${S}`, 'Despesas Liquidadas', 'Até o Bimestre', 800],
    [A14, `DespesasPagas${S}`, 'Despesas Pagas', 'Até o Bimestre', 700],
    [A14, `PrevisaoAtualizada${S}`, 'Previsão Atualizada', 'Até o Bimestre', 1200],
    [A14, SAUDE, 'Saúde', 'Valor Apurado Até o Bimestre', 150],
    [A14, SAUDE, 'Saúde', '% Mínimo a Aplicar no Exercício', 15],
    [A14, SAUDE, 'Saúde', '% Aplicado Até o Bimestre', 14.2],
    [A14, MDE, 'MDE', '% Mínimo a Aplicar no Exercício', 25],
    [A14, MDE, 'MDE', '% Aplicado Até o Bimestre', 26.6],
    ['RREO-Anexo 01', 'Investimentos', 'INVESTIMENTOS', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (f)', 90],
    ['RREO-Anexo 01', 'Investimentos', 'INVESTIMENTOS', 'DESPESAS LIQUIDADAS ATÉ O BIMESTRE (h)', 30],
    ['RREO-Anexo 02', 'RREO2TotalDespesas', 'DESPESAS (EXCETO INTRA-ORÇAMENTÁRIAS) (I)', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (b)', 900],
    ['RREO-Anexo 02', 'RREO2TotalDespesas', 'Saúde', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (b)', 300],
    ['RREO-Anexo 02', 'RREO2TotalDespesas', 'Atenção Básica', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (b)', 300],
    ['RREO-Anexo 02', 'RREO2TotalDespesas', 'Educação', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (b)', 450],
    ['RREO-Anexo 02', 'RREO2TotalDespesas', 'Transporte', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (b)', 150],
    ...extra,
  ];
  const rgf = [
    ['RGF-Anexo 01', 'DespesaComPessoalTotal', 'DTP', 'Valor', 400],
    ['RGF-Anexo 01', 'DespesaComPessoalTotal', 'DTP', '% sobre a RCL Ajustada', pessoal],
    ['RGF-Anexo 01', 'LimiteMaximoDespesaComPessoalTotal', 'Máximo', '% sobre a RCL Ajustada', 54],
    ['RGF-Anexo 01', 'LimitePrudencialDespesaComPessoalTotal', 'Prudencial', '% sobre a RCL Ajustada', 51.3],
    ['RGF-Anexo 01', 'LimiteDeAlertaDespesaComPessoalTotal', 'Alerta', '% sobre a RCL Ajustada', 48.6],
  ];
  writeFileSync(join(dir, '2026.json'), JSON.stringify({
    versao: 1, ano: 2026, baixadoEm: '2026-12-21', fonte: 'x',
    rreo: { tipo: 'RREO', bimestre, linhas },
    rgf: { tipo: 'RGF Simplificado', periodicidade: 'S', periodo: 1, ultimo: 2, linhas: rgf },
  }));
  return dir;
}

test('regras da lei: mínimos de saúde e educação e limite de pessoal, com o período certo', () => {
  const c = lerContas(2026, arquivo(5), SEM_SIOPE)!;
  const saude = c.indicadores.find((i) => i.id === 'saude')!;
  assert.equal(saude.pct, 14.2);
  assert.equal(saude.situacao, 'parcial'); // abaixo do mínimo, mas o ano não fechou
  assert.match(saude.periodo, /janeiro a outubro de 2026/);
  assert.equal(c.indicadores.find((i) => i.id === 'educacao')!.situacao, 'ok');
  const p = c.indicadores.find((i) => i.id === 'pessoal')!;
  assert.equal(p.situacao, 'ok');
  assert.equal(p.periodo, 'nos 12 meses até junho de 2026');
  assert.deepEqual(p.marcas, [48.6, 51.3]);
  assert.deepEqual(c.ausentes, []);
});

test('SIOPE completa a educação quando o RREO vem sem ela', () => {
  const dir = arquivo(6);
  const sem = JSON.parse(readFileSync(join(dir, '2026.json'), 'utf8'));
  sem.rreo.linhas = sem.rreo.linhas.filter((l: unknown[]) => l[1] !== MDE);
  writeFileSync(join(dir, '2026.json'), JSON.stringify(sem));
  const siope = mkdtempSync(join(tmpdir(), 'siope-'));
  writeFileSync(join(siope, '2026.json'), JSON.stringify({ periodo: 6, indicadores: [{ codigo: '1.1', valor: 27.29 }, { codigo: '1.2', valor: 89.03 }, { codigo: '8.2', valor: 1000 }] }));
  const c = lerContas(2026, dir, siope)!;
  const ed = c.indicadores.find((i) => i.id === 'educacao')!;
  assert.equal(ed.pct, 27.29);
  assert.match(ed.periodo, /SIOPE/);
  assert.equal(c.indicadores.at(-1)!.id, 'pessoal'); // pessoal continua por último
  assert.deepEqual(c.ausentes, []);
  assert.deepEqual(lerContas(2026, dir, join(siope, 'nada'))!.ausentes, ['educação']);
});

test('ano fechado: abaixo do mínimo vira "ficou abaixo" e o resultado aparece', () => {
  const c = lerContas(2026, arquivo(6, [], 52), SEM_SIOPE)!;
  assert.equal(c.indicadores.find((i) => i.id === 'saude')!.situacao, 'fora');
  const p = c.indicadores.find((i) => i.id === 'pessoal')!;
  assert.equal(p.situacao, 'atencao');
  assert.match(p.texto, /prudencial/);
  assert.equal(c.orcamento!.resultado, 100);
  assert.equal(lerContas(2026, arquivo(5), SEM_SIOPE)!.orcamento!.resultado, null);
});

test('arrecadado e gasto sem as intraorçamentárias, quando o Anexo 01 traz', () => {
  const c = lerContas(2026, arquivo(6, [
    ['RREO-Anexo 01', 'ReceitasExcetoIntraOrcamentarias', 'RECEITAS (EXCETO INTRA)', 'Até o Bimestre (c)', 880],
    ['RREO-Anexo 01', 'DespesasExcetoIntraOrcamentarias', 'DESPESAS (EXCETO INTRA)', 'DESPESAS EMPENHADAS ATÉ O BIMESTRE (f)', 790],
    ['RREO-Anexo 01', 'DespesasExcetoIntraOrcamentarias', 'DESPESAS (EXCETO INTRA)', 'DESPESAS PAGAS ATÉ O BIMESTRE (j)', 600],
  ]), SEM_SIOPE)!;
  assert.equal(c.orcamento!.arrecadado, 880);
  assert.equal(c.orcamento!.empenhado, 790);
  assert.equal(c.orcamento!.pago, 600);
  assert.equal(c.orcamento!.liquidado, 800); // sem a linha no Anexo 01, vale o Anexo 14
  assert.equal(c.orcamento!.resultado, 90);
});

test('gasto por área: só funções de governo, com nomes do dia a dia, e investimentos', () => {
  const c = lerContas(2026, arquivo(5), SEM_SIOPE)!;
  assert.deepEqual(c.areas.map((a) => a.nome), ['Educação', 'Saúde', 'Estradas e transporte']); // subfunção "Atenção Básica" fica de fora
  assert.equal(c.areas[0].pct, 50);
  assert.equal(c.investimentos!.empenhado, 90);
  assert.equal(c.investimentos!.pct, 10);
  assert.equal(lerContas(2025, arquivo(5), SEM_SIOPE), null);
});

test('emendas Pix têm grupo próprio nas receitas', () => {
  assert.equal(classificarReceita('17195701')?.grupo, 'emendas');
  assert.equal(classificarReceita('24195101')?.grupo, 'emendas');
  assert.equal(classificarReceita('24149901')?.grupo, 'obras');
});
