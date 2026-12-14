// TCE-RS — dados abertos do SIAPC (dados.tce.rs.gov.br, portal CKAN).
// Completa o que a API da prefeitura não traz: data do empenho, secretaria,
// elemento de despesa, valores liquidados/pagos e a licitação de origem.
//
// ⚠ LAYOUT A CONFIRMAR: não foi possível abrir o portal do TCE durante a montagem do projeto,
//   então os nomes de colunas abaixo são aliases dos layouts conhecidos do SIAPC.
//   Baixe o CSV de Gaurama uma vez, confira o cabeçalho e, se preciso, acrescente o nome
//   da coluna em ALIASES. O resto do código não muda.

import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { TCE } from '../config';
import { onlyDigits, parseData, parseNumero } from '../normalize';
import type { TceEmpenho } from '../types';

const ALIASES: Record<keyof TceEmpenho | 'orgao', string[]> = {
  ano: ['ANO_EMPENHO', 'ANO', 'EXERCICIO', 'ANO_RECEBIMENTO'],
  numero: ['NR_EMPENHO', 'NUMERO_EMPENHO', 'NUM_EMPENHO', 'NRO_EMPENHO'],
  dataEmpenho: ['DT_EMPENHO', 'DATA_EMPENHO', 'DT_OPERACAO'],
  credorNome: ['NM_CREDOR', 'NOME_CREDOR', 'CREDOR', 'NM_FAVORECIDO'],
  cpfCnpj: ['CNPJ_CPF', 'CGC_CPF_CREDOR', 'CPF_CNPJ', 'NR_CPF_CNPJ_CREDOR', 'CPF_CNPJ_CREDOR'],
  secretaria: ['DS_UNIDADE_ORCAMENTARIA', 'NOME_UNIDADE_ORCAMENTARIA', 'NM_ORGAO_ORCAMENTARIO', 'UNIDADE_ORCAMENTARIA', 'NOME_ORGAO_ORCAMENTARIO'],
  elemento: ['CD_ELEMENTO', 'CD_RUBRICA', 'NATUREZA_DESPESA', 'CD_ELEMENTO_DESPESA'],
  valorEmpenhado: ['VL_EMPENHO', 'VALOR_EMPENHO', 'VL_EMPENHADO'],
  valorLiquidado: ['VL_LIQUIDACAO', 'VALOR_LIQUIDADO', 'VL_LIQUIDADO'],
  valorPago: ['VL_PAGAMENTO', 'VALOR_PAGO', 'VL_PAGO'],
  dataUltimoPagamento: ['DT_PAGAMENTO', 'DT_ULTIMO_PAGAMENTO', 'DATA_PAGAMENTO'],
  modalidade: ['DS_MODALIDADE_LICITACAO', 'MODALIDADE_LICITACAO', 'DS_MODALIDADE', 'NM_MODALIDADE'],
  numeroLicitacao: ['NR_LICITACAO', 'NUMERO_LICITACAO', 'NR_PROCESSO_LICITATORIO'],
  orgao: ['CD_ORGAO', 'CODIGO_ORGAO'],
};

function decodificar(buf: Buffer): string {
  const utf8 = buf.toString('utf8');
  // Arquivos do TCE costumam vir em ISO-8859-1; o caractere de substituição denuncia isso.
  return utf8.includes('�') ? new TextDecoder('latin1').decode(buf) : utf8;
}

export function lerCsvTce(conteudo: Buffer | string, codigoOrgao = TCE.codigoOrgao): TceEmpenho[] {
  const texto = typeof conteudo === 'string' ? conteudo : decodificar(conteudo);
  const primeiraLinha = texto.slice(0, texto.indexOf('\n'));
  const delimiter = (primeiraLinha.match(/;/g)?.length ?? 0) >= (primeiraLinha.match(/,/g)?.length ?? 0) ? ';' : ',';
  const linhas: Record<string, string>[] = parse(texto, { columns: true, delimiter, bom: true, skip_empty_lines: true, relax_column_count: true, trim: true });
  if (!linhas.length) return [];

  const cab = Object.keys(linhas[0]);
  const col = Object.fromEntries(
    Object.entries(ALIASES).map(([campo, nomes]) => [campo, cab.find((c) => nomes.includes(c.toUpperCase().trim()))]),
  ) as Record<keyof typeof ALIASES, string | undefined>;
  const faltando = (['ano', 'numero', 'valorEmpenhado'] as const).filter((c) => !col[c]);
  if (faltando.length) {
    throw new Error(`CSV do TCE sem as colunas ${faltando.join(', ')}. Cabeçalho encontrado: ${cab.join(' | ')}. Acrescente os nomes em ALIASES (ingest/sources/tce-rs.ts).`);
  }
  const v = (l: Record<string, string>, c: keyof typeof ALIASES) => (col[c] ? l[col[c]!] : undefined);

  // O arquivo pode ter uma linha por liquidação/pagamento: agrega por (ano, número).
  const porEmpenho = new Map<string, TceEmpenho>();
  for (const l of linhas) {
    if (col.orgao && codigoOrgao && v(l, 'orgao') && onlyDigits(v(l, 'orgao')) !== onlyDigits(codigoOrgao)) continue;
    const ano = Number(v(l, 'ano'));
    const numero = Number(onlyDigits(v(l, 'numero')));
    if (!ano || !numero) continue;
    const k = `${ano}-${numero}`;
    const atual = porEmpenho.get(k);
    const liq = parseNumero(v(l, 'valorLiquidado'));
    const pag = parseNumero(v(l, 'valorPago'));
    const dtPag = parseData(v(l, 'dataUltimoPagamento'));
    if (atual) {
      atual.valorLiquidado += liq;
      atual.valorPago += pag;
      if (dtPag && (!atual.dataUltimoPagamento || dtPag > atual.dataUltimoPagamento)) atual.dataUltimoPagamento = dtPag;
      continue;
    }
    porEmpenho.set(k, {
      ano,
      numero,
      dataEmpenho: parseData(v(l, 'dataEmpenho')),
      credorNome: v(l, 'credorNome') || null,
      cpfCnpj: onlyDigits(v(l, 'cpfCnpj')) || null,
      secretaria: v(l, 'secretaria') || null,
      elemento: v(l, 'elemento') || null,
      valorEmpenhado: parseNumero(v(l, 'valorEmpenhado')),
      valorLiquidado: liq,
      valorPago: pag,
      dataUltimoPagamento: dtPag,
      modalidade: v(l, 'modalidade') || null,
      numeroLicitacao: Number(onlyDigits(v(l, 'numeroLicitacao'))) || null,
    });
  }
  return [...porEmpenho.values()];
}

/** Baixa o CSV do ano (URL em TCE_EMPENHOS_CSV_URL, com {ano} opcional) ou lê um arquivo local. */
export async function baixarEmpenhosTce(ano: number): Promise<TceEmpenho[]> {
  const fonte = TCE.empenhosCsvUrl.replace('{ano}', String(ano));
  if (!fonte) {
    console.warn('  ⚠ TCE_EMPENHOS_CSV_URL não definido: sem datas, secretarias e pagamentos (só dados da API da prefeitura).');
    return [];
  }
  if (existsSync(fonte)) return lerCsvTce(readFileSync(fonte));
  const res = await fetch(fonte, { signal: AbortSignal.timeout(180000) });
  if (!res.ok) throw new Error(`TCE-RS: HTTP ${res.status} em ${fonte}`);
  if (/zip/.test(res.headers.get('content-type') ?? '') || fonte.endsWith('.zip')) {
    throw new Error('O recurso do TCE veio compactado (.zip). Use a versão .csv do conjunto de dados ou descompacte e aponte para o arquivo local.');
  }
  return lerCsvTce(Buffer.from(await res.arrayBuffer()));
}
