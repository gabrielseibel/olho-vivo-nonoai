// Busca tolerante: ignora acentos e maiúsculas, aceita início de palavra
// ("asfal" → asfalto) e plural ("combustivel" → combustíveis).

import type { Gasto } from '@/lib/types';
import { CATEGORIAS } from './labels';

export const normalizar = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const PARADAS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'para', 'com', 'em', 'no', 'na']);

export function tokens(q: string) {
  return normalizar(q).split(/[^a-z0-9]+/).filter((t) => t && !PARADAS.has(t));
}

const cache = new WeakMap<Gasto, string[]>();
function palavrasDo(g: Gasto) {
  let p = cache.get(g);
  if (!p) {
    const texto = [g.descricao, g.quemRecebeu, g.secretaria, g.modalidade ?? '', CATEGORIAS[g.categoria].nome, g.licitacao ?? '', String(g.numero)].join(' ');
    p = normalizar(texto).split(/[^a-z0-9]+/).filter(Boolean);
    cache.set(g, p);
  }
  return p;
}

function casa(token: string, palavras: string[]) {
  if (/^\d+$/.test(token)) return palavras.includes(token);
  const raiz = token.length > 5 ? token.slice(0, token.length - 2) : token;
  return palavras.some((w) => w.startsWith(raiz));
}

export function filtrarPorTexto(lista: Gasto[], q: string) {
  const ts = tokens(q);
  if (!ts.length) return lista;
  return lista.filter((g) => {
    const p = palavrasDo(g);
    return ts.every((t) => casa(t, p));
  });
}
