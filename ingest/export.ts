// Bundle normalizado → Dataset que o frontend lê (data/*.json).
// O mesmo código serve para os dados de exemplo e para o snapshot oficial diário.

import type * as F from '../lib/types';
import type { Bundle, Licitacao } from './types';
import { ITENS_COMPARAVEIS } from './categorize';
import { LINKS, MUNICIPIO, REGRAS, limitesDoAno } from './config';
import { formatarDocumento, modalidadeCidada } from './normalize';
import { mediana } from './rules';
import { mkdirSync, writeFileSync } from 'node:fs';
import { compactar } from '../lib/compacto';
import { creditoDaFoto, fotoDoItem } from './fotos';

const r2 = (n: number) => Math.round(n * 100) / 100;
// mesma regra da aba Radar: peças e manutenção da frota
const FROTA = /pecas|pneus|manutencao (corretiva )?d[aeo]s? (frota|ambulancia|motoniveladora|retroescavadeira|veiculos)|manutencao da frota/;
const r1 = (n: number) => Math.round(n * 10) / 10;
const mesDe = (iso: string) => Number(iso.slice(5, 7));
const rotulo = (l: Licitacao) => `${modalidadeCidada(l.modalidade) ?? l.modalidade} nº ${l.numeroModalidade ?? l.numero}/${l.ano}`;

/** Empenhos do ano com data, do mais recente para o mais antigo (datas estimadas perto da virada ficam no 1º/último dia). */
function empenhosDoAno(b: Bundle) {
  const ano = b.ano;
  const iniAno = `${ano}-01-01`;
  const fimAno = `${ano}-12-31`;
  return b.empenhos.filter((e) => e.ano === ano && e.dataEmpenho)
    .map((e) => (e.dataEmpenho! > fimAno ? { ...e, dataEmpenho: fimAno } : e.dataEmpenho! < iniAno ? { ...e, dataEmpenho: iniAno } : e))
    .sort((a, c) => c.dataEmpenho!.localeCompare(a.dataEmpenho!) || c.numero - a.numero);
}

/** Ids públicos dos fornecedores (maior total do ano primeiro). Os dados de cada mês usam os mesmos ids do ano. */
export function idsDosFornecedores(b: Bundle): Map<string, number> {
  const totais = new Map<string, number>();
  for (const e of empenhosDoAno(b)) if (e.cpfCnpj) totais.set(e.cpfCnpj, (totais.get(e.cpfCnpj) ?? 0) + e.valorEmpenhado);
  return new Map(
    [...b.fornecedores].sort((a, c) => (totais.get(c.cpfCnpj) ?? 0) - (totais.get(a.cpfCnpj) ?? 0) || a.cpfCnpj.localeCompare(c.cpfCnpj))
      .map((f, i) => [f.cpfCnpj, i + 1]),
  );
}

/** Meses do ano que têm gastos (para gravar public/dados/<ano>/<mm>/). */
export function mesesComGastos(b: Bundle): number[] {
  return [...new Set(empenhosDoAno(b).map((e) => mesDe(e.dataEmpenho!)))].sort((a, c) => a - c);
}

/**
 * Bundle → Dataset. Com `mes`, só aquele mês: gastos, empresas, avisos e Radar do mês, comparados com o mesmo
 * mês do ano anterior (inteiro, se o mês já terminou). Os ids de empresas e avisos são os mesmos do ano.
 */
export function paraDataset(b: Bundle, opts: { origem: 'exemplo' | 'oficial'; hoje: string; idsFornecedor?: Map<string, number>; mes?: number }): F.Dataset {
  const ano = b.ano;
  const doMes = opts.mes ?? null;
  const emps = empenhosDoAno(b).filter((e) => !doMes || mesDe(e.dataEmpenho!) === doMes);
  // ano já encerrado: compara o ano inteiro com o ano anterior inteiro (no mês: o mês inteiro, se já terminou)
  const anoFechado = ano < Number(opts.hoje.slice(0, 4));
  const mesFechado = doMes != null && (anoFechado || doMes < Number(opts.hoje.slice(5, 7)));
  const licPorKey = new Map(b.licitacoes.map((l) => [l.key, l]));
  const fornPorDoc = new Map(b.fornecedores.map((f) => [f.cpfCnpj, f]));

  // ---- fornecedores: ids públicos (no banco = fornecedores.id) ----
  const ids = opts.idsFornecedor ?? idsDosFornecedores(b);
  const idDe = (doc: string | null) => (doc ? ids.get(doc) ?? null : null);

  // ---- alertas (no mês: os que tocam gastos do mês; ids iguais aos do ano) ----
  const chavesMes = doMes ? new Set(emps.map((e) => e.key)) : null;
  const alertas: F.Alerta[] = b.alertas.map((a, i) => ({
    id: i + 1,
    regra: a.regra,
    severidade: a.severidade,
    titulo: a.titulo,
    resumo: a.resumo,
    explicacao: a.explicacao,
    valor: a.valorReferencia,
    fornecedorId: idDe(a.cpfCnpj),
    gastoIds: a.empenhoKeys,
    data: a.data,
  })).filter((a) => !chavesMes || (a.gastoIds.length ? a.gastoIds.some((k) => chavesMes.has(k)) : mesDe(a.data) === doMes && a.data.startsWith(String(ano))));
  const alertasPorGasto = new Map<string, number[]>();
  for (const a of alertas) for (const g of a.gastoIds) alertasPorGasto.set(g, [...(alertasPorGasto.get(g) ?? []), a.id]);

  // ---- gastos ----
  const gastos: F.Gasto[] = emps.map((e) => {
    const l = e.licitacaoKey ? licPorKey.get(e.licitacaoKey) : undefined;
    const status: F.StatusGasto = e.valorPago > 0 && e.valorPago >= e.valorEmpenhado ? 'pago' : e.valorLiquidado > 0 ? 'entregue' : 'reservado';
    return {
      id: e.key,
      ano: e.ano,
      numero: e.numero,
      data: e.dataEmpenho!,
      quemRecebeu: e.credorNome,
      documento: formatarDocumento(e.cpfCnpj, e.tipoCredor),
      fornecedorId: e.tipoCredor === 'FOLHA' ? null : idDe(e.cpfCnpj),
      tipoCredor: e.tipoCredor,
      descricao: e.descricao,
      descricaoOriginal: e.descricaoOriginal,
      secretaria: e.secretaria ?? 'Não informada',
      categoria: e.categoria,
      modalidade: modalidadeCidada(e.modalidade),
      semLicitacao: e.semLicitacao,
      licitacao: l ? rotulo(l) : null,
      reservado: e.valorEmpenhado,
      entregue: e.valorLiquidado,
      transferido: e.valorPago,
      status,
      fonteRecurso: e.fonteRecurso ?? '',
      alertas: alertasPorGasto.get(e.key) ?? [],
      compraId: l && l.itens.length ? l.key : null,
    };
  });

  // ---- itens das compras ligadas (produto, quantidade, preço) ----
  const compras: Record<string, F.Compra> = {};
  const fotos: Record<string, F.FotoCredito> = {};
  for (const g of gastos) {
    if (!g.compraId || compras[g.compraId]) continue;
    const l = licPorKey.get(g.compraId)!;
    compras[g.compraId] = {
      rotulo: rotulo(l),
      itens: l.itens.slice(0, 60).map((i) => {
        const foto = fotoDoItem(i.descricao);
        if (foto) fotos[foto] = creditoDaFoto(foto);
        return foto ? [i.descricao, i.quantidade, i.unidade, i.valorUnitario, i.valorTotal, foto] : [i.descricao, i.quantidade, i.unidade, i.valorUnitario, i.valorTotal];
      }),
    };
  }

  // ---- fornecedores (ranking) ----
  const porForn = new Map<string, F.Gasto[]>();
  for (const g of gastos) {
    if (g.tipoCredor === 'FOLHA' || g.categoria === 'diarias') continue;
    const doc = emps.find((e) => e.key === g.id)!.cpfCnpj!;
    porForn.set(doc, [...(porForn.get(doc) ?? []), g]);
  }
  const fornecedores: F.Fornecedor[] = [...porForn.entries()]
    .map(([doc, gs]) => {
      const f = fornPorDoc.get(doc)!;
      const id = idDe(doc)!;
      return {
        id,
        nome: f.nome,
        documento: formatarDocumento(doc, f.tipo),
        tipo: f.tipo,
        abertura: f.dataAbertura,
        atividade: f.cnae,
        cidade: f.municipio ? `${f.municipio}${f.uf ? `/${f.uf}` : ''}` : null,
        total: r2(gs.reduce((s, g) => s + g.reservado, 0)),
        transferido: r2(gs.reduce((s, g) => s + g.transferido, 0)),
        qtd: gs.length,
        semLicitacao: r2(gs.filter((g) => g.semLicitacao).reduce((s, g) => s + g.reservado, 0)),
        primeira: gs.map((g) => g.data).sort()[0],
        ultima: gs.map((g) => g.data).sort().pop()!,
        categorias: [...new Set(gs.map((g) => g.categoria))],
        posicao: 0,
        alertas: alertas.filter((a) => a.fornecedorId === id).map((a) => a.id),
      };
    })
    .sort((a, c) => c.total - a.total)
    .map((f, i) => ({ ...f, posicao: i + 1 }));

  // ---- resumo ----
  const total = gastos.reduce((s, g) => s + g.reservado, 0);
  const ultimoGasto = gastos[0]?.data ?? (doMes ? `${ano}-${String(doMes).padStart(2, '0')}-01` : opts.hoje);
  const mesAtual = doMes ?? (anoFechado ? 12 : mesDe(ultimoGasto));
  const diaAtual = doMes ? (mesFechado ? 31 : Number(ultimoGasto.slice(8, 10))) : anoFechado ? 31 : Number(ultimoGasto.slice(8, 10));
  const porMesAtual = Array.from({ length: 12 }, (_, i) => gastos.filter((g) => mesDe(g.data) === i + 1).reduce((s, g) => s + g.reservado, 0));
  const anterior = b.historicoAnterior;
  const antMes = (m: number) => anterior.find((h) => h.mes === m)?.valor ?? 0;
  // mesmo período do ano anterior: meses fechados + fração do mês corrente
  const diasNoMes = new Date(ano, mesAtual, 0).getDate();
  const fracao = Math.min(1, diaAtual / diasNoMes);
  const mesmoPeriodo = doMes ? antMes(doMes) * fracao
    : Array.from({ length: mesAtual - 1 }, (_, i) => antMes(i + 1)).reduce((a, c) => a + c, 0) + antMes(mesAtual) * fracao;
  // fontes diferentes nos dois anos: compara só o que já foi entregue, até o mesmo dia
  const ce = b.comparacaoEntregue ?? null;
  const mesCorte = ce ? mesDe(ce.ate) : 0;
  const somaCe = (v: number[]) => (doMes ? v[doMes - 1] : v.reduce((a, c) => a + c, 0));
  const mesCe = doMes ?? mesCorte;
  const cats = new Map<F.Categoria, { valor: number; qtd: number }>();
  for (const g of gastos) {
    const c = cats.get(g.categoria) ?? { valor: 0, qtd: 0 };
    c.valor += g.reservado;
    c.qtd++;
    cats.set(g.categoria, c);
  }
  const semLic = gastos.filter((g) => g.semLicitacao);
  const semLicValor = semLic.reduce((s, g) => s + g.reservado, 0);
  const comprasLicitaveis = gastos.filter((g) => g.tipoCredor === 'PJ' || g.tipoCredor === 'PF').filter((g) => g.categoria !== 'diarias');
  const resumo: F.Resumo = {
    ano,
    atualizadoEm: opts.hoje,
    ultimoGasto,
    populacao: MUNICIPIO.populacao,
    total: r2(total),
    entregue: r2(gastos.reduce((s, g) => s + g.entregue, 0)),
    transferido: r2(gastos.reduce((s, g) => s + g.transferido, 0)),
    qtd: gastos.length,
    porHabitante: r2(total / MUNICIPIO.populacao),
    anterior: ce ? {
      ano: ano - 1,
      mesmoPeriodo: r2(somaCe(ce.anterior)),
      variacaoPct: somaCe(ce.anterior) ? r1((100 * (somaCe(ce.atual) - somaCe(ce.anterior))) / somaCe(ce.anterior)) : 0,
      total: r2(somaCe(ce.anteriorInteiro)),
      mensal: true,
      base: 'entregue',
      atual: r2(somaCe(ce.atual)),
      ate: ce.ate,
    } : {
      ano: ano - 1,
      mesmoPeriodo: r2(mesmoPeriodo),
      variacaoPct: mesmoPeriodo ? r1((100 * (total - mesmoPeriodo)) / mesmoPeriodo) : 0,
      total: r2(doMes ? antMes(doMes) : b.anteriorTotal || anterior.reduce((s, h) => s + h.valor, 0)),
      mensal: anterior.some((h) => h.valor > 0),
    },
    mes: ce ? { mes: mesCe, total: ce.atual[mesCe - 1], anteriorMesmoMes: ce.anterior[mesCe - 1] } : { mes: mesAtual, total: r2(porMesAtual[mesAtual - 1]), anteriorMesmoMes: r2(antMes(mesAtual) * fracao) },
    porMes: ce ? ce.atual.map((v, i) => ({ mes: i + 1, atual: v, anterior: ce.anteriorInteiro[i] })).filter((m) => (doMes ? m.mes === doMes : m.mes <= mesCorte)) : porMesAtual.map((v, i) => ({ mes: i + 1, atual: r2(v), anterior: r2(antMes(i + 1)) })).filter((m) => (doMes ? m.mes === doMes : m.mes <= mesAtual)),
    porCategoria: [...cats.entries()]
      .map(([categoria, c]) => ({ categoria, valor: r2(c.valor), qtd: c.qtd, pct: r1((100 * c.valor) / total) }))
      .sort((a, c) => c.valor - a.valor),
    ...(doMes ? { periodo: { mes: doMes, fechado: mesFechado } } : {}),
    semLicitacao: {
      valor: r2(semLicValor),
      qtd: semLic.length,
      pct: r1((100 * semLicValor) / Math.max(1, comprasLicitaveis.reduce((s, g) => s + g.reservado, 0))),
    },
  };

  // ---- radar: diárias ----
  const diarias = b.diarias.filter((d) => d.ano === ano && (!doMes || mesDe(d.dataSaida) === doMes)).sort((a, c) => c.dataSaida.localeCompare(a.dataSaida));
  const agrupa = <K extends string>(lista: typeof diarias, k: (d: (typeof diarias)[number]) => K) => {
    const m = new Map<K, { valor: number; qtd: number }>();
    for (const d of lista) {
      const x = m.get(k(d)) ?? { valor: 0, qtd: 0 };
      x.valor += d.valorTotal;
      x.qtd++;
      m.set(k(d), x);
    }
    return [...m.entries()].map(([key, v]) => ({ key, valor: r2(v.valor), qtd: v.qtd })).sort((a, c) => c.valor - a.valor);
  };

  // Sem o arquivo de diárias do portal, monta a seção a partir dos empenhos de diárias.
  const diariasDeEmpenhos: F.Diaria[] = gastos.filter((g) => g.categoria === 'diarias').map((g) => {
    const destino = g.descricao.match(/[Dd]i[aá]rias?\s+(?:à|a|para|em)\s+([A-ZÀ-Ý][\p{L}' ]+?)(?=\/[A-Z]{2}|,|\s+-|\s+para\b|\s+no\b|\s+em\b|\.|$)/u)?.[1]?.trim();
    const qtd = Number(g.descricao.match(/(\d+(?:[,.]\d+)?)\s*di[aá]ria/i)?.[1]?.replace(',', '.')) || 1;
    return { id: g.id, data: g.data, cargo: '', secretaria: g.secretaria, destino: destino ?? 'Não informado', motivo: g.descricao, quantidade: qtd, valor: g.reservado };
  });

  // ---- radar: combustível ----
  const comb = gastos.filter((g) => g.categoria === 'combustivel');
  const combTotal = comb.reduce((s, g) => s + g.reservado, 0);
  const combForn = new Map<string, { id: number | null; valor: number }>();
  for (const g of comb) {
    const x = combForn.get(g.quemRecebeu) ?? { id: g.fornecedorId, valor: 0 };
    x.valor += g.reservado;
    combForn.set(g.quemRecebeu, x);
  }

  // ---- radar: preços unitários ----
  const precos: F.PrecoItem[] = [];
  for (const item of ITENS_COMPARAVEIS) {
    const compras = b.licitacoes.flatMap((l) =>
      l.itens.filter((i) => i.itemNormalizado === item.chave && (i.valorUnitario ?? 0) > 0).map((i) => ({ l, i })));
    if (!compras.length) continue;
    const med = mediana(compras.map((c) => c.i.valorUnitario!));
    const dataDa = (l: Licitacao) => l.homologacao ?? l.abertura ?? `${l.ano}-01-01`;
    // no mês: só as compras do mês, comparadas com a mediana do ano todo
    const doPeriodo = doMes ? compras.filter(({ l }) => dataDa(l).startsWith(`${ano}-${String(doMes).padStart(2, '0')}`)) : compras;
    if (!doPeriodo.length) continue;
    precos.push({
      item: item.nome,
      unidade: item.unidade,
      mediana: r2(med),
      compras: doPeriodo
        .map(({ l, i }) => {
          const e = emps.find((x) => x.licitacaoKey === l.key);
          return {
            data: dataDa(l),
            valor: r2(i.valorUnitario!),
            licitacao: rotulo(l),
            fornecedor: e?.credorNome ?? null,
            acimaDaMediana: r1((100 * (i.valorUnitario! - med)) / med),
          };
        })
        .sort((a, c) => a.data.localeCompare(c.data)),
    });
  }

  // ---- radar: aditivos ----
  const aditivos: F.Aditivo[] = b.contratos
    .map((c) => {
      // no mês: só contratos com aditivo assinado no mês
      if (doMes && !c.aditivos.some((a) => a.data?.startsWith(`${ano}-${String(doMes).padStart(2, '0')}`))) return null;
      const deValor = c.aditivos.filter((a) => (a.tipo === 'valor' || a.tipo === 'valor_prazo') && a.valor > 0);
      const acrescimos = deValor.reduce((s, a) => s + a.valor, 0);
      const al = b.alertas.findIndex((a) => a.contratoKey === c.key);
      return {
        contrato: `Contrato nº ${c.numero}`,
        objeto: c.objeto,
        fornecedorId: idDe(c.cpfCnpj),
        fornecedor: fornPorDoc.get(c.cpfCnpj)?.nome ?? 'Não informado',
        valorInicial: c.valorInicial,
        acrescimos: r2(acrescimos),
        pct: r1((100 * acrescimos) / c.valorInicial),
        qtd: c.aditivos.length,
        alertaId: al >= 0 ? al + 1 : null,
      };
    })
    .filter((a): a is F.Aditivo => !!a && a.qtd > 0)
    .sort((a, c) => c.pct - a.pct);

  // ---- radar: concentração (todas as categorias, para o gráfico) ----
  const concentracao: F.Radar['concentracao'] = [];
  for (const [cat] of cats) {
    if (cat === 'folha' || cat === 'diarias') continue;
    const doCat = gastos.filter((g) => g.categoria === cat && g.fornecedorId && (g.tipoCredor === 'PJ' || g.tipoCredor === 'PF'));
    const tot = doCat.reduce((s, g) => s + g.reservado, 0);
    if (!tot) continue;
    const m = new Map<number, { nome: string; valor: number }>();
    for (const g of doCat) {
      const x = m.get(g.fornecedorId!) ?? { nome: g.quemRecebeu, valor: 0 };
      x.valor += g.reservado;
      m.set(g.fornecedorId!, x);
    }
    const [fid, top] = [...m.entries()].sort((a, c) => c[1].valor - a[1].valor)[0];
    concentracao.push({ categoria: cat, fornecedorId: fid, nome: top.nome, pct: r1((100 * top.valor) / tot), valor: r2(top.valor) });
  }
  concentracao.sort((a, c) => c.pct - a.pct);

  const lim = limitesDoAno(ano);
  return {
    geradoEm: opts.hoje,
    origem: opts.origem,
    qualidade: b.qualidade,
    municipio: { nome: MUNICIPIO.nome, uf: MUNICIPIO.uf, ibge: MUNICIPIO.ibge, populacao: MUNICIPIO.populacao, fontePopulacao: MUNICIPIO.fontePopulacao },
    limitesDispensa: { ano: lim.ano, obras: lim.obras, compras: lim.compras, fonte: lim.fonte },
    links: LINKS,
    resumo,
    gastos,
    fornecedores,
    alertas,
    compras,
    fotos,
    radar: {
      frotaTotal: r2(gastos.filter((g) => FROTA.test(g.descricao.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).reduce((s, g) => s + g.reservado, 0)),
      diarias: !diarias.length ? {
        total: r2(diariasDeEmpenhos.reduce((s, d) => s + d.valor, 0)),
        qtd: diariasDeEmpenhos.length,
        porSecretaria: [],
        porDestino: (() => {
          const m = new Map<string, { valor: number; qtd: number }>();
          for (const d of diariasDeEmpenhos) {
            if (d.destino === 'Não informado') continue;
            const x = m.get(d.destino) ?? { valor: 0, qtd: 0 };
            x.valor += d.valor; x.qtd++;
            m.set(d.destino, x);
          }
          return [...m.entries()].map(([destino, v]) => ({ destino, valor: r2(v.valor), qtd: v.qtd })).sort((a, c) => c.qtd - a.qtd).slice(0, 12);
        })(),
        lista: diariasDeEmpenhos.slice(0, 60),
      } : {
        total: r2(diarias.reduce((s, d) => s + d.valorTotal, 0)),
        qtd: diarias.length,
        porSecretaria: agrupa(diarias, (d) => d.secretaria).map(({ key, ...v }) => ({ secretaria: key, ...v })),
        porDestino: agrupa(diarias, (d) => d.destino).map(({ key, ...v }) => ({ destino: key, ...v })),
        lista: diarias.slice(0, 60).map((d) => ({
          id: d.chave, data: d.dataSaida, cargo: d.cargo, secretaria: d.secretaria, destino: d.destino,
          motivo: d.motivo, quantidade: d.quantidade, valor: d.valorTotal,
        })),
      },
      combustivel: {
        total: r2(combTotal),
        porMes: Array.from({ length: mesAtual }, (_, i) => ({ mes: i + 1, valor: r2(comb.filter((g) => mesDe(g.data) === i + 1).reduce((s, g) => s + g.reservado, 0)) }))
          .filter((m) => !doMes || m.mes === doMes),
        fornecedores: [...combForn.entries()]
          .map(([nome, x]) => ({ fornecedorId: x.id, nome, valor: r2(x.valor), pct: r1((100 * x.valor) / combTotal) }))
          .sort((a, c) => c.valor - a.valor)
          .filter((f, i) => i < 3 || f.pct >= 0.5)
          .slice(0, 8),
      },
      precos,
      aditivos,
      concentracao: concentracao.filter((c) => c.pct >= 0 && REGRAS.concentracao.minPct > 0),
    },
  };
}

/** Versão para gravar em disco: o extrato vai no formato compacto (lib/compacto.ts). */
export function paraArquivo(ds: F.Dataset) {
  const { gastos, compras, fotos, pessoal, ...resto } = ds;
  return { ...resto, gastosC: compactar(ds.resumo.ano, gastos) };
}

const resumoDaFolha = (p: F.Pessoal | null | undefined): F.PessoalResumo | null => {
  if (!p?.servidores.length) return null;
  const soma = (s: F.Servidor[]) => r2(s.reduce((t, x) => t + x.total, 0));
  return {
    referencia: p.referencia, n: p.servidores.length, total: soma(p.servidores),
    camara: p.camara?.servidores.length ? { referencia: p.camara.referencia, n: p.camara.servidores.length, total: soma(p.camara.servidores) } : null,
  };
};

/**
 * Os arquivos que o site lê, em public/dados/:
 * - resumo.json: só o que a primeira tela usa (abre rápido no celular);
 * - extrato.json: tudo para as outras abas (gastos, empresas, radar);
 * - compras.json e pessoal.json: carregados só quando a pessoa abre um gasto com itens ou a aba Salários.
 */
export function paraArquivos(ds: F.Dataset) {
  const pessoalResumo = resumoDaFolha(ds.pessoal);
  const { gastos, fornecedores, radar, compras, fotos, pessoal, ...base } = ds;
  return {
    'resumo.json': {
      ...base, pessoalResumo, parcial: true, totalFornecedores: fornecedores.length,
      resumoFornecedores: {
        n: fornecedores.length, total: r2(fornecedores.reduce((s, f) => s + f.total, 0)),
        semLicitacao: fornecedores.filter((f) => f.semLicitacao > 0).length, comAvisos: fornecedores.filter((f) => f.alertas.length).length,
      },
      fornecedores: fornecedores.slice(0, 50), gastos: gastos.slice(0, 40), radar,
    },
    'extrato.json': { ...paraArquivo(ds), pessoalResumo },
    'compras.json': { compras: compras ?? {}, fotos: fotos ?? {} },
    'pessoal.json': pessoal ?? null,
  };
}

export function gravarArquivos(ds: F.Dataset, dir = `public/dados/${ds.resumo.ano}`) {
  mkdirSync(dir, { recursive: true });
  const tamanhos: string[] = [];
  for (const [nome, conteudo] of Object.entries(paraArquivos(ds))) {
    const txt = JSON.stringify(conteudo);
    writeFileSync(`${dir}/${nome}`, txt);
    tamanhos.push(`${nome} ${Math.round(txt.length / 1024)} KB`);
  }
  return tamanhos.join(', ');
}
