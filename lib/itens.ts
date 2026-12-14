// Itens das compras: unidades por extenso e conferência com o valor do gasto (sem React, para testar).

import type { Compra, ItemCompra } from './types';
import { brl } from '../components/format';

// Unidades como aparecem no sistema → como se lê.
const UNIDADES: Record<string, [string, string]> = {
  UN: ['unidade', 'unidades'], UND: ['unidade', 'unidades'], PC: ['peça', 'peças'], 'PÇ': ['peça', 'peças'], MT: ['metro', 'metros'],
  M: ['metro', 'metros'], LT: ['litro', 'litros'], L: ['litro', 'litros'], CJ: ['conjunto', 'conjuntos'], GL: ['galão', 'galões'],
  KG: ['kg', 'kg'], BD: ['balde', 'baldes'], M2: ['m²', 'm²'], M3: ['m³', 'm³'], KM: ['km', 'km'], CX: ['caixa', 'caixas'],
  SC: ['saco', 'sacos'], RL: ['rolo', 'rolos'], FL: ['folha', 'folhas'], JG: ['jogo', 'jogos'], KT: ['kit', 'kits'], PA: ['par', 'pares'],
  BR: ['barra', 'barras'], TN: ['tonelada', 'toneladas'], ML: ['ml', 'ml'], SV: ['serviço', 'serviços'], HR: ['hora', 'horas'],
  H: ['hora', 'horas'], PCT: ['pacote', 'pacotes'], FD: ['fardo', 'fardos'], DZ: ['dúzia', 'dúzias'], RS: ['resma', 'resmas'],
};
export function quantidade(q: number | null, u: string | null) {
  if (q == null) return u ?? '';
  const n = q.toLocaleString('pt-BR', { maximumFractionDigits: 3 });
  const par = UNIDADES[(u ?? '').toUpperCase().trim()];
  return par ? `${n} ${q === 1 ? par[0] : par[1]}` : `${n} ${u ?? ''}`.trim();
}

/** Confere os itens com o valor do gasto e corrige o caso em que o sistema gravou o total no campo "unitário". */
export function conciliar(c: Compra, valor: number): { itens: ItemCompra[]; modo: 'confere' | 'calculado' | 'parte' } {
  const soma = c.itens.reduce((s, i) => s + (i[4] ?? 0), 0);
  if (Math.abs(soma - valor) < 0.05) return { itens: c.itens, modo: 'confere' };
  const [i] = c.itens;
  if (c.itens.length === 1 && i[1] && i[3] != null && Math.abs(i[3] - valor) < 0.05) {
    return { itens: [[i[0], i[1], i[2], valor / i[1], valor, i[5]]], modo: 'calculado' };
  }
  return { itens: c.itens, modo: 'parte' };
}

