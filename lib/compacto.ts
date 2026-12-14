// Formato compacto do extrato: campos repetidos viram índices de dicionário.
// 8 mil gastos caem de ~3 MB para ~1 MB (≈300 KB comprimido), bom para 4G.

import type { Gasto } from './types';

const CHAVES = ['numero', 'data', 'quemRecebeu', 'documento', 'fornecedorId', 'tipoCredor', 'descricao', 'secretaria', 'categoria',
  'modalidade', 'semLicitacao', 'licitacao', 'reservado', 'entregue', 'transferido', 'status', 'fonteRecurso', 'alertas', 'compraId'] as const;
const DICIONARIO = new Set<string>(['data', 'quemRecebeu', 'documento', 'tipoCredor', 'secretaria', 'categoria', 'modalidade',
  'licitacao', 'status', 'fonteRecurso', 'compraId']);

export interface GastosCompactos { ano: number; chaves: string[]; dic: Record<string, unknown[]>; linhas: unknown[][] }

export function compactar(ano: number, gastos: Gasto[]): GastosCompactos {
  const dic: Record<string, unknown[]> = {};
  const idx: Record<string, Map<unknown, number>> = {};
  for (const k of DICIONARIO) { dic[k] = []; idx[k] = new Map(); }
  const linhas = gastos.map((g) => CHAVES.map((k) => {
    const v = g[k as keyof Gasto] as unknown;
    if (DICIONARIO.has(k)) {
      let i = idx[k].get(v);
      if (i === undefined) { i = dic[k].length; dic[k].push(v); idx[k].set(v, i); }
      return i;
    }
    if (k === 'semLicitacao') return v ? 1 : 0;
    if (k === 'alertas') return (v as number[]).length ? v : 0;
    return v;
  }));
  return { ano, chaves: [...CHAVES], dic, linhas };
}

export function descompactar(c: GastosCompactos): Gasto[] {
  return c.linhas.map((l) => {
    const g: Record<string, unknown> = {};
    c.chaves.forEach((k, i) => {
      const v = l[i];
      g[k] = DICIONARIO.has(k) ? c.dic[k][v as number] : k === 'semLicitacao' ? v === 1 : k === 'alertas' ? (v || []) : v;
    });
    g.ano = c.ano;
    g.id = `${c.ano}-${g.numero}`;
    return g as unknown as Gasto;
  });
}
