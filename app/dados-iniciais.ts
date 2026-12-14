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

/** Ano e mês de cada página de mês (/2026/03/…): os meses com pasta própria em public/dados/<ano>/<mm>/. */
export function mesesComRota(): { ano: string; mes: string }[] {
  const out = lerAnos().anos.flatMap((a) => (a.meses ?? []).map((m) => ({ ano: String(a.ano), mes: String(m).padStart(2, '0') })));
  return out.length ? out : [{ ano: String(lerAnos().padrao), mes: '01' }];
}

const pasta = (ano: number, mes?: number | null) => `public/dados/${ano}/${mes ? `${String(mes).padStart(2, '0')}/` : ''}`;

export function pessoalInicial(ano: number, mes?: number | null): Pessoal | null {
  try {
    return JSON.parse(readFileSync(`${pasta(ano, mes)}pessoal.json`, 'utf8')) as Pessoal;
  } catch {
    return null;
  }
}

/** O resumo embutido na página, só com a fatia que aquela aba desenha antes do extrato chegar. */
export function resumoInicial(aba: 'resumo' | 'gastos' | 'empresas' | 'salarios' | 'radar', ano: number, mes?: number | null): Dataset | null {
  let r: Dataset;
  try {
    r = JSON.parse(readFileSync(`${pasta(ano, mes)}resumo.json`, 'utf8')) as Dataset;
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
