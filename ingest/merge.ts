// Junta as fontes num modelo único:
//   sys523 (valor, credor, descrição) + TCE-RS (data, secretaria, liquidação, pagamento)
//   + BrasilAPI (nome e data de abertura do CNPJ).
// Sem o TCE-RS, as datas são estimadas pela numeração (ingest/estimate.ts) e marcadas como aproximadas.

import type {
  Bundle, CnpjInfo, Contrato, ContratoRaw, Diaria, DiariaRaw, Empenho, Fornecedor, Item, Licitacao,
  Sys523Empenho, Sys523Licitacao, TceEmpenho,
} from './types';
import type { Qualidade, TipoCredor } from '../lib/types';
import { categorizar, itemComparavel } from './categorize';
import { ancorasDeTexto, estimarDatas, ligarLicitacoes } from './estimate';
import {
  centavos, formatarDocumento, hashCurto, limparDescricao, nomeEmpresa, ocultarPacientes, onlyDigits, parseData, parseNumero, semAcento,
} from './normalize';
import { detectarAlertas } from './rules';

const ORGAO_PUBLICO = /\b(munic[ií]pio|prefeitura|c[aâ]mara (municipal|de vereadores)|fundo municipal|estado do|cons[oó]rcio (p[uú]blico|intermunicipal)|instituto de previd|instituto nacional do seguro social|inss|receita federal|secretaria da fazenda|caixa econ[oô]mica federal|banco do brasil)\b/i;
const SEM_LICITACAO = /dispensa|inexig|chamada p[uú]blica|credenciamento/i;
// CNPJs públicos conhecidos (nome usado quando o cadastro de CNPJ não estiver disponível)
const PUBLICOS: Record<string, string> = {
  '29979036000140': 'Instituto Nacional do Seguro Social (INSS)',
};

export interface Fontes {
  ano: number;
  hoje: string;
  sysEmpenhos: Sys523Empenho[];
  sysEmpenhosAnterior?: Sys523Empenho[];
  sysLicitacoes: Sys523Licitacao[];
  tce: TceEmpenho[];
  cnpjs: Map<string, CnpjInfo | null>;
  contratos: ContratoRaw[];
  diarias: DiariaRaw[];
  historicoAnterior: { mes: number; valor: number }[];
  entidades?: number[];            // filtra entidades (ex.: excluir a Câmara)
  municipioCnpj?: string;          // CNPJ da própria prefeitura (credor da folha no sys523)
  fontesDescritas: string[];
}

export function normalizarLicitacao(r: Sys523Licitacao): Licitacao {
  const itens: Item[] = (r.listaItensxLicitacoes ?? []).map((i) => ({
    codigo: i.codigo,
    descricao: limparDescricao(i.descricao),
    descricaoCompleta: i.descricaoCompleta ? limparDescricao(i.descricaoCompleta) : null,
    itemNormalizado: itemComparavel(`${i.descricao} ${i.descricaoCompleta ?? ''}`, i.unidade),
    quantidade: i.quantidade ?? null,
    unidade: i.unidade ?? null,
    // A API traz o valor estimado por item; se a versão trouxer o homologado, ele tem preferência.
    valorUnitario: parseNumero((i as Record<string, unknown>).valorUnitarioHomologado ?? i.valorUnitarioEstimado) || null,
    valorTotal: parseNumero((i as Record<string, unknown>).valorTotalHomologado ?? i.valorTotalEstimado) || null,
  }));
  return {
    key: `${r.entidade}-${r.ano}-${r.numeroLicitacao}`,
    entidade: r.entidade,
    ano: r.ano,
    numero: r.numeroLicitacao,
    modalidade: (r.modalidade ?? 'Não informada').trim(),
    numeroModalidade: r.numeroModalidade ?? null,
    situacao: r.situacao ?? null,
    abertura: parseData(r.abertura),
    homologacao: parseData(r.homologacao),
    prazoInicial: parseData(r.prazoInicial),
    prazoFinal: parseData(r.prazoFinal),
    valorEstimado: r.valorEstimado ?? null,
    valorHomologado: r.valorHomologado ?? null,
    objetivo: r.objetivo ? ocultarPacientes(r.objetivo) : null,
    objetivoLimpo: r.objetivo ? limparDescricao(ocultarPacientes(r.objetivo)) : null,
    semLicitacao: SEM_LICITACAO.test(r.modalidade ?? ''),
    itens,
    raw: r,
  };
}

function tipoDoCredor(doc: string, nome: string, municipioCnpj?: string): TipoCredor {
  if (!doc || doc === municipioCnpj) return 'FOLHA';
  if (doc.length === 11) return 'PF';
  if (PUBLICOS[doc] || ORGAO_PUBLICO.test(nome)) return 'ORGAO';
  return 'PJ';
}

/** Estima meses do ano anterior (para o gráfico comparativo) só com a API, quando não há TCE. */
function mensalAnterior(emps: Sys523Empenho[], lics: Licitacao[], ano: number) {
  if (!emps.length) return [];
  const ligacao = ligarLicitacoes(emps, lics, ano);
  const ancoras = [
    ...[...ligacao.entries()].map(([numero, l]) => ({ numero, dia: Math.round(Date.parse(`${l.homologacao}T12:00:00Z`) / 86400000) })),
    ...ancorasDeTexto(emps, ano),
  ];
  const est = estimarDatas(emps.map((e) => e.numeroEmpenho), ancoras, ano, `${ano}-12-31`);
  if (!est || est.erroMedianoDias > 20) return [];
  const porMes = Array.from({ length: 12 }, (_, i) => ({ mes: i + 1, valor: 0 }));
  for (const e of emps) porMes[Number(est.datas.get(e.numeroEmpenho)!.slice(5, 7)) - 1].valor += e.valor;
  return porMes.map((m) => ({ ...m, valor: centavos(m.valor) }));
}

export function montarBundle(f: Fontes): Bundle {
  const licitacoes = f.sysLicitacoes.map(normalizarLicitacao);
  const licPorNumero = new Map<string, Licitacao>();
  for (const l of licitacoes) licPorNumero.set(`${l.ano}-${l.numero}`, l);

  const doMunicipio = (l: Sys523Empenho[]) => (f.entidades?.length ? l.filter((e) => f.entidades!.includes(e.entidade)) : l);
  const sysEmps = doMunicipio(f.sysEmpenhos);

  const tcePorChave = new Map<string, TceEmpenho>();
  for (const t of f.tce) tcePorChave.set(`${t.ano}-${t.numero}`, t);
  const temTce = f.tce.length > 0;

  // Sem TCE: liga empenhos às licitações (modalidade e data exata) e estima as datas pela numeração.
  const ligacao = temTce ? new Map<number, Licitacao>() : ligarLicitacoes(sysEmps, licitacoes, f.ano);
  const estimativa = temTce ? null : estimarDatas(
    sysEmps.map((e) => e.numeroEmpenho),
    [
      ...[...ligacao.entries()].map(([numero, l]) => ({ numero, dia: Math.round(Date.parse(`${l.homologacao}T12:00:00Z`) / 86400000) })),
      ...ancorasDeTexto(sysEmps, f.ano),
    ],
    f.ano, f.hoje,
  );
  if (!temTce) console.log(`    ${ligacao.size} empenhos ligados a licitações; datas estimadas: 9 em cada 10 testadas a até ${estimativa?.erroP90Dias ?? '?'} dias da real`);

  const fornecedores = new Map<string, Fornecedor>();
  const empenhos: Empenho[] = [];
  let semTce = 0;

  for (const s of sysEmps) {
    const key = `${s.ano}-${s.numeroEmpenho}`;
    let t = tcePorChave.get(key);
    const docApi = onlyDigits(s.cpfCnpj);
    // Proteção contra numeração diferente entre sistemas: só aceita o par se o credor bate.
    if (t && docApi && t.cpfCnpj && onlyDigits(t.cpfCnpj) !== docApi) t = undefined;
    if (temTce && !t) semTce++;

    const info = docApi ? f.cnpjs.get(docApi) : null;
    const nomeBruto = info?.razao_social || t?.credorNome || PUBLICOS[docApi] || '';
    const tipo = tipoDoCredor(docApi, nomeBruto, f.municipioCnpj);
    const doc = tipo === 'FOLHA' ? 'FOLHA' : docApi;
    const credorNome =
      tipo === 'FOLHA' ? 'Servidores municipais (folha e encargos)'
        : nomeBruto && nomeBruto !== 'PESSOA FISICA' ? nomeEmpresa(nomeBruto)
          : tipo === 'PF' ? 'Pessoa física'
            : `Empresa ${formatarDocumento(docApi, 'PJ')}`;

    if (!fornecedores.has(doc)) {
      fornecedores.set(doc, {
        cpfCnpj: doc,
        tipo,
        nome: credorNome,
        nomeFantasia: info?.nome_fantasia ? nomeEmpresa(info.nome_fantasia) : null,
        dataAbertura: parseData(info?.data_inicio_atividade),
        cnae: info?.cnae_fiscal_descricao ?? null,
        municipio: info?.municipio ? nomeEmpresa(info.municipio) : null,
        uf: info?.uf ?? null,
        situacao: info?.descricao_situacao_cadastral ?? null,
      });
    }

    const lic = t?.numeroLicitacao ? licPorNumero.get(`${s.ano}-${t.numeroLicitacao}`) : ligacao.get(s.numeroEmpenho);
    const modalidade = lic?.modalidade ?? t?.modalidade ?? null;
    const aplicaLicitacao = tipo === 'PJ' || tipo === 'PF';
    const descricaoPublica = ocultarPacientes(s.descricao);
    const categoria = tipo === 'FOLHA' || docApi === '29979036000140' ? 'folha' : categorizar(`${descricaoPublica} ${lic?.objetivo ?? ''}`, t?.elemento, t?.secretaria);
    const dataEst = estimativa?.datas.get(s.numeroEmpenho) ?? null;

    empenhos.push({
      key,
      entidade: s.entidade,
      ano: s.ano,
      numero: s.numeroEmpenho,
      dataEmpenho: t?.dataEmpenho ?? dataEst,
      dataAproximada: !t?.dataEmpenho && !!dataEst,
      dataLicitacao: lic?.homologacao ?? null,
      cpfCnpj: doc,
      tipoCredor: tipo,
      credorNome,
      descricaoOriginal: descricaoPublica,
      descricao: limparDescricao(descricaoPublica),
      fonteRecurso: s.fonteRecurso ?? null,
      secretaria: t?.secretaria ? nomeEmpresa(t.secretaria) : null,
      elemento: t?.elemento ?? null,
      categoria,
      modalidade,
      numeroLicitacao: t?.numeroLicitacao ?? lic?.numero ?? null,
      licitacaoKey: lic?.key ?? null,
      semLicitacao: aplicaLicitacao && categoria !== 'diarias' && (lic?.semLicitacao ?? SEM_LICITACAO.test(modalidade ?? '')),
      valorEmpenhado: centavos(parseNumero(s.valor)),
      valorLiquidado: centavos(t?.valorLiquidado ?? 0),
      valorPago: centavos(t?.valorPago ?? 0),
      dataUltimoPagamento: t?.dataUltimoPagamento ?? null,
      origem: t ? ['sys523', 'tce'] : ['sys523'],
      raw: { sys523: s, tce: t },
    });
  }
  if (semTce) console.warn(`  ⚠ ${semTce} empenhos sem correspondência no TCE-RS (ficam sem data/secretaria até a próxima remessa).`);

  const contratos: Contrato[] = f.contratos.map((c) => ({
    key: `${c.ano}-${c.numero}`,
    ano: c.ano,
    numero: c.numero,
    cpfCnpj: onlyDigits(c.cnpj),
    objeto: limparDescricao(c.objeto),
    valorInicial: c.valorInicial,
    dataAssinatura: parseData(c.dataAssinatura),
    licitacaoKey: c.numeroLicitacao ? licPorNumero.get(`${c.ano}-${c.numeroLicitacao}`)?.key ?? null : null,
    aditivos: c.aditivos,
  }));
  for (const c of contratos) {
    if (!fornecedores.has(c.cpfCnpj)) {
      const info = f.cnpjs.get(c.cpfCnpj);
      fornecedores.set(c.cpfCnpj, {
        cpfCnpj: c.cpfCnpj, tipo: 'PJ', nome: nomeEmpresa(info?.razao_social ?? 'Não informado'),
        nomeFantasia: null, dataAbertura: parseData(info?.data_inicio_atividade), cnae: info?.cnae_fiscal_descricao ?? null,
        municipio: info?.municipio ?? null, uf: info?.uf ?? null, situacao: info?.descricao_situacao_cadastral ?? null,
      });
    }
  }

  const diarias: Diaria[] = f.diarias.map((d) => ({
    ...d,
    destino: nomeEmpresa(d.destino),
    secretaria: nomeEmpresa(d.secretaria),
    cargo: nomeEmpresa(d.cargo),
    motivo: ocultarPacientes(d.motivo),
    ano: Number((parseData(d.dataSaida) ?? `${f.ano}`).slice(0, 4)),
    dataSaida: parseData(d.dataSaida)!,
    dataRetorno: parseData(d.dataRetorno),
    chave: hashCurto(semAcento(`${d.dataSaida}|${d.servidor}|${d.destino}|${d.valorTotal}|${d.numeroEmpenho ?? ''}`)),
  }));

  const anterior = doMunicipio(f.sysEmpenhosAnterior ?? []);
  const historicoAnterior = f.historicoAnterior.some((h) => h.valor > 0) ? f.historicoAnterior : mensalAnterior(anterior, licitacoes, f.ano - 1);
  const anteriorTotal = centavos(anterior.reduce((s, e) => s + e.valor, 0) || f.historicoAnterior.reduce((s, h) => s + h.valor, 0));

  const qualidade: Qualidade = {
    datas: temTce ? 'exatas' : 'aproximadas',
    erroMedianoDias: temTce ? 0 : estimativa?.erroMedianoDias ?? null,
    erroP90Dias: temTce ? 0 : estimativa?.erroP90Dias ?? null,
    pagamentos: temTce,
    secretarias: temTce,
    modalidades: temTce ? 'completas' : 'parciais',
    fontes: f.fontesDescritas,
  };

  const listaFornecedores = [...fornecedores.values()];
  const alertas = detectarAlertas({ ano: f.ano, empenhos, fornecedores: listaFornecedores, licitacoes, contratos });

  return {
    ano: f.ano,
    empenhos,
    fornecedores: listaFornecedores,
    licitacoes,
    contratos,
    diarias,
    alertas,
    historicoAnterior,
    anteriorTotal,
    qualidade,
  };
}
