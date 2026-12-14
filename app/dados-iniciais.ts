// Lido na compilação (servidor): o resumo vai dentro do HTML de cada página,
// para a primeira tela aparecer desenhada antes de qualquer JavaScript ou download.
import { readFileSync } from 'node:fs';
import type { Dataset, Pessoal } from '@/lib/types';

export function pessoalInicial(): Pessoal | null {
  try {
    return JSON.parse(readFileSync('public/dados/pessoal.json', 'utf8')) as Pessoal;
  } catch {
    return null;
  }
}

/** O resumo embutido na página, só com a fatia que aquela aba desenha antes do extrato chegar. */
export function resumoInicial(aba: 'resumo' | 'gastos' | 'empresas' | 'salarios' | 'radar'): Dataset | null {
  let r: Dataset;
  try {
    r = JSON.parse(readFileSync('public/dados/resumo.json', 'utf8')) as Dataset;
  } catch {
    return null;
  }
  const fatia = {
    resumo: { gastos: r.gastos.slice(0, 5), fornecedores: r.fornecedores.slice(0, 5) },
    gastos: { gastos: r.gastos, fornecedores: [] },
    empresas: { gastos: [], fornecedores: r.fornecedores },
    salarios: { gastos: [], fornecedores: [] },
    radar: { gastos: [], fornecedores: [] },
  }[aba];
  return { ...r, ...fatia, radar: aba === 'radar' ? r.radar : (undefined as unknown as Dataset['radar']) };
}
