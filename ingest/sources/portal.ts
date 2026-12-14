// Arquivos exportados manualmente do portal (sem API): diárias e contratos/aditivos.
//   Diárias:   /sys523/publico/diarias.xhtml → exportar CSV
//   Contratos: TCE-RS LicitaCon (dados abertos) ou /sys523/publico/contratoseConvenios.xhtml
// Formatos aceitos documentados no README.

import { existsSync, readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { onlyDigits, parseNumero } from '../normalize';
import type { ContratoRaw, DiariaRaw } from '../types';

const norm = (c: string) => c.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Procura a coluna pelo primeiro nome da lista que existir (a ordem importa: "total" antes de "valor").
const pega = (l: Record<string, string>, ...nomes: string[]) => {
  for (const n of nomes) {
    const k = Object.keys(l).find((c) => norm(c).includes(n));
    if (k) return l[k];
  }
  return '';
};

export function lerDiariasCsv(texto: string): DiariaRaw[] {
  const linhas: Record<string, string>[] = parse(texto, { columns: true, delimiter: ';', bom: true, skip_empty_lines: true, trim: true, relax_column_count: true });
  return linhas.map((l) => ({
    dataSaida: pega(l, 'saida', 'data'),
    dataRetorno: pega(l, 'retorno') || null,
    servidor: pega(l, 'servidor', 'nome') || null,
    cargo: pega(l, 'cargo'),
    secretaria: pega(l, 'secretaria', 'orgao', 'lotacao'),
    destino: pega(l, 'destino'),
    motivo: pega(l, 'motivo', 'finalidade', 'objetivo'),
    quantidade: parseNumero(pega(l, 'qtd', 'quantidade')) || 1,
    valorUnitario: parseNumero(pega(l, 'unitario')) || null,
    valorTotal: parseNumero(pega(l, 'total', 'valor')),
    numeroEmpenho: Number(onlyDigits(pega(l, 'empenho'))) || null,
  }));
}

export function lerArquivoOpcional<T>(caminho: string | undefined, ler: (t: string) => T, vazio: T): T {
  if (!caminho || !existsSync(caminho)) return vazio;
  return ler(readFileSync(caminho, 'utf8'));
}

export const lerContratosJson = (t: string) => JSON.parse(t) as ContratoRaw[];
