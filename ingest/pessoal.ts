// Cache da folha (ingest/cache/servidores.json, gerado por scripts/servidores.py) → Dataset.pessoal.
// A coleta já tira aposentados, pensionistas, estagiários e aprendizes da lista nominal e agrupa
// as parcelas do salário; aqui só se limpa o texto e se monta o ranking por pessoa.

import { existsSync, readFileSync } from 'node:fs';
import type * as F from '../lib/types';

interface PessoaBruta {
  nome: string; funcao: string; lotacao: string; regime: string; admissao: string; rescisao: string; bruto: number;
  partes: Partial<Record<F.ParteSalario, number>>; fg: string[]; cargoDetalhe?: string; funcaoDetalhe?: string;
  /** descontos legais (previdência e imposto de renda), quando a fonte publica */
  descontos?: number | null;
}
export interface FolhaBruta { referencia: string; pessoas: PessoaBruta[]; fora: F.FolhaOrgao['fora'] }
export interface Bruto extends FolhaBruta { coletadoEm: string; fonte: string; nota?: string | null; camara?: FolhaBruta | null }

const MINUSC = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'em', 'a', 'o', 'para', 'com']);
const SIGLAS = /^(PIM|CPA|CRAS|CREAS|ESF|UBS|SUS|FUNDEB|MDE|EMEF|EMEI|CMEI|PSF|ACS|SAMU|CC\d*|FG\d*)$/;

export function titulo(s: string) {
  return s.replace(/\s+/g, ' ').trim().split(' ').map((w, i) => {
    if (SIGLAS.test(w.toUpperCase())) return w.toUpperCase();
    const l = w.toLocaleLowerCase('pt-BR');
    return i > 0 && MINUSC.has(l) ? l : l.charAt(0).toLocaleUpperCase('pt-BR') + l.slice(1);
  }).join(' ');
}

export function setorDaLotacao(lotacao: string) {
  const [sec, ...resto] = lotacao.split('/');
  let s = sec.replace(/\s+/g, ' ').trim()
    .replace(/^SECRETARIA (MUNICIPAL|MUN\.)\s+(DE|DA|DO|DAS|DOS)\s+/i, '')
    .replace(/^SECRETARIA\s+(DE|DA|DO)\s+/i, '');
  s = titulo(s);
  const sub = resto.join('/').replace(/\s+/g, ' ').trim();
  return { setor: s || 'Não informado', lotacao: sub || null };
}

const iso = (d: string) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d) ? `${d.slice(6)}-${d.slice(3, 5)}-${d.slice(0, 2)}` : null);

/** "Função Gratif.-Coordenador Pedagógico Es" → "FG: Coordenador Pedagógico"; "Função Gratificada - FG6" → "FG6". */
export function rubricaFg(r: string) {
  let s = r.replace(/\s+/g, ' ').trim().replace(/\s+\S{1,2}$/, (m) => (/^\s+(FG|CC|\d+)$/i.test(m) ? m : ''));
  const fg = /fun[cç][aã]o gratif|^fg\b|^fg\d/i.test(s);
  const grat = /^gratifica/i.test(s);
  s = s.replace(/^fun[cç][aã]o gratif(icada|\.)?\s*-?\s*/i, '').replace(/^gratifica[cç][aã]o\s*-?\s*/i, '').trim();
  if (/^FG/i.test(s)) return s.replace(/^fg/i, 'FG');
  if (!s) return fg ? 'Função gratificada (FG)' : 'Gratificação';
  if (grat && /^(de|da|do|por|membro)\b/i.test(s)) return `Gratificação ${s}`;
  return fg ? `FG: ${s}` : grat ? `Gratificação: ${s}` : s;
}

export function vinculoDo(regime: string): F.Vinculo {
  const r = regime.toLowerCase();
  if (/aposentad|pensionist|inativ/.test(r)) return 'aposentado';
  if (r.startsWith('efetivo')) return 'concursado';
  if (r.includes('tempor')) return 'contratado';
  if (r.includes('comiss')) return 'cc';
  if (r.includes('pol')) return 'politico';
  return 'outro';
}

/** "CC4 - Assessor Jurídico Câmara Municipal" → "Assessor Jurídico"; "Vereadores" → "Vereador". */
export function funcaoCidada(f: string) {
  const s = f.replace(/\s+/g, ' ').trim();
  const m = /^CC ?\d+\s*-\s*(.+)$/i.exec(s);
  const x = (m ? m[1] : s).replace(/\s+(da\s+)?C[aâ]mara Municipal$/i, '').trim();
  return /^vereadores$/i.test(x) ? 'Vereador' : x;
}

function paraFolha(b: FolhaBruta, primeiroId: number): F.FolhaOrgao {
  const porNome = new Map<string, F.VinculoServidor[]>();
  for (const p of b.pessoas) {
    const { setor, lotacao } = setorDaLotacao(p.lotacao);
    const cc = /\bCC ?(\d+)\b/i.exec(p.funcao);
    const funcaoLimpa = funcaoCidada(cc && /^cargo em comiss/i.test(p.funcao) && p.funcaoDetalhe && !/comiss/i.test(p.funcaoDetalhe) ? p.funcaoDetalhe : p.funcao);
    const v: F.VinculoServidor = {
      funcao: titulo(funcaoLimpa).replace(/\bCargo em Comissão\b/, 'Cargo em comissão').replace(/^(Cargo em comissão)\s*-?\s*CC ?\d+$/, '$1'),
      setor, lotacao, vinculo: vinculoDo(p.regime), regime: p.regime, cc: cc ? `CC${cc[1]}` : null,
      admissao: iso(p.admissao), rescisao: iso(p.rescisao), bruto: p.bruto, partes: p.partes, fg: p.fg.map(rubricaFg),
      ...(p.descontos != null ? { descontos: p.descontos } : {}),
    };
    const n0 = p.nome.replace(/\s+/g, ' ').trim();
    const nome = n0 === n0.toUpperCase() ? titulo(n0) : n0;
    porNome.set(nome, [...(porNome.get(nome) ?? []), v]);
  }
  const servidores = [...porNome.entries()]
    .map(([nome, vinculos]) => ({ nome, vinculos: vinculos.sort((a, c) => c.bruto - a.bruto), total: Math.round(vinculos.reduce((s, v) => s + v.bruto, 0) * 100) / 100 }))
    .sort((a, c) => c.total - a.total || a.nome.localeCompare(c.nome, 'pt-BR'))
    .map((s, i) => ({ id: primeiroId + i, posicao: i + 1, ...s }));
  return { referencia: b.referencia, servidores, fora: b.fora };
}

export function paraPessoal(b: Bruto): F.Pessoal {
  return {
    ...paraFolha(b, 1), coletadoEm: b.coletadoEm, fonte: b.fonte, nota: b.nota ?? null,
    camara: b.camara?.pessoas?.length ? paraFolha(b.camara, 10001) : null,
  };
}

export function lerPessoal(arquivo = 'ingest/cache/servidores.json'): F.Pessoal | null {
  if (!existsSync(arquivo)) return null;
  try {
    const b = JSON.parse(readFileSync(arquivo, 'utf8')) as Bruto;
    return b.pessoas?.length ? paraPessoal(b) : null;
  } catch (e) {
    console.warn('    servidores.json ilegível:', (e as Error).message);
    return null;
  }
}
