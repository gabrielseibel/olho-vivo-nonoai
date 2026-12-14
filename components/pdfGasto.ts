'use client';
// Cópia de um gasto (empenho) em PDF, montada no próprio celular com os dados abertos que o site já tem.
// Não imita a nota de empenho oficial: diz no alto e no rodapé de cada página que é uma cópia dos dados
// públicos e aponta para o portal oficial. A biblioteca (jsPDF) só é baixada quando a pessoa toca no botão.

import type { Alerta, Compra, Dataset, Gasto } from '@/lib/types';
import { conciliar, quantidade } from '@/lib/itens';
import { brl, dataCurta, mesAno } from './format';
import { CATEGORIAS, STATUS } from './labels';

type Opcoes = {
  g: Gasto;
  ds: Pick<Dataset, 'links' | 'municipio' | 'qualidade' | 'resumo'>;
  alertas: Alerta[];
  compra?: Compra | null;
  link: string | null;
};

// As fontes padrão do PDF só têm o alfabeto latino: troca o que ficaria em branco.
const TROCAS: [RegExp, string][] = [[/[“”„]/g, '"'], [/[‘’‚]/g, "'"], [/[–—−]/g, '-'], [/…/g, '...'], [/•/g, '-'], [/ | /g, ' ']];
function limpar(t: string) {
  let s = (t ?? '').normalize('NFC');
  for (const [re, x] of TROCAS) s = s.replace(re, x);
  return s.replace(/[^\x20-\x7e\xa0-\xff\n]/g, '');
}

const nomeArquivo = (g: Gasto, municipio: string) =>
  `empenho-${g.numero}-${g.ano}-${municipio.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;

export async function baixarPdfDoGasto({ g, ds, alertas, compra, link }: Opcoes) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const M = 18;              // margem
  const L = 210 - 2 * M;     // largura útil
  const FIM = 297 - 26;      // limite antes do rodapé
  const q = ds.qualidade;
  const municipio = ds.municipio.nome;
  const aprox = q.datas === 'aproximadas';
  let y = M;

  const cor = (hex: string) => doc.setTextColor(parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16));
  const fonte = (tam: number, estilo: 'normal' | 'bold' = 'normal', c = '#0F172A') => { doc.setFont('helvetica', estilo); doc.setFontSize(tam); cor(c); };
  const altura = (tam: number) => tam * 0.42;   // altura de linha em mm para o corpo em pontos
  const novaPagina = () => { doc.addPage(); y = M; };
  const caber = (h: number) => { if (y + h > FIM) novaPagina(); };

  /** Escreve um parágrafo com quebra de linha; devolve a altura usada. */
  const paragrafo = (texto: string, tam: number, estilo: 'normal' | 'bold' = 'normal', c = '#0F172A', largura = L, x = M) => {
    fonte(tam, estilo, c);
    const linhas = doc.splitTextToSize(limpar(texto), largura) as string[];
    for (const l of linhas) {
      caber(altura(tam));
      doc.text(l, x, y + altura(tam) * 0.8);
      y += altura(tam);
    }
  };
  const titulo = (t: string) => {
    caber(14);
    y += 5;
    fonte(9.5, 'bold', '#64748B');
    doc.text(limpar(t.toUpperCase()), M, y + 3);
    y += 5;
    doc.setDrawColor(226, 232, 240);
    doc.line(M, y, M + L, y);
    y += 2.5;
  };
  /** Linha "rótulo …… valor", com o valor quebrando à direita. */
  const linha = (rotulo: string, valor: string) => {
    fonte(10, 'normal', '#64748B');
    const larguraRotulo = 58;
    const linhas = doc.splitTextToSize(limpar(valor), L - larguraRotulo) as string[];
    const h = Math.max(1, linhas.length) * altura(10.5) + 2.2;
    caber(h);
    doc.text(limpar(rotulo), M, y + altura(10.5) * 0.8);
    fonte(10.5, 'normal', '#0F172A');
    linhas.forEach((l, i) => doc.text(l, M + larguraRotulo, y + altura(10.5) * (0.8 + i)));
    y += h;
    doc.setDrawColor(241, 245, 249);
    doc.line(M, y - 1, M + L, y - 1);
  };

  // ---- cabeçalho
  doc.setFillColor(14, 59, 87);
  doc.rect(0, 0, 210, 11, 'F');
  fonte(9, 'bold', '#FFFFFF');
  doc.text(limpar(`Olho Vivo ${municipio}`), M, 7.2);
  fonte(8.5, 'normal', '#FFFFFF');
  doc.text('Cópia de dados públicos. Não é documento oficial.', M + L, 7.2, { align: 'right' });
  y = 20;
  fonte(19, 'bold');
  doc.text(limpar(`Empenho nº ${g.numero}/${g.ano}`), M, y + 6);
  y += 9;
  paragrafo(`Prefeitura de ${municipio}/${ds.municipio.uf}`, 11, 'normal', '#64748B');
  y += 4;
  fonte(22, 'bold', '#0E3B57');
  doc.text(limpar(brl(g.reservado)), M, y + 8);
  y += 11;
  paragrafo('Valor reservado para pagar (empenhado)', 10, 'normal', '#64748B');

  // ---- quem recebeu e o que foi comprado
  titulo('Quem recebeu');
  paragrafo(g.quemRecebeu, 12, 'bold');
  if (g.documento) paragrafo(`${g.tipoCredor === 'PF' ? 'CPF' : 'CNPJ'} ${g.documento}`, 10.5, 'normal', '#475569');

  titulo('O que foi comprado');
  paragrafo(g.descricao, 11);

  if (compra?.itens.length) {
    const { itens, modo } = conciliar(compra, g.reservado);
    titulo(`Itens comprados (${compra.rotulo})`);
    for (const [d, qt, u, vu, vt] of itens.slice(0, 60)) {
      const detalhe = `${quantidade(qt, u)}${vu != null && vu > 0 ? ` × ${brl(vu)}` : ''}`;
      const linhas = doc.splitTextToSize(limpar(d), L - 40) as string[];
      caber(linhas.length * altura(10.5) + altura(9.5) + 3);
      fonte(10.5, 'bold');
      linhas.forEach((l, i) => doc.text(l, M, y + altura(10.5) * (0.8 + i)));
      if (vt != null) { fonte(10.5, 'bold'); doc.text(limpar(brl(vt)), M + L, y + altura(10.5) * 0.8, { align: 'right' }); }
      y += linhas.length * altura(10.5);
      fonte(9.5, 'normal', '#64748B');
      doc.text(limpar(detalhe), M, y + altura(9.5) * 0.8);
      y += altura(9.5) + 3;
    }
    if (itens.length > 60) paragrafo(`E mais ${itens.length - 60} itens.`, 9.5, 'normal', '#64748B');
    if (modo === 'parte') paragrafo('Os itens são da compra inteira; este empenho paga uma parte dela.', 9.5, 'normal', '#64748B');
  }

  // ---- dados do empenho
  titulo('Dados do empenho');
  linha('Número do empenho', `${g.numero}/${g.ano}`);
  linha('Data', aprox ? `Por volta de ${mesAno(g.data)} (estimada pela numeração dos empenhos)` : dataCurta(g.data));
  if (q.pagamentos) {
    linha('Situação', `${STATUS[g.status].longo}`);
    linha('Reservado para pagar', brl(g.reservado));
    linha('Entregue (liquidado)', g.entregue > 0 ? brl(g.entregue) : 'Ainda não');
    linha('Transferido (pago)', g.transferido > 0 ? brl(g.transferido) : 'Ainda não');
  } else {
    linha('Situação', 'Reservado para pagar. A fonte não informa se já foi pago.');
  }
  linha('Categoria', CATEGORIAS[g.categoria].nome);
  if (q.secretarias) linha('Secretaria', g.secretaria);
  linha('Como foi comprado', `${g.licitacao ?? g.modalidade ?? (g.tipoCredor === 'FOLHA' || g.categoria === 'diarias' ? 'Não se aplica' : q.modalidades === 'parciais' ? 'Não identificado nos dados abertos' : 'Não informado')}${g.semLicitacao ? '. Compra sem licitação.' : ''}`);
  linha('De onde veio o dinheiro', g.fonteRecurso || 'Não informado');

  const meus = alertas.filter((a) => g.alertas.includes(a.id));
  if (meus.length) {
    titulo('Avisos automáticos do site');
    for (const a of meus) {
      paragrafo(a.titulo, 10.5, 'bold');
      paragrafo(a.resumo, 10, 'normal', '#334155');
      y += 2;
    }
  }

  if (g.descricaoOriginal && g.descricaoOriginal !== g.descricao) {
    titulo('Texto original do sistema da prefeitura');
    paragrafo(g.descricaoOriginal, 9.5, 'normal', '#475569');
  }

  // ---- rodapé em todas as páginas
  const agora = new Date();
  const gerado = `${dataCurta(agora.toISOString().slice(0, 10))} às ${agora.toTimeString().slice(0, 5)}`;
  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(M, 297 - 22, M + L, 297 - 22);
    fonte(8, 'normal', '#64748B');
    const rod = [
      `Gerado em ${gerado} pelo Olho Vivo ${municipio}, site em teste e não oficial, com os dados abertos da Prefeitura de ${municipio} atualizados em ${dataCurta(ds.resumo.atualizadoEm)}. Os valores e textos são os publicados pela prefeitura; a categoria e os avisos são do site.`,
      `Documento oficial: ${ds.links.despesas}${link ? `  |  Este gasto no site: ${link}` : ''}`,
    ];
    let yr = 297 - 18;
    for (const r of rod) {
      for (const l of doc.splitTextToSize(limpar(r), L - 14) as string[]) { doc.text(l, M, yr); yr += 3.4; }
    }
    doc.text(`${p}/${total}`, M + L, 297 - 18, { align: 'right' });
  }

  doc.setProperties({ title: limpar(`Empenho nº ${g.numero}/${g.ano} - ${municipio} (cópia de dados públicos)`), creator: limpar(`Olho Vivo ${municipio}`) });
  doc.save(nomeArquivo(g, municipio));
}
