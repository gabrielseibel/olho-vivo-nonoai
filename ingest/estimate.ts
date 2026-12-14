// Quando só a API da prefeitura está disponível (sem o arquivo do TCE-RS), o empenho não tem data.
// Mas a numeração é sequencial no tempo: o empenho nº 8.400 foi emitido depois do nº 8.000.
// Usamos datas conhecidas como âncoras e estimamos as demais pela numeração:
//   1) empenho com o mesmo valor de uma licitação/dispensa e texto parecido → data da homologação
//   2) diárias com data no texto ("Diária à Porto Alegre, 15/12/2026")
// O resultado é rotulado como APROXIMADO em todo o app.

import type { Licitacao, Sys523Empenho } from './types';
import { semAcento } from './normalize';

const PARADAS = new Set(
  ('contratacao empresa aquisicao servicos prestacao municipio gaurama secretaria municipal destinados destinadas ' +
   'atender necessidades referente conforme demais fornecimento material materiais objeto').split(' '),
);
const palavras = (s: string | null | undefined) =>
  new Set(semAcento((s ?? '').toLowerCase()).match(/[a-z]{5,}/g)?.filter((w) => !PARADAS.has(w)) ?? []);
const comuns = (a: Set<string>, b: Set<string>) => { let n = 0; for (const w of a) if (b.has(w)) n++; return n; };

/** Liga empenho → licitação quando o valor é idêntico e o texto se parece (≥ 3 palavras em comum). */
export function ligarLicitacoes(emps: Sys523Empenho[], lics: Licitacao[], ano: number) {
  const porValor = new Map<number, Sys523Empenho[]>();
  for (const e of emps) {
    const v = Math.round(e.valor * 100);
    porValor.set(v, [...(porValor.get(v) ?? []), e]);
  }
  const palEmp = new Map<number, Set<string>>();
  const pal = (e: Sys523Empenho) => palEmp.get(e.numeroEmpenho) ?? (palEmp.set(e.numeroEmpenho, palavras(e.descricao)), palEmp.get(e.numeroEmpenho)!);
  const ligacao = new Map<number, Licitacao>();
  for (const l of lics) {
    if (l.ano !== ano || !l.valorHomologado || !l.homologacao?.startsWith(String(ano))) continue;
    const cands = porValor.get(Math.round(l.valorHomologado * 100)) ?? [];
    const po = palavras(`${l.objetivo ?? ''} ${l.itens.map((i) => i.descricao).join(' ')}`);
    let melhor: Sys523Empenho | null = null;
    let nota = 0;
    for (const c of cands) {
      if (ligacao.has(c.numeroEmpenho)) continue;
      const n = comuns(po, pal(c));
      if (n > nota) { nota = n; melhor = c; }
    }
    if (melhor && nota >= 3) ligacao.set(melhor.numeroEmpenho, l);
  }
  return ligacao;
}

const DIA = 86400000;
const paraDia = (iso: string) => Math.round(Date.parse(`${iso}T12:00:00Z`) / DIA);
const paraIso = (d: number) => new Date(d * DIA).toISOString().slice(0, 10);

/** Datas escritas nas diárias: "Diária à Ijuí/RS, 09/12/2026". */
export function ancorasDeTexto(emps: Sys523Empenho[], ano: number) {
  const out: { numero: number; dia: number }[] = [];
  for (const e of emps) {
    if (!/di[aá]ria/i.test(e.descricao)) continue;
    const m = e.descricao.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
    if (!m || Number(m[3]) !== ano) continue;
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    if (!Number.isNaN(Date.parse(iso))) out.push({ numero: e.numeroEmpenho, dia: paraDia(iso) - 2 }); // a diária costuma ser empenhada antes da viagem
  }
  return out;
}

type Ponto = { numero: number; dia: number };

/** Ajusta a curva número → dia (regressão isotônica + interpolação linear). */
function ajustar(pts: Ponto[], inicio: number, fim: number) {
  const blocos: { soma: number; n: number; xs: number[] }[] = [];
  for (const p of pts) {
    blocos.push({ soma: p.dia, n: 1, xs: [p.numero] });
    while (blocos.length > 1 && blocos[blocos.length - 2].soma / blocos[blocos.length - 2].n > blocos[blocos.length - 1].soma / blocos[blocos.length - 1].n) {
      const b = blocos.pop()!;
      const a = blocos[blocos.length - 1];
      a.soma += b.soma; a.n += b.n; a.xs.push(...b.xs);
    }
  }
  const fx = blocos.map((b) => b.xs.reduce((s, v) => s + v, 0) / b.xs.length);
  const fy = blocos.map((b) => b.soma / b.n);
  const incl = (fy[fy.length - 1] - fy[0]) / Math.max(1, fx[fx.length - 1] - fx[0]);
  return (n: number) => {
    let d: number;
    if (n <= fx[0]) d = fy[0] - (fx[0] - n) * incl;
    else if (n >= fx[fx.length - 1]) d = fy[fy.length - 1] + (n - fx[fx.length - 1]) * incl;
    else {
      let i = 1;
      while (fx[i] < n) i++;
      d = fy[i - 1] + ((n - fx[i - 1]) / (fx[i] - fx[i - 1])) * (fy[i] - fy[i - 1]);
    }
    return Math.min(fim, Math.max(inicio, d));
  };
}

/**
 * Estima a data de cada número de empenho. Datas nunca voltam no tempo conforme o número sobe.
 * A precisão é medida por validação cruzada: 1/5 das âncoras fica de fora do ajuste e é comparado
 * com a estimativa (erroMedianoDias e erroP90Dias).
 */
export function estimarDatas(numeros: number[], ancoras: Ponto[], ano: number, hoje: string) {
  const inicio = paraDia(`${ano}-01-02`);
  const fim = Math.min(paraDia(hoje), paraDia(`${ano}-12-31`));
  const pts = [...ancoras].filter((a) => a.dia >= inicio && a.dia <= fim).sort((a, b) => a.numero - b.numero || a.dia - b.dia);
  if (pts.length < 10) return null;
  const erros: number[] = [];
  for (let k = 0; k < 5; k++) {
    const f = ajustar(pts.filter((_, i) => i % 5 !== k), inicio, fim);
    for (const p of pts.filter((_, i) => i % 5 === k)) erros.push(Math.abs(Math.round(f(p.numero)) - p.dia));
  }
  erros.sort((a, b) => a - b);
  const estimar = ajustar(pts, inicio, fim);
  const datas = new Map<number, string>();
  for (const n of numeros) datas.set(n, paraIso(Math.round(estimar(n))));
  return {
    datas,
    erroMedianoDias: erros[Math.floor(erros.length * 0.5)],
    erroP90Dias: erros[Math.floor(erros.length * 0.9)],
    ancoras: pts.length,
  };
}
