// Fotos ilustrativas dos itens comprados: cada item cai num tipo de produto (ingest/fotos-categorias.json,
// regex sobre a descrição sem acentos) e o tipo tem uma foto escolhida a dedo no Wikimedia Commons
// (ingest/fotos-escolhidas.json + public/fotos/<id>.jpg). Serviços e itens sem tipo ficam sem foto.

import { readFileSync } from 'node:fs';
import type * as F from '../lib/types';

interface Categoria { id: string | null; nome?: string; re: string; busca?: string }
const CATEGORIAS = (JSON.parse(readFileSync(new URL('./fotos-categorias.json', import.meta.url), 'utf8')) as Categoria[])
  .map((c) => ({ ...c, rx: new RegExp(c.re) }));
const ESCOLHIDAS = JSON.parse(readFileSync(new URL('./fotos-escolhidas.json', import.meta.url), 'utf8')) as Record<string, F.FotoCredito>;

const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim();

export function tipoDoItem(descricao: string): string | null {
  const n = norm(descricao);
  return CATEGORIAS.find((c) => c.rx.test(n))?.id ?? null;
}

export function fotoDoItem(descricao: string): string | null {
  const id = tipoDoItem(descricao);
  return id && ESCOLHIDAS[id] ? id : null;
}

export const creditoDaFoto = (id: string) => ESCOLHIDAS[id];
