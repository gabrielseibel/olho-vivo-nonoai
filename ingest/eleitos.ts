// Prefeito, vice e vereadores eleitos, lidos de ingest/cache/eleitos/AAAA.json (scripts/eleitos_tse.py, dados abertos do TSE).
// O resultado só muda na próxima eleição municipal; o site mostra a eleição cujo mandato inclui o ano escolhido.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Eleitos } from '../lib/types';

export const DIR_ELEITOS = 'ingest/cache/eleitos';

/** Eleição municipal cujo mandato (de janeiro do ano seguinte até 4 anos depois) inclui o ano. */
export function lerEleitos(ano: number, dir = DIR_ELEITOS): Eleitos | null {
  if (!existsSync(dir)) return null;
  const anos = readdirSync(dir)
    .map((f) => /^(\d{4})\.json$/.exec(f)?.[1])
    .filter((x): x is string => !!x)
    .map(Number)
    .filter((e) => ano >= e + 1 && ano <= e + 4)
    .sort((a, b) => b - a);
  if (!anos.length) return null;
  const d = JSON.parse(readFileSync(join(dir, `${anos[0]}.json`), 'utf8'));
  return {
    ano: d.ano,
    mandato: [d.ano + 1, d.ano + 4],
    fonte: d.fonte,
    prefeitos: d.prefeitos,
    vereadores: d.vereadores,
    vereadoresPorPartido: d.vereadoresPorPartido,
    candidatosVereador: d.candidatosVereador,
  };
}
