// Emendas parlamentares que chegaram à cidade (Portal da Transparência, scripts/emendas_cgu.py) e quem as mandou,
// com partido, UF e participação nas votações do Plenário da Câmara (scripts/camara_votacoes.py).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AutorEmenda, Emendas, Parlamentar, RecebimentoEmenda } from '../lib/types';

export const DIR_EMENDAS = 'ingest/cache/emendas';
export const DIR_CAMARA = 'ingest/cache/camara';

interface Arquivo {
  municipio?: string;
  fonte: string;
  baixadoEm: string;
  recebimentos: { emenda: string; autor: string; tipo: string; mes: string; favorecido: string; valor: number }[];
  emendas: Record<string, { ano: number | null; area: string; acao: string; objetos: string[] }>;
}

const r2 = (v: number) => Math.round(v * 100) / 100;
const CONECTORES = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'a', 'o']);
const ACENTOS: Record<string, string> = {
  saude: 'Saúde', agraria: 'Agrária', integracao: 'Integração', educacao: 'Educação', assistencia: 'Assistência',
  seguranca: 'Segurança', publica: 'Pública', agricultura: 'Agricultura', previ: 'Previdência', assis: 'Assistência',
  soci: 'Social', infan: 'Infância', adol: 'Adolescência', famil: 'Família', des: 'Desenvolvimento', catarina: 'Catarina',
};

/** "COM. DA SAUDE" → "Comissão da Saúde"; "BANCADA DE SANTA CATARINA" → "Bancada de Santa Catarina" */
export function nomeLegivel(s: string) {
  const t = s.replace(/^COM\.\s*/i, 'COMISSAO ').replace(/\s+/g, ' ').trim();
  return t
    .toLowerCase()
    .split(' ')
    .map((w, i) => {
      const limpo = w.replace(/[.,]/g, '');
      if (i > 0 && CONECTORES.has(limpo)) return w;
      if (limpo === 'comissao') return 'Comissão';
      const ac = ACENTOS[limpo];
      return ac ? ac + (w.endsWith(',') ? ',' : '') : w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

export function tipoEmenda(t: string): RecebimentoEmenda['tipo'] {
  const s = t.toLowerCase();
  if (s.includes('especiais')) return 'pix';
  if (s.includes('finalidade')) return 'definida';
  if (s.includes('bancada')) return 'bancada';
  if (s.includes('comiss')) return 'comissao';
  if (s.includes('relator')) return 'relator';
  return 'outra';
}

function camara(ano: number, dir: string): { votacoesPlenario: number; parlamentares: Record<string, Parlamentar> } | null {
  if (!existsSync(dir)) return null;
  const anos = readdirSync(dir)
    .map((f) => /^(\d{4})\.json$/.exec(f)?.[1])
    .filter((x): x is string => !!x)
    .map(Number)
    .sort((a, b) => b - a);
  // votações do próprio ano; se não houver, partido e UF do ano mais recente (sem as votações)
  const exato = anos.includes(ano);
  const usar = exato ? ano : anos[0];
  if (!usar) return null;
  const d = JSON.parse(readFileSync(join(dir, `${usar}.json`), 'utf8'));
  if (!exato) {
    for (const p of Object.values(d.parlamentares) as Parlamentar[]) {
      delete p.votou;
      delete p.ultimos;
    }
    d.votacoesPlenario = 0;
  }
  return d;
}

function rotulo(autor: string, tipo: RecebimentoEmenda['tipo'], p: Parlamentar | null | undefined) {
  if (p) return `${p.partido}-${p.uf}, ${p.cargo === 'deputado' ? 'Câmara dos Deputados' : 'Senado'}`;
  if (tipo === 'bancada' || /^BANCADA/i.test(autor)) return 'Emenda de bancada: deputados e senadores do estado';
  if (tipo === 'comissao' || /^COM\./i.test(autor)) return 'Emenda de comissão do Congresso';
  if (tipo === 'relator') return 'Emenda do relator do orçamento';
  return 'Deputado ou senador';
}

export function lerEmendas(ano: number, mes?: number, dir = DIR_EMENDAS, dirCamara = DIR_CAMARA): Emendas | null {
  const arq = join(dir, 'emendas.json');
  if (!existsSync(arq)) return null;
  const d = JSON.parse(readFileSync(arq, 'utf8')) as Arquivo;
  const prefixo = mes ? `${ano}-${String(mes).padStart(2, '0')}` : `${ano}-`;
  const doPeriodo = d.recebimentos.filter((r) => r.mes.startsWith(prefixo));
  const cam = camara(ano, dirCamara);
  // textos do governo vêm em maiúsculas e o coletor deixa só a primeira letra maiúscula: devolve o nome da cidade
  const cidade = d.municipio;
  const reCidade = cidade ? new RegExp(cidade.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '\\s+'), 'gi') : null;
  const comCidade = (t: string) => (reCidade && cidade ? t.normalize('NFC').replace(reCidade, cidade) : t);

  const porAutor = new Map<string, AutorEmenda>();
  for (const r of doPeriodo) {
    const e = d.emendas[r.emenda];
    const tipo = tipoEmenda(r.tipo);
    const item: RecebimentoEmenda = {
      emenda: r.emenda,
      mes: r.mes,
      favorecido: comCidade(r.favorecido),
      valor: r2(r.valor),
      tipo,
      // nas emendas Pix a área é sempre "Encargos especiais", que não diz nada
      area: e?.area && !/^encargos especiais$/i.test(e.area) ? e.area : '',
      objeto: comCidade(e?.objetos?.[0] || e?.acao || ''),
      anoEmenda: e?.ano ?? null,
    };
    let a = porAutor.get(r.autor);
    if (!a) {
      const p = cam?.parlamentares?.[r.autor] ?? null;
      a = { autor: p?.nome || nomeLegivel(r.autor), rotulo: rotulo(r.autor, tipo, p), total: 0, itens: [], parlamentar: p };
      porAutor.set(r.autor, a);
    }
    a.total = r2(a.total + item.valor);
    a.itens.push(item);
  }
  const autores = [...porAutor.values()].sort((x, y) => y.total - x.total);
  for (const a of autores) a.itens.sort((x, y) => (x.mes === y.mes ? y.valor - x.valor : x.mes < y.mes ? 1 : -1));

  const fav = new Map<string, number>();
  for (const r of doPeriodo) fav.set(r.favorecido, (fav.get(r.favorecido) ?? 0) + r.valor);
  const somaAno = new Map<number, number>();
  for (const r of d.recebimentos) {
    const y = Number(r.mes.slice(0, 4));
    if (y <= ano) somaAno.set(y, (somaAno.get(y) ?? 0) + r.valor);
  }
  const porAno = [...somaAno.entries()]
    .sort((x, y) => x[0] - y[0])
    .slice(-6)
    .map(([y, t]) => ({ ano: y, total: r2(t) }));
  if (!doPeriodo.length && !porAno.length) return null;

  return {
    ano,
    mes: mes ?? null,
    total: r2(doPeriodo.reduce((s, r) => s + r.valor, 0)),
    quantidade: doPeriodo.length,
    porAno,
    autores,
    favorecidos: [...fav.entries()].map(([nome, total]) => ({ nome, total: r2(total) })).sort((x, y) => y.total - x.total),
    votacoesPlenario: cam?.votacoesPlenario || null,
    fonte: d.fonte,
    fonteVotacoes: cam ? 'Câmara dos Deputados e Senado Federal (dados abertos)' : null,
    baixadoEm: d.baixadoEm,
  };
}
