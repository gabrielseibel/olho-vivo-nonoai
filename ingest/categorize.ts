// Classificação automática dos gastos por categoria cidadã.
// Ordem de confiança: elemento de despesa (TCE) → palavras da descrição → secretaria.

import type { Categoria } from '../lib/types';
import { semAcento } from './normalize';

const POR_DESCRICAO: [Categoria, RegExp][] = [
  ['diarias', /\bdiarias?\b|\bdiaria de viagem/],
  ['folha', /folha de pagamento|\bencargos\b|obrigacoes patronais|13o\.? ?sal|decimo terceiro|vencimentos e vantagens|contribuicao previdenciaria patronal|\bferias\b|rescis/],
  ['combustivel', /^(?!.*(filtro|bomba|mangueira|bico|injet|tanque|\bpecas?\b|conserto|manutenc|mecanic|retifica|lubrificante|oleo (de|para) motor|2 tempos|motor diesel)).*(combustive|oleo diesel|diesel s-?10|gasolina|etanol|\barla\b)/],
  ['eventos', /\bshows?\b|\bfestas?\b|festival|\bevento|palco|sonorizacao|locacao de som|iluminacao (cenica|de palco)|\bbanda\b|apresentacao artistica|artistic|decoracao natalina|\bnatal\b|carnaval|rodeio|aniversario do municipio|\bflag\b/],
  ['obras', /paviment|calcament|asfalt|\bcbuq\b|pedra|brita|cascalho|construc|reforma|ampliac|\bponte\b|bueiro|hora[- ]?maquina|retroescavadeira|escavadeira|motoniveladora|patrola|drenagem|\bobras?\b|meio-fio|tubos de concreto/],
  ['saude', /medicament|\bsaude\b|\bubs\b|\besf\b|\bconsultas?\b|\bexames?\b|hospital|medic[oa]s?\b|odontolog|ambulancia|pacientes?|farmacia|vacina|oxigenio|plantao|plantoes|laborator/],
  ['educacao', /merenda|alimentacao escolar|\bescola|escolar|educac|creche|\bemef\b|\bemei\b|didatic|uniforme|\bpnae\b|\bpnate\b|fundeb/],
];

const POR_SECRETARIA: [Categoria, RegExp][] = [
  ['saude', /saude/],
  ['educacao', /educac/],
  ['obras', /obras/],
];

export function categorizar(descricao: string, elemento?: string | null, secretaria?: string | null): Categoria {
  const el = (elemento ?? '').replace(/[^\d]/g, '');
  if (el.startsWith('31')) return 'folha';             // 3.1 pessoal e encargos
  if (el.startsWith('339014')) return 'diarias';        // 3.3.90.14 diárias – civil
  if (el.startsWith('33903001')) return 'combustivel';  // 3.3.90.30.01 combustíveis e lubrificantes
  if (el.startsWith('449051')) return 'obras';          // 4.4.90.51 obras e instalações

  const d = semAcento(descricao.toLowerCase());
  for (const [cat, re] of POR_DESCRICAO) if (re.test(d)) return cat;

  const s = semAcento((secretaria ?? '').toLowerCase());
  for (const [cat, re] of POR_SECRETARIA) if (re.test(s)) return cat;
  return 'outros';
}

export const NOMES_CATEGORIA: Record<Categoria, string> = {
  obras: 'Obras',
  saude: 'Saúde',
  educacao: 'Educação',
  eventos: 'Eventos e shows',
  combustivel: 'Combustível',
  diarias: 'Diárias de viagem',
  folha: 'Salários (folha)',
  outros: 'Outros',
};

// Itens que dá para comparar preço por unidade entre compras.
// Exige descrição E unidade compatíveis (ex.: "retroescavadeira" só conta se for por hora).
export const ITENS_COMPARAVEIS: { chave: string; nome: string; unidade: string; unidades: string[]; re: RegExp }[] = [
  { chave: 'oleo-diesel-s10', nome: 'Óleo diesel S10', unidade: 'litro', unidades: ['L', 'LT', 'LTS', 'LITRO', 'LITROS'], re: /^(?!.*(lubrificante|filtro|mangueira|aditivo|arla)).*(diesel.*s-?10|s-?10.*diesel)/ },
  { chave: 'gasolina-comum', nome: 'Gasolina comum', unidade: 'litro', unidades: ['L', 'LT', 'LTS', 'LITRO', 'LITROS'], re: /^(?!.*(oleo|lubrificante|filtro|motor|aditivo|2 tempos)).*gasolina/ },
  { chave: 'hora-retroescavadeira', nome: 'Hora de retroescavadeira', unidade: 'hora', unidades: ['H', 'HR', 'HRS', 'HORA', 'HORAS'], re: /horas?[- ]?maquina.*retroescavadeira/ },
  { chave: 'hora-escavadeira', nome: 'Hora de escavadeira hidráulica', unidade: 'hora', unidades: ['H', 'HR', 'HRS', 'HORA', 'HORAS'], re: /horas?[- ]?maquina.*(?<!retro)escavadeira hidr/ },
  { chave: 'brita-1', nome: 'Brita nº 1', unidade: 'm³', unidades: ['M3', 'M³', 'MT3'], re: /brita\s*(n\W*)?1\b/ },
  { chave: 'pedra-irregular', nome: 'Pedra irregular para calçamento', unidade: 'm²', unidades: ['M2', 'M²', 'MT2'], re: /pedras? irregular/ },
];

export function itemComparavel(descricao: string, unidade?: string | null): string | null {
  const d = semAcento(descricao.toLowerCase());
  const u = (unidade ?? '').toUpperCase().replace(/\s|\./g, '');
  return ITENS_COMPARAVEIS.find((i) => i.re.test(d) && (!u || i.unidades.includes(u)))?.chave ?? null;
}
