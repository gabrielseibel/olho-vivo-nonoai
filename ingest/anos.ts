// Lista os anos que têm dados em public/dados/<ano>/ e grava public/dados/anos.json.
// O site usa essa lista no seletor de ano do cabeçalho; o ano padrão é o mais recente
// (ou ANO_PADRAO, se definido).
//
//   npx tsx ingest/anos.ts

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Anos, Dataset, InfoAno } from '../lib/types';

export function listarAnos(dir = 'public/dados'): Anos {
  const anos: InfoAno[] = [];
  for (const nome of existsSync(dir) ? readdirSync(dir) : []) {
    if (!/^\d{4}$/.test(nome) || !existsSync(`${dir}/${nome}/resumo.json`)) continue;
    const r = JSON.parse(readFileSync(`${dir}/${nome}/resumo.json`, 'utf8')) as Dataset;
    const atualizadoEm = r.resumo.atualizadoEm;
    anos.push({
      ano: Number(nome),
      atualizadoEm,
      geradoEm: r.geradoEm && r.geradoEm.includes('T') ? r.geradoEm : null,
      ultimoGasto: r.dadosAte ?? r.resumo.ultimoGasto,
      completo: Number(nome) < Number(atualizadoEm.slice(0, 4)),
      meses: readdirSync(`${dir}/${nome}`).filter((m) => /^\d{2}$/.test(m) && existsSync(`${dir}/${nome}/${m}/resumo.json`)).map(Number).sort((a, b) => a - b),
    });
  }
  anos.sort((a, b) => b.ano - a.ano);
  const fixo = Number(process.env.ANO_PADRAO);
  const padrao = anos.some((a) => a.ano === fixo) ? fixo : anos[0]?.ano ?? new Date().getFullYear();
  return { padrao, anos };
}

export function gravarAnos(dir = 'public/dados') {
  const a = listarAnos(dir);
  writeFileSync(`${dir}/anos.json`, JSON.stringify(a));
  return a;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const a = gravarAnos();
  console.log(`anos.json: ${a.anos.map((x) => x.ano).join(', ')} (padrão ${a.padrao})`);
}
