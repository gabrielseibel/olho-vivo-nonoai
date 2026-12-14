// Lido na compilação (servidor): o resumo vai dentro do HTML de cada página,
// para a primeira tela aparecer desenhada antes de qualquer JavaScript ou download.
import { existsSync, readFileSync } from 'node:fs';
import type { Anos, Dataset, Pessoal } from '@/lib/types';
import { listarAnos } from '@/ingest/anos';

/** Anos com dados (public/dados/anos.json; se faltar, monta a lista na hora). */
export function lerAnos(): Anos {
  try {
    if (existsSync('public/dados/anos.json')) return JSON.parse(readFileSync('public/dados/anos.json', 'utf8')) as Anos;
  } catch { /* refaz abaixo */ }
  return listarAnos();
}

/** Anos que ganham rotas próprias (/2025/, /2025/gastos/…); o padrão fica na raiz. */
export function anosComRota(): number[] {
  const a = lerAnos();
  const outros = a.anos.map((x) => x.ano).filter((x) => x !== a.padrao);
  return outros.length ? outros : [a.padrao];
}

export function pessoalInicial(ano: number): Pessoal | null {
  try {
    return JSON.parse(readFileSync(`public/dados/${ano}/pessoal.json`, 'utf8')) as Pessoal;
  } catch {
    return null;
  }
}

/** O resumo embutido na página, só com a fatia que aquela aba desenha antes do extrato chegar. */
export function resumoInicial(aba: 'resumo' | 'gastos' | 'empresas' | 'salarios' | 'radar', ano: number): Dataset | null {
  let r: Dataset;
  try {
    r = JSON.parse(readFileSync(`public/dados/${ano}/resumo.json`, 'utf8')) as Dataset;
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
