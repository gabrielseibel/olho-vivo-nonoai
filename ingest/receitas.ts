// De onde vem o dinheiro: receitas da prefeitura pela Matriz de Saldos Contábeis entregue ao Tesouro Nacional
// (Siconfi), lidas por scripts/receitas_siconfi.py em ingest/cache/receitas/AAAA-MM.json.
//
// A natureza de receita segue o ementário nacional (igual para todos os municípios), então a mesma tabela de
// nomes serve para todas as cidades. Os nomes vêm do prefixo do código: 1.7.1.1.51 é o FPM, 1.7.2.1.50 é o ICMS…
// Receitas intraorçamentárias (códigos 7 e 8: a prefeitura pagando a si mesma, como a contribuição patronal
// ao fundo de previdência) ficam de fora, porque não é dinheiro novo.

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GrupoReceita, Receitas } from '../lib/types';

export const DIR_RECEITAS = 'ingest/cache/receitas';
const FONTE = 'Tesouro Nacional (Siconfi), Matriz de Saldos Contábeis entregue pela prefeitura';

type Grupo = GrupoReceita['id'];
export const GRUPOS: Record<Grupo, string> = {
  federal: 'Repasses do governo federal',
  estadual: 'Repasses do governo do estado',
  fundeb: 'FUNDEB (fundo da educação)',
  proprios: 'Impostos e taxas da cidade',
  emendas: 'Emendas Pix de deputados e senadores',
  obras: 'Dinheiro para obras e equipamentos',
  previdencia: 'Previdência dos servidores',
  emprestimos: 'Empréstimos',
  outras: 'Rendimentos e outras receitas',
};

/** prefixo da natureza (sem pontos) → grupo, nome e explicação. O primeiro que casar vale. */
const TABELA: [string, Grupo, string, string?][] = [
  ['111250', 'proprios', 'IPTU', 'Imposto sobre casas e terrenos da área urbana.'],
  ['111253', 'proprios', 'ITBI', 'Imposto pago quando um imóvel é vendido.'],
  ['1112', 'proprios', 'Outros impostos sobre imóveis'],
  ['1113', 'proprios', 'Imposto de renda retido', 'Imposto de renda descontado dos salários dos servidores e de pagamentos a fornecedores, que fica com o município.'],
  ['1114', 'proprios', 'ISS', 'Imposto sobre serviços, pago por empresas e profissionais que prestam serviço na cidade.'],
  ['111', 'proprios', 'Outros impostos da cidade'],
  ['112', 'proprios', 'Taxas', 'Taxas de coleta de lixo, alvarás, licenças e fiscalização.'],
  ['113', 'proprios', 'Contribuição de melhoria', 'Cobrada de quem teve o imóvel valorizado por uma obra pública.'],
  ['1241', 'proprios', 'Contribuição de iluminação pública', 'Cobrada na conta de luz para manter a iluminação das ruas.'],
  ['121', 'previdencia', 'Contribuição dos servidores', 'Parte do salário dos servidores que vai para o fundo de previdência do município.'],
  ['12', 'outras', 'Outras contribuições'],
  // emendas parlamentares por transferência especial ("emenda Pix"): naturezas próprias no ementário (1.7.1.9.57 e 2.4.1.9.51);
  // as outras emendas chegam como convênio ou pelos fundos de saúde e educação e ficam nos demais grupos
  ['171957', 'emendas', 'Para despesas do dia a dia', 'Transferência especial: um deputado federal ou senador escolhe a cidade e o dinheiro chega direto, sem convênio. Uso em custeio (manutenção, serviços, material).'],
  ['241951', 'emendas', 'Para obras e equipamentos', 'Transferência especial: um deputado federal ou senador escolhe a cidade e o dinheiro chega direto, sem convênio. Uso em investimento.'],
  ['172954', 'emendas', 'De deputados estaduais, para o dia a dia', 'Transferência especial: um deputado estadual escolhe a cidade e o dinheiro chega direto, sem convênio.'],
  ['242952', 'emendas', 'De deputados estaduais, para obras e equipamentos', 'Transferência especial: um deputado estadual escolhe a cidade e o dinheiro chega direto, sem convênio.'],
  ['1321', 'outras', 'Rendimentos de aplicações', 'Juros do dinheiro guardado em banco.'],
  ['13', 'outras', 'Aluguéis e outras receitas de bens', 'Aluguéis, concessões e uso de bens da prefeitura.'],
  ['14', 'outras', 'Receita agropecuária'],
  ['15', 'outras', 'Receita industrial'],
  ['16', 'outras', 'Serviços prestados pela prefeitura', 'Como água, cemitério, uso de máquinas e exames.'],
  ['171151', 'federal', 'FPM (Fundo de Participação dos Municípios)', 'Parte do imposto de renda e do IPI arrecadados pela União, dividida entre os municípios pelo número de habitantes.'],
  ['171152', 'federal', 'ITR', 'Imposto sobre terras rurais, arrecadado pela União; a parte que fica com o município.'],
  ['1711', 'federal', 'Outros repasses de impostos da União'],
  ['1712', 'federal', 'Compensações e royalties', 'Compensação pelo uso de rios em hidrelétricas, pela extração de minérios e pelo petróleo.'],
  ['1713', 'federal', 'Saúde (SUS)', 'Dinheiro do Ministério da Saúde para postos, equipes e remédios.'],
  ['1714', 'federal', 'Educação (FNDE)', 'Salário-educação, merenda e transporte escolar.'],
  ['171', 'federal', 'Outros programas federais'],
  ['172150', 'estadual', 'ICMS', 'Parte do imposto sobre mercadorias e serviços arrecadado pelo estado; um quarto vai para os municípios.'],
  ['172151', 'estadual', 'IPVA', 'Metade do imposto dos veículos emplacados na cidade.'],
  ['172152', 'estadual', 'IPI-Exportação', 'Parte do IPI das exportações, repassada pelo estado.'],
  ['1721', 'estadual', 'Outros repasses de impostos do estado'],
  ['1723', 'estadual', 'Saúde (governo do estado)', 'Repasses da Secretaria Estadual da Saúde.'],
  ['172', 'estadual', 'Programas e convênios do estado'],
  ['175', 'fundeb', 'FUNDEB', 'Fundo da educação básica: o município entrega 20% de vários repasses e recebe de volta conforme o número de alunos da rede.'],
  ['17', 'outras', 'Outras transferências'],
  ['19', 'outras', 'Multas, ressarcimentos e outras receitas'],
  ['1', 'outras', 'Outras receitas'],
  ['241', 'obras', 'Da União (convênios e outras emendas)', 'Dinheiro do governo federal para obras, máquinas e equipamentos.'],
  ['242', 'obras', 'Do estado (convênios)', 'Dinheiro do governo do estado para obras, máquinas e equipamentos.'],
  ['24', 'obras', 'De outros órgãos'],
  ['21', 'emprestimos', 'Empréstimos', 'Financiamentos de bancos para obras e equipamentos.'],
  ['22', 'outras', 'Venda de bens da prefeitura'],
  ['2', 'outras', 'Outras receitas de capital'],
];

export function classificarReceita(natureza: string): { grupo: Grupo; nome: string; nota?: string } | null {
  const n = String(natureza).replace(/\D/g, '');
  if (!n || n.startsWith('7') || n.startsWith('8') || n.startsWith('9')) return null;
  for (const [p, grupo, nome, nota] of TABELA) if (n.startsWith(p)) return { grupo, nome, nota };
  return null;
}

interface MesArq { ano: number; mes: number; acumulado?: boolean; naturezas: Record<string, [number, number]> }

const r2 = (v: number) => Math.round(v * 100) / 100;

function lerMes(ano: number, mes: number, dir: string): MesArq | null {
  const a = join(dir, `${ano}-${String(mes).padStart(2, '0')}.json`);
  return existsSync(a) ? (JSON.parse(readFileSync(a, 'utf8')) as MesArq) : null;
}

export function mesesComReceita(ano: number, dir = DIR_RECEITAS): number[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .map((n) => new RegExp(`^${ano}-(\\d{2})\\.json$`).exec(n)?.[1])
    .filter((m): m is string => !!m)
    .map(Number)
    .sort((a, b) => a - b);
}

type Mapa = Record<string, [number, number]>;
const VAZIO: Mapa = {};

/** valores de janeiro até o mês (os arquivos guardam o saldo acumulado no ano) */
function acumulado(ano: number, mes: number, dir: string): Mapa | null {
  if (mes === 0) return VAZIO;
  const m = lerMes(ano, mes, dir);
  return m?.acumulado ? m.naturezas : null; // arquivo da versão antiga (valor do mês): ignorado até ser baixado de novo
}

/** o que entrou entre o fim do mês `de` (0 = início do ano) e o fim do mês `ate` */
function diferenca(fim: Mapa, ini: Mapa): Mapa {
  const out: Mapa = {};
  for (const k of new Set([...Object.keys(fim), ...Object.keys(ini)])) {
    const [a, b] = fim[k] ?? [0, 0];
    const [c, d] = ini[k] ?? [0, 0];
    out[k] = [a - c, b - d];
  }
  return out;
}

/** Receitas do ano (de janeiro ao último mês entregue) ou de um mês. null quando não há dados. */
export function lerReceitas(ano: number, mes?: number, dir = DIR_RECEITAS): Receitas | null {
  const disponiveis = mesesComReceita(ano, dir).filter((m) => lerMes(ano, m, dir)?.acumulado);
  if (!disponiveis.length) return null;
  const ult = mes ?? disponiveis[disponiveis.length - 1];
  const fim = acumulado(ano, ult, dir);
  const ini = acumulado(ano, mes ? mes - 1 : 0, dir);
  if (!fim || !ini) return null;
  const naturezas = diferenca(fim, ini);

  const grupos = new Map<Grupo, Map<string, { valor: number; nota?: string }>>();
  let bruto = 0;
  let deducoes = 0;
  for (const [nat, [real, ded]] of Object.entries(naturezas)) {
    const c = classificarReceita(nat);
    if (!c) continue;
    bruto += real;
    deducoes += ded;
    const g = grupos.get(c.grupo) ?? new Map();
    const it = g.get(c.nome) ?? { valor: 0, nota: c.nota };
    it.valor += real;
    g.set(c.nome, it);
    grupos.set(c.grupo, g);
  }
  // mês a mês: diferença entre meses seguidos que estejam no Tesouro
  const mensal: { mes: number; valor: number }[] = [];
  for (const m of disponiveis.filter((x) => x <= ult && (!mes || x === mes))) {
    const a = acumulado(ano, m, dir);
    const b = acumulado(ano, m - 1, dir);
    if (!a || !b) continue;
    let v = 0;
    for (const [nat, [real, ded]] of Object.entries(diferenca(a, b))) if (classificarReceita(nat)) v += real - ded;
    mensal.push({ mes: m, valor: r2(v) });
  }
  const lista: GrupoReceita[] = [...grupos.entries()]
    .map(([id, itens]) => ({
      id,
      nome: GRUPOS[id],
      valor: r2([...itens.values()].reduce((s, i) => s + i.valor, 0)),
      itens: [...itens.entries()]
        .map(([nome, i]) => ({ nome, valor: r2(i.valor), ...(i.nota ? { nota: i.nota } : {}) }))
        .filter((i) => Math.abs(i.valor) >= 0.5)
        .sort((a, b) => b.valor - a.valor),
    }))
    .filter((g) => g.valor > 0.5)
    .sort((a, b) => b.valor - a.valor);
  return {
    ano,
    meses: mes ? [mes] : Array.from({ length: ult }, (_, i) => i + 1),
    bruto: r2(bruto),
    deducoes: r2(deducoes),
    total: r2(bruto - deducoes),
    grupos: lista,
    mensal,
    fonte: FONTE,
  };
}
