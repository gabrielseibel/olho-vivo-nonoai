// Contas da prefeitura pelos relatórios fiscais entregues ao Tesouro Nacional (Siconfi), lidos por
// scripts/contas_siconfi.py em ingest/cache/contas/AAAA.json:
//  - RREO, Anexo 14 (demonstrativo simplificado): percentuais mínimos de saúde, educação e FUNDEB, e o balanço do ano;
//  - RREO, Anexo 01: investimentos (obras, máquinas e equipamentos);
//  - RREO, Anexo 02: gasto por área (função de governo);
//  - RGF, Anexo 01: gasto com pessoal em relação à receita corrente líquida (limites da Lei de Responsabilidade Fiscal).
// Os códigos das linhas (cod_conta) são os mesmos para todos os municípios.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AreaGasto, Contas, IndicadorConta } from '../lib/types';

export const DIR_CONTAS = 'ingest/cache/contas';
export const DIR_SIOPE = 'ingest/cache/siope';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

type Linha = [string, string, string, string, number];
interface Arquivo {
  ano: number;
  baixadoEm: string;
  fonte: string;
  rreo: { tipo: string; bimestre: number; linhas: Linha[] } | null;
  rgf: { tipo: string; periodicidade: 'Q' | 'S'; periodo: number; ultimo: number; linhas: Linha[] } | null;
}

/** Funções de governo (Portaria MOG 42/1999) com nomes do dia a dia. As subfunções do Anexo 02 ficam de fora. */
const FUNCOES: Record<string, string> = {
  Legislativa: 'Câmara de Vereadores',
  Judiciária: 'Judiciário',
  'Essencial à Justiça': 'Funções essenciais à justiça',
  Administração: 'Administração da prefeitura',
  'Defesa Nacional': 'Defesa nacional',
  'Segurança Pública': 'Segurança e defesa civil',
  'Relações Exteriores': 'Relações exteriores',
  'Assistência Social': 'Assistência social',
  'Previdência Social': 'Aposentadorias e pensões dos servidores',
  Saúde: 'Saúde',
  Trabalho: 'Trabalho e emprego',
  Educação: 'Educação',
  Cultura: 'Cultura',
  'Direitos da Cidadania': 'Direitos da cidadania',
  Urbanismo: 'Ruas, praças e iluminação',
  Habitação: 'Moradia',
  Saneamento: 'Saneamento (água, esgoto e lixo)',
  'Gestão Ambiental': 'Meio ambiente',
  'Ciência e Tecnologia': 'Ciência e tecnologia',
  Agricultura: 'Agricultura',
  'Organização Agrária': 'Organização agrária',
  Indústria: 'Indústria',
  'Comércio e Serviços': 'Comércio e turismo',
  Comunicações: 'Comunicações',
  Energia: 'Energia',
  Transporte: 'Estradas e transporte',
  'Desporto e Lazer': 'Esporte e lazer',
  'Encargos Especiais': 'Dívidas, precatórios e outros encargos',
};

const r2 = (v: number) => Math.round(v * 100) / 100;

function achar(linhas: Linha[], cod: string | ((c: string) => boolean), coluna: (c: string) => boolean, anexo?: string): number | null {
  for (const [a, c, , col, v] of linhas) {
    if (anexo && a !== anexo) continue;
    if (typeof cod === 'string' ? c !== cod : !cod(c)) continue;
    if (coluna(col) && typeof v === 'number') return v;
  }
  return null;
}

const tem = (...partes: string[]) => (col: string) => partes.every((p) => col.toUpperCase().includes(p.toUpperCase()));

/** fim do período do RGF: quadrimestre 1 = abril, semestre 1 = junho… */
function fimRgf(per: 'Q' | 'S', n: number) {
  return per === 'Q' ? n * 4 : n * 6;
}

function minimo(
  id: 'saude' | 'educacao' | 'fundeb',
  linhas: Linha[],
  cod: string,
  nome: string,
  regra: (m: number) => string,
  bimestre: number,
  periodo: string,
): IndicadorConta | null {
  const p = achar(linhas, cod, tem('% Aplicado'));
  if (p === null) return null;
  const ref = achar(linhas, cod, tem('% Mínimo')) ?? { saude: 15, educacao: 25, fundeb: 70 }[id];
  const valor = achar(linhas, cod, tem('Valor Apurado'));
  const fechado = bimestre === 6;
  const ok = p >= ref;
  return {
    id,
    nome,
    regra: regra(ref),
    tipo: 'minimo',
    pct: r2(p),
    referencia: ref,
    valor: valor === null ? null : r2(valor),
    periodo,
    situacao: ok ? 'ok' : fechado ? 'fora' : 'parcial',
    texto: ok
      ? fechado ? 'Cumpriu o mínimo no ano' : 'Acima do mínimo até agora'
      : fechado ? 'Ficou abaixo do mínimo no ano' : 'Abaixo do mínimo até agora; a regra vale para o ano inteiro',
  };
}

/** Educação e FUNDEB declarados ao SIOPE (scripts/siope_fnde.py), para quando o RREO vem sem esses percentuais. */
function doSiope(ano: number, dir: string): IndicadorConta[] {
  const arq = join(dir, `${ano}.json`);
  if (!existsSync(arq)) return [];
  const d = JSON.parse(readFileSync(arq, 'utf8')) as { periodo: number; indicadores: { codigo: string; valor: number }[] };
  const v = (c: string) => d.indicadores.find((i) => i.codigo === c)?.valor ?? null;
  const fechado = d.periodo === 6;
  const periodo = fechado ? `em ${ano}, declarado ao SIOPE (FNDE)` : `até o ${d.periodo}º bimestre de ${ano}, declarado ao SIOPE (FNDE)`;
  const out: IndicadorConta[] = [];
  const ind = (id: 'educacao' | 'fundeb', nome: string, regra: string, pct: number | null, ref: number, valor: number | null) => {
    if (pct === null) return;
    const ok = pct >= ref;
    out.push({
      id, nome, regra, tipo: 'minimo', pct: r2(pct), referencia: ref, valor, periodo,
      situacao: ok ? 'ok' : fechado ? 'fora' : 'parcial',
      texto: ok ? (fechado ? 'Cumpriu o mínimo no ano' : 'Acima do mínimo até agora') : fechado ? 'Ficou abaixo do mínimo no ano' : 'Abaixo do mínimo até agora; a regra vale para o ano inteiro',
    });
  };
  ind('educacao', 'Educação', 'Pelo menos 25% dos impostos', v('1.1'), 25, v('8.2'));
  ind('fundeb', 'Salário dos profissionais da educação', 'Pelo menos 70% do FUNDEB', v('1.2'), 70, null);
  return out;
}

export function lerContas(ano: number, dir = DIR_CONTAS, dirSiope = DIR_SIOPE): Contas | null {
  const arq = join(dir, `${ano}.json`);
  if (!existsSync(arq)) return null;
  const d = JSON.parse(readFileSync(arq, 'utf8')) as Arquivo;
  const indicadores: IndicadorConta[] = [];
  let orcamento: Contas['orcamento'] = null;
  let investimentos: Contas['investimentos'] = null;
  let areas: AreaGasto[] = [];
  let totalAreas = 0;

  const rr = d.rreo;
  if (rr) {
    const L = rr.linhas;
    const mesFim = rr.bimestre * 2;
    const periodo = mesFim === 12 ? `em ${ano}` : `de janeiro a ${MESES[mesFim - 1]} de ${ano}`;
    const a14 = L.filter((l) => l[0] === 'RREO-Anexo 14');
    const ind = [
      minimo('saude', a14, 'AplicacaoTotalDasDespesasComAcoesEServicosPublicosDeSaude', 'Saúde', (m) => `Pelo menos ${m}% dos impostos`, rr.bimestre, periodo),
      minimo('educacao', a14, 'MinimoAnualDasReceitasDeImpostosNaManutencaoEDesenvolvimentoDoEnsinoDemonstrativoSimplificado', 'Educação', (m) => `Pelo menos ${m}% dos impostos`, rr.bimestre, periodo),
      minimo('fundeb', a14, 'MinimoAnualDoFUNDEBNaRemuneracaoDoMagisterioComEducacaoInfantilEnsinoFundamentalEMedioDemonstrativoSimplificado', 'Salário dos profissionais da educação', (m) => `Pelo menos ${m}% do FUNDEB`, rr.bimestre, periodo),
    ].filter((x): x is IndicadorConta => !!x);
    indicadores.push(...ind);

    // Sem as intraorçamentárias (a prefeitura pagando a si mesma, como a contribuição patronal ao fundo de
    // previdência): assim o arrecadado bate com "De onde vem o dinheiro". O Anexo 14 traz o total com elas.
    const sufixo = 'DemonstrativoSimplificadoBalancoOrcamentario';
    const a01 = L.filter((l) => l[0] === 'RREO-Anexo 01');
    const exceto = (col: string) => achar(a01, 'DespesasExcetoIntraOrcamentarias', tem(col, 'ATÉ O BIMESTRE'));
    const arrecadado = achar(a01, 'ReceitasExcetoIntraOrcamentarias', (c) => c.startsWith('Até o Bimestre')) ?? achar(a14, `ReceitasRealizadas${sufixo}`, () => true);
    const empenhado = exceto('EMPENHADAS') ?? achar(a14, `DespesasEmpenhadas${sufixo}`, () => true);
    const liquidado = exceto('LIQUIDADAS') ?? achar(a14, `DespesasLiquidadas${sufixo}`, () => true);
    const pago = exceto('PAGAS') ?? achar(a14, `DespesasPagas${sufixo}`, () => true);
    if (arrecadado !== null && empenhado !== null) {
      // Durante o ano, o RREO calcula o resultado com a despesa liquidada; no fim do ano, com a empenhada.
      // O site mostra a diferença só no ano fechado, com os mesmos números que aparecem na tela.
      orcamento = {
        periodo,
        previsto: r2(achar(a14, `PrevisaoAtualizada${sufixo}`, () => true) ?? 0),
        arrecadado: r2(arrecadado),
        empenhado: r2(empenhado),
        liquidado: r2(liquidado ?? 0),
        pago: r2(pago ?? 0),
        resultado: rr.bimestre === 6 ? r2(arrecadado - empenhado) : null,
        restosAPagar: achar(a14, 'TotalRestosAPagarDemonstrativoSimplificado', tem('Saldo a Pagar')),
      };
    }

    const a02 = L.filter((l) => l[0] === 'RREO-Anexo 02');
    const empenhadas = tem('EMPENHADAS ATÉ O BIMESTRE');
    totalAreas = achar(a02, 'RREO2TotalDespesas', empenhadas) ?? 0; // primeira linha: DESPESAS (EXCETO INTRA-ORÇAMENTÁRIAS)
    const visto = new Set<string>();
    for (const [, , conta, col, v] of a02) {
      const nome = FUNCOES[conta];
      if (!nome || visto.has(conta) || !empenhadas(col) || typeof v !== 'number' || v <= 0) continue;
      visto.add(conta);
      areas.push({ nome, oficial: conta, valor: r2(v), pct: 0 });
    }
    const somaAreas = areas.reduce((s, a) => s + a.valor, 0);
    if (!totalAreas || totalAreas < somaAreas * 0.98) totalAreas = somaAreas;
    areas = areas.map((a) => ({ ...a, pct: r2((100 * a.valor) / (totalAreas || 1)) })).sort((a, b) => b.valor - a.valor);

    const invE = achar(a01, 'Investimentos', tem('EMPENHADAS ATÉ'));
    if (invE !== null) {
      investimentos = {
        periodo,
        empenhado: r2(invE),
        liquidado: r2(achar(a01, 'Investimentos', tem('LIQUIDADAS ATÉ')) ?? 0),
        pct: r2((100 * invE) / (totalAreas || orcamento?.empenhado || 1)),
      };
    }
  }

  const g = d.rgf;
  if (g) {
    const L = g.linhas;
    const p = achar(L, 'DespesaComPessoalTotal', tem('%'));
    if (p !== null) {
      const max = achar(L, 'LimiteMaximoDespesaComPessoalTotal', tem('%')) ?? 54;
      const prud = achar(L, 'LimitePrudencialDespesaComPessoalTotal', tem('%')) ?? r2(max * 0.95);
      const alerta = achar(L, 'LimiteDeAlertaDespesaComPessoalTotal', tem('%')) ?? r2(max * 0.9);
      const mes = fimRgf(g.periodicidade, g.periodo);
      const fmt = (n: number) => String(n).replace('.', ',');
      indicadores.push({
        id: 'pessoal',
        nome: 'Gasto com pessoal',
        regra: `No máximo ${fmt(max)}% da receita corrente líquida`,
        tipo: 'maximo',
        pct: r2(p),
        referencia: max,
        marcas: [alerta, prud],
        valor: achar(L, 'DespesaComPessoalTotal', (c) => !c.includes('%')),
        periodo: `nos 12 meses até ${MESES[mes - 1]} de ${ano}`,
        situacao: p > max ? 'fora' : p > alerta ? 'atencao' : 'ok',
        texto:
          p > max
            ? `Acima do limite máximo de ${fmt(max)}%`
            : p > prud
              ? `Passou do limite prudencial de ${fmt(prud)}%`
              : p > alerta
                ? `Passou do limite de alerta de ${fmt(alerta)}%`
                : 'Dentro do limite',
      });
    }
  }

  // o que faltou no RREO e foi declarado ao SIOPE entra antes do gasto com pessoal
  for (const x of doSiope(ano, dirSiope)) {
    if (!indicadores.some((i) => i.id === x.id)) indicadores.splice(indicadores.findIndex((i) => i.id === 'pessoal') === -1 ? indicadores.length : indicadores.findIndex((i) => i.id === 'pessoal'), 0, x);
  }
  const ausentes = (['saude', 'educacao'] as const).filter((id) => !indicadores.some((i) => i.id === id)).map((id) => (id === 'saude' ? 'saúde' : 'educação'));
  if (!indicadores.length && !orcamento && !areas.length) return null;
  return {
    ano,
    bimestre: rr?.bimestre ?? null,
    indicadores,
    ausentes,
    orcamento,
    investimentos,
    areas,
    totalAreas: r2(totalAreas),
    fonte: 'Tesouro Nacional (Siconfi): relatórios fiscais RREO e RGF entregues pela prefeitura',
    baixadoEm: d.baixadoEm,
  };
}
