// Regras de alerta automático.
// Princípio: descrever FATOS objetivos e verificáveis, com números e link para o empenho.
// Nunca usar "fraude", "desvio", "superfaturamento" ou qualquer juízo de culpa.

import type { Alerta, Contrato, Empenho, Fornecedor, Licitacao } from './types';
import { ITENS_COMPARAVEIS } from './categorize';
import { NOMES_CATEGORIA } from './categorize';
import { REGRAS, limitesDoAno } from './config';
import { modalidadeCidada, semAcento } from './normalize';

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const dataBR = (iso: string) => iso.split('-').reverse().join('/');
const dias = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
// Limite legal de dispensa por valor: obras/serviços de engenharia (e manutenção de veículos) têm limite maior.
// Compra de material ("aquisição de pedrisco para a Secretaria de Obras") segue o limite de compras.
const ehEngenharia = (texto: string) => {
  const t = semAcento(texto.toLowerCase()).trim();
  return !/^(a\s+)?aquisic/.test(t) && /execucao|implantacao|paviment|construc|reforma|ampliac|engenharia|manutencao .*veicul|recuperacao d[oe] motor|\bobras? de\b/.test(t);
};

// Data confiável para regras de prazo: a homologação da compra (exata) ou a data do empenho quando é exata.
const dataRegra = (x: Empenho) => x.dataLicitacao ?? (x.dataAproximada ? null : x.dataEmpenho);
const rotuloLicitacao = (l: Licitacao) => `${modalidadeCidada(l.modalidade) ?? l.modalidade} nº ${l.numeroModalidade ?? l.numero}/${l.ano}`;

interface Entrada {
  ano: number;
  empenhos: Empenho[];
  fornecedores: Fornecedor[];
  licitacoes: Licitacao[];
  contratos: Contrato[];
}

export function detectarAlertas(e: Entrada): Alerta[] {
  const out: Alerta[] = [];
  const forn = new Map(e.fornecedores.map((f) => [f.cpfCnpj, f]));
  const lic = new Map(e.licitacoes.map((l) => [l.key, l]));
  const limites = limitesDoAno(e.ano);
  const doAno = e.empenhos.filter((x) => x.ano === e.ano && x.dataEmpenho);
  const nome = (doc: string | null) => (doc ? forn.get(doc)?.nome ?? 'Fornecedor' : 'Fornecedor');
  const vendaveis = doAno.filter((x) => x.tipoCredor === 'PJ' || x.tipoCredor === 'PF');

  // 1) Contratação direta de valor alto -----------------------------------------
  {
    const grupos = new Map<string, Empenho[]>();
    for (const x of vendaveis.filter((v) => v.semLicitacao && v.categoria !== 'diarias')) {
      const k = x.licitacaoKey ?? `${x.cpfCnpj}:${x.modalidade ?? ''}`;
      grupos.set(k, [...(grupos.get(k) ?? []), x]);
    }
    for (const [k, lista] of grupos) {
      const total = lista.reduce((s, x) => s + x.valorEmpenhado, 0);
      if (total < limites.compras) continue;
      const l = lista[0].licitacaoKey ? lic.get(lista[0].licitacaoKey) : undefined;
      const como = l ? rotuloLicitacao(l) : (modalidadeCidada(lista[0].modalidade) ?? 'contratação direta').toLowerCase();
      const ultima = lista.map((x) => x.dataEmpenho!).sort().pop()!;
      // Registrada como "pequeno valor" mas acima do limite dessa modalidade: fato verificável que merece pergunta.
      const engenharia = ehEngenharia(l?.objetivoLimpo ?? lista[0].descricao);
      const limiteModalidade = engenharia ? limites.obras : limites.compras;
      if (/pequeno valor/i.test(l?.modalidade ?? lista[0].modalidade ?? '') && total > limiteModalidade) {
        out.push({
          chave: `sem_licitacao_alto_valor:${e.ano}:${k}`,
          regra: 'sem_licitacao_alto_valor',
          severidade: 'atencao',
          ano: e.ano,
          titulo: 'Dispensa por valor acima do limite',
          resumo: `${brl(total)} para ${nome(lista[0].cpfCnpj)} na ${como}. ` +
            `O limite da dispensa por pequeno valor em ${limites.ano} é ${brl(limiteModalidade)}${engenharia ? ' para obras e serviços de engenharia' : ' para compras e serviços'}.`,
          explicacao:
            'A Lei 14.133 (art. 75) tem outras hipóteses de compra sem licitação, como emergência, e o processo pode ter usado uma delas com esse nome no sistema. ' +
            'O aviso só mostra a diferença entre o valor e o limite. A justificativa pode ser conferida no processo da compra, ou pedida pelo SIC da prefeitura.',
          valorReferencia: total,
          cpfCnpj: lista[0].cpfCnpj,
          empenhoKeys: lista.map((x) => x.key),
          licitacaoKey: l?.key ?? null,
          contratoKey: null,
          evidencias: { limite: limiteModalidade, fonteLimite: limites.fonte, qtd: lista.length, modalidade: l?.modalidade },
          data: l?.homologacao ?? ultima,
        });
        continue;
      }
      out.push({
        chave: `sem_licitacao_alto_valor:${e.ano}:${k}`,
        regra: 'sem_licitacao_alto_valor',
        severidade: 'info',
        ano: e.ano,
        titulo: 'Compra sem licitação de valor alto',
        resumo: `${brl(total)} para ${nome(lista[0].cpfCnpj)} por ${como}, sem disputa entre empresas.`,
        explicacao:
          'A lei permite contratar sem licitação em casos específicos, como artista consagrado, fornecedor exclusivo, credenciamento ou emergência. ' +
          `Este aviso só destaca valores acima de ${brl(limites.compras)} para que a justificativa do processo possa ser conferida.`,
        valorReferencia: total,
        cpfCnpj: lista[0].cpfCnpj,
        empenhoKeys: lista.map((x) => x.key),
        licitacaoKey: l?.key ?? null,
        contratoKey: null,
        evidencias: { limite: limites.compras, fonteLimite: limites.fonte, qtd: lista.length },
        data: ultima,
      });
    }
  }

  // 2) Várias compras seguidas (possível fracionamento) --------------------------
  {
    const { janelaDias, minCompras } = REGRAS.comprasSeguidas;
    const grupos = new Map<string, Empenho[]>();
    for (const x of vendaveis) {
      if (!x.semLicitacao || !/dispensa/i.test(x.modalidade ?? '') || x.categoria === 'diarias' || !dataRegra(x)) continue;
      const k = `${x.cpfCnpj}:${x.categoria}`;
      grupos.set(k, [...(grupos.get(k) ?? []), x]);
    }
    for (const [k, lista] of grupos) {
      lista.sort((a, b) => dataRegra(a)!.localeCompare(dataRegra(b)!));
      const limite = ehEngenharia(lista[0].descricao) ? limites.obras : limites.compras;
      let melhor: Empenho[] | null = null;
      let melhorSoma = 0;
      for (let i = 0; i < lista.length; i++) {
        const janela = lista.filter((y, j) => j >= i && dias(dataRegra(lista[i])!, dataRegra(y)!) <= janelaDias);
        const soma = janela.reduce((s, y) => s + y.valorEmpenhado, 0);
        const todosAbaixo = janela.every((y) => y.valorEmpenhado < limite);
        if (janela.length >= minCompras && soma > limite && todosAbaixo && soma > melhorSoma) {
          melhor = janela;
          melhorSoma = soma;
        }
      }
      if (!melhor) continue;
      const periodo = dias(dataRegra(melhor[0])!, dataRegra(melhor[melhor.length - 1])!);
      out.push({
        chave: `compras_seguidas:${e.ano}:${k}`,
        regra: 'compras_seguidas',
        severidade: 'atencao',
        ano: e.ano,
        titulo: 'Várias compras seguidas',
        resumo:
          `${melhor.length} compras sem licitação de ${nome(melhor[0].cpfCnpj)} em ${periodo} dias somam ${brl(melhorSoma)}, ` +
          `acima do limite de ${brl(limite)} para uma única dispensa. Cada compra, sozinha, ficou abaixo do limite.`,
        explicacao:
          'Dividir uma mesma necessidade em compras menores para ficar abaixo do limite da dispensa é proibido (fracionamento, Lei 14.133, art. 75, § 1º). ' +
          'Mas pode haver motivo legítimo, como objetos diferentes ou demandas que não eram previsíveis. Confira os empenhos e as notas.',
        valorReferencia: melhorSoma,
        cpfCnpj: melhor[0].cpfCnpj,
        empenhoKeys: melhor.map((x) => x.key),
        licitacaoKey: null,
        contratoKey: null,
        evidencias: { limite, fonteLimite: limites.fonte, janelaDias, periodo },
        data: dataRegra(melhor[melhor.length - 1])!,
      });
    }
  }

  // 3) Empresa aberta há pouco tempo ---------------------------------------------
  {
    const primeiras = new Map<string, Empenho[]>();
    for (const x of vendaveis) if (x.cpfCnpj) primeiras.set(x.cpfCnpj, [...(primeiras.get(x.cpfCnpj) ?? []), x]);
    for (const [doc, lista] of primeiras) {
      const f = forn.get(doc);
      if (!f || f.tipo !== 'PJ' || !f.dataAbertura) continue;
      const ordenada = [...lista].sort((a, b) => (dataRegra(a) ?? a.dataEmpenho!).localeCompare(dataRegra(b) ?? b.dataEmpenho!));
      const primeira = dataRegra(ordenada[0]) ?? ordenada[0].dataEmpenho!;
      const aprox = !dataRegra(ordenada[0]) && ordenada[0].dataAproximada;
      const d = dias(f.dataAbertura, primeira);
      if (d < 0 || d > REGRAS.empresaRecente.diasMax) continue;
      const total = lista.reduce((s, x) => s + x.valorEmpenhado, 0);
      if (total < REGRAS.empresaRecente.minValor) continue;
      out.push({
        chave: `empresa_recente:${e.ano}:${doc}`,
        regra: 'empresa_recente',
        severidade: 'info',
        ano: e.ano,
        titulo: 'Empresa aberta há pouco tempo',
        resumo: `${f.nome} abriu o CNPJ em ${dataBR(f.dataAbertura)}, ${aprox ? 'cerca de ' : ''}${d} dias antes da primeira venda à prefeitura. Recebeu ${brl(total)} no ano.`,
        explicacao:
          'Empresas novas podem vender ao poder público normalmente. O aviso serve para conferir se a empresa tinha estrutura para entregar o que foi comprado. ' +
          'Data de abertura: cadastro público da Receita Federal.',
        valorReferencia: total,
        cpfCnpj: doc,
        empenhoKeys: lista.map((x) => x.key),
        licitacaoKey: null,
        contratoKey: null,
        evidencias: { dataAbertura: f.dataAbertura, primeiraCompra: primeira, dias: d },
        data: primeira,
      });
    }
  }

  // 4) Aditivos de valor ---------------------------------------------------------
  for (const c of e.contratos.filter((c) => c.ano <= e.ano)) {
    const deValor = c.aditivos.filter((a) => (a.tipo === 'valor' || a.tipo === 'valor_prazo') && a.valor > 0);
    if (!deValor.length) continue;
    const acrescimo = deValor.reduce((s, a) => s + a.valor, 0);
    const p = (100 * acrescimo) / c.valorInicial;
    const ehReforma = /reforma/i.test(c.objeto);
    const limite = ehReforma ? REGRAS.aditivos.limiteReformaPct : REGRAS.aditivos.limitePct;
    if (p <= limite && deValor.length < 2) continue;
    const ultima = deValor.map((a) => a.data).sort().pop()!;
    out.push({
      chave: `aditivos_valor:${c.key}`,
      regra: 'aditivos_valor',
      severidade: p > limite ? 'atencao' : 'info',
      ano: e.ano,
      titulo: 'Aditivo de valor',
      resumo:
        `O contrato ${c.numero} (${nome(c.cpfCnpj)}) recebeu ${deValor.length} aditivo${deValor.length > 1 ? 's' : ''} de valor: ` +
        `+${brl(acrescimo)}, ${pct(p)} sobre o valor inicial de ${brl(c.valorInicial)}.` +
        (p > limite ? ` O limite geral da lei é ${limite}%.` : ''),
      explicacao:
        `Aditivos são permitidos para ajustar quantidades e projeto. A Lei 14.133 (art. 125) limita os acréscimos a ${REGRAS.aditivos.limitePct}% do valor inicial ` +
        `(${REGRAS.aditivos.limiteReformaPct}% em reforma de edifício ou equipamento). Valores acima disso precisam de justificativa e podem ser questionados pelo TCE.`,
      valorReferencia: acrescimo,
      cpfCnpj: c.cpfCnpj,
      empenhoKeys: c.licitacaoKey ? doAno.filter((x) => x.licitacaoKey === c.licitacaoKey && x.cpfCnpj === c.cpfCnpj).map((x) => x.key) : [],
      licitacaoKey: c.licitacaoKey,
      contratoKey: c.key,
      evidencias: { valorInicial: c.valorInicial, acrescimo, pct: p, limite, aditivos: deValor },
      data: ultima,
    });
  }

  // 5) Preço por unidade acima do usual ------------------------------------------
  {
    const { acimaPct, minCompras } = REGRAS.precoUnitario;
    for (const item of ITENS_COMPARAVEIS) {
      const compras = e.licitacoes
        .flatMap((l) => l.itens.filter((i) => i.itemNormalizado === item.chave && (i.valorUnitario ?? 0) > 0).map((i) => ({ l, i })));
      if (compras.length < minCompras) continue;
      const valores = compras.map((c) => c.i.valorUnitario!).sort((a, b) => a - b);
      const med = mediana(valores);
      for (const { l, i } of compras) {
        if (l.ano !== e.ano) continue;
        const acima = (100 * (i.valorUnitario! - med)) / med;
        if (acima < acimaPct) continue;
        const emp = doAno.filter((x) => x.licitacaoKey === l.key);
        out.push({
          chave: `preco_unitario:${l.key}:${item.chave}`,
          regra: 'preco_unitario',
          severidade: 'info',
          ano: e.ano,
          titulo: 'Preço por unidade acima do usual',
          resumo:
            `${item.nome} a ${brl(i.valorUnitario!)} por ${item.unidade} na compra ${rotuloLicitacao(l)}, ` +
            `${pct(acima)} acima da mediana das compras do município (${brl(med)}).`,
          explicacao:
            'Preços mudam com o mercado, o volume e a urgência da compra. Compare com o preço praticado na cidade na mesma época antes de tirar conclusões.',
          valorReferencia: i.valorUnitario!,
          cpfCnpj: emp[0]?.cpfCnpj ?? null,
          empenhoKeys: emp.map((x) => x.key),
          licitacaoKey: l.key,
          contratoKey: null,
          evidencias: { item: item.chave, mediana: med, compras: compras.length, acimaPct: acima },
          data: l.homologacao ?? l.abertura ?? `${e.ano}-01-01`,
        });
      }
    }
  }

  // 6) Concentração em um fornecedor ---------------------------------------------
  {
    const porCat = new Map<string, Map<string, number>>();
    for (const x of vendaveis) {
      if (!x.cpfCnpj || x.categoria === 'diarias' || x.categoria === 'folha') continue;
      const m = porCat.get(x.categoria) ?? new Map<string, number>();
      m.set(x.cpfCnpj, (m.get(x.cpfCnpj) ?? 0) + x.valorEmpenhado);
      porCat.set(x.categoria, m);
    }
    for (const [cat, m] of porCat) {
      const total = [...m.values()].reduce((a, b) => a + b, 0);
      if (total < REGRAS.concentracao.minValor) continue;
      const [doc, valor] = [...m.entries()].sort((a, b) => b[1] - a[1])[0];
      const p = (100 * valor) / total;
      if (p < REGRAS.concentracao.minPct) continue;
      const lista = vendaveis.filter((x) => x.cpfCnpj === doc && x.categoria === cat);
      out.push({
        chave: `concentracao:${e.ano}:${cat}`,
        regra: 'concentracao',
        severidade: 'info',
        ano: e.ano,
        titulo: 'Um fornecedor concentra os gastos',
        resumo: `${nome(doc)} recebeu ${pct(p)} de tudo o que foi gasto com ${NOMES_CATEGORIA[cat as keyof typeof NOMES_CATEGORIA].toLowerCase()} no ano (${brl(valor)} de ${brl(total)}).`,
        explicacao:
          'Concentração pode ser o resultado normal de uma licitação vencida pelo melhor preço. Vale conferir se houve disputa e quantas empresas participaram.',
        valorReferencia: valor,
        cpfCnpj: doc,
        empenhoKeys: lista.map((x) => x.key),
        licitacaoKey: null,
        contratoKey: null,
        evidencias: { categoria: cat, pct: p, total },
        data: lista.map((x) => x.dataEmpenho!).sort().pop()!,
      });
    }
  }

  return out.sort((a, b) => (a.severidade === b.severidade ? b.data.localeCompare(a.data) : a.severidade === 'atencao' ? -1 : 1));
}

export function mediana(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
