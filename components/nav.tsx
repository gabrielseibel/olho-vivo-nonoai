'use client';
// Navegação desacoplada: no Next usa rotas (/gastos/?c=obras); na prévia usa estado + #hash.
// As telas só conhecem este contrato, então rodam nos dois ambientes sem mudança.

import { createContext, useContext, type ReactNode } from 'react';
import type { Categoria, InfoAno } from '@/lib/types';

export type Aba = 'resumo' | 'gastos' | 'empresas' | 'salarios' | 'radar';
export type Filtro = 'sem-licitacao' | 'acima-50mil' | '7-dias';

export interface Params {
  categoria?: Categoria;
  filtro?: Filtro;
  q?: string;
  gasto?: string;
  empresa?: number;
  servidor?: number;
}

export interface LinkProps {
  aba: Aba;
  params?: Params;
  className?: string;
  children: ReactNode;
  'aria-label'?: string;
  'aria-current'?: 'page' | undefined;
}

export interface Nav {
  Link: (p: LinkProps) => ReactNode;
  ir: (aba: Aba, params?: Params) => void;
  /** endereço público de um gasto, para compartilhar */
  linkDoGasto: (id: string) => string | null;
  /** ano aberto, anos com dados e troca de ano (carrega a página daquele ano) */
  ano?: number;
  anos?: InfoAno[];
  irAno?: (ano: number, aba: Aba, params?: Params) => void;
  /** mês aberto (null = ano todo) e troca de período: abre a mesma aba com os dados daquele ano ou mês */
  mes?: number | null;
  irPeriodo?: (ano: number, mes: number | null, aba: Aba, params?: Params) => void;
}

const Ctx = createContext<Nav | null>(null);
export const NavProvider = ({ value, children }: { value: Nav; children: ReactNode }) => <Ctx.Provider value={value}>{children}</Ctx.Provider>;
export function useNav() {
  const n = useContext(Ctx);
  if (!n) throw new Error('NavProvider ausente');
  return n;
}

export function paramsParaQuery(p: Params = {}) {
  const q = new URLSearchParams();
  if (p.categoria) q.set('c', p.categoria);
  if (p.filtro) q.set('f', p.filtro);
  if (p.q) q.set('q', p.q);
  if (p.gasto) q.set('e', p.gasto);
  if (p.empresa) q.set('empresa', String(p.empresa));
  if (p.servidor) q.set('s', String(p.servidor));
  const s = q.toString();
  return s ? `?${s}` : '';
}

export function queryParaParams(q: URLSearchParams): Params {
  return {
    categoria: (q.get('c') as Categoria) || undefined,
    filtro: (q.get('f') as Filtro) || undefined,
    q: q.get('q') || undefined,
    gasto: q.get('e') || undefined,
    empresa: Number(q.get('empresa')) || undefined,
    servidor: Number(q.get('s')) || undefined,
  };
}
