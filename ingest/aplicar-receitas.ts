// Põe as receitas (ingest/cache/receitas/) nos arquivos do site já montados, sem refazer a montagem dos gastos:
// public/dados/<ano>/{resumo,extrato}.json e as pastas de cada mês. Roda depois de scripts/receitas_siconfi.py.
// Também põe as contas (ingest/cache/contas/, de scripts/contas_siconfi.py) e os eleitos (ingest/cache/eleitos/,
// de scripts/eleitos_tse.py) nos arquivos do ano inteiro.
//   npx tsx ingest/aplicar-receitas.ts

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { lerContas } from './contas';
import { lerEleitos } from './eleitos';
import { lerEmendas } from './emendas';
import { lerReceitas } from './receitas';

const RAIZ = 'public/dados';
let n = 0;
for (const ano of existsSync(RAIZ) ? readdirSync(RAIZ).filter((x) => /^\d{4}$/.test(x)) : []) {
  const pastas: [string, number | undefined][] = [[join(RAIZ, ano), undefined]];
  for (const m of readdirSync(join(RAIZ, ano)).filter((x) => /^\d{2}$/.test(x))) pastas.push([join(RAIZ, ano, m), Number(m)]);
  for (const [dir, mes] of pastas) {
    const receitas = lerReceitas(Number(ano), mes);
    const contas = mes ? undefined : lerContas(Number(ano));
    const eleitos = mes ? undefined : lerEleitos(Number(ano));
    const emendas = lerEmendas(Number(ano), mes);
    for (const nome of ['resumo.json', 'extrato.json']) {
      const arq = join(dir, nome);
      if (!existsSync(arq)) continue;
      const ds = JSON.parse(readFileSync(arq, 'utf8'));
      if (!ds || typeof ds !== 'object') continue;
      ds.receitas = receitas;
      ds.emendas = emendas;
      if (!mes) {
        ds.contas = contas;
        ds.eleitos = eleitos;
      }
      writeFileSync(arq, JSON.stringify(ds));
      n++;
    }
  }
  const r = lerReceitas(Number(ano));
  const c = lerContas(Number(ano));
  console.log(`${ano}: ${r ? `receitas de ${r.meses.length} meses, R$ ${r.total.toLocaleString('pt-BR')}` : 'sem receitas no Tesouro'}; ${c ? `contas até o bimestre ${c.bimestre ?? '—'}, ${c.indicadores.length} regras da lei` : 'sem contas no Tesouro'}`);
}
console.log(`✔ receitas e contas em ${n} arquivos`);
