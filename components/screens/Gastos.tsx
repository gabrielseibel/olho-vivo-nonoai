'use client';
import { useEffect, useMemo, useState, useDeferredValue } from 'react';
import { Search, X } from 'lucide-react';
import type { Categoria, Gasto } from '@/lib/types';
import { useCompleto, useDados } from '../Dados';
import { Detalhes, usePilha } from '../Detalhes';
import { LinhaGasto } from '../Gasto';
import { brl, int, mesAno, porExtenso, rotuloDia, somaDias } from '../format';
import { CATEGORIAS } from '../labels';
import type { Filtro, Params } from '../nav';
import { filtrarPorTexto } from '../search';
import { Cartao, Chip, Vazio } from '../ui';

const FILTROS: { id: Filtro; nome: string; aprox?: string }[] = [
  { id: 'sem-licitacao', nome: 'Sem licitação' },
  { id: 'acima-50mil', nome: 'Acima de R$ 50 mil' },
  { id: '7-dias', nome: 'Últimos 7 dias', aprox: 'Últimos 100' },
];
const SUGESTOES = ['asfalto', 'show', 'combustível', 'merenda', 'medicamentos', 'diárias'];
const PAGINA = 40;

export function TelaGastos({ params }: { params: Params }) {
  const ds = useDados();
  const pilha = usePilha();
  const [q, setQ] = useState(params.q ?? '');
  const qAdiado = useDeferredValue(q); // digitar continua fluido em celulares mais lentos
  const [filtros, setFiltros] = useState<Set<Filtro>>(new Set(params.filtro ? [params.filtro] : []));
  const [categoria, setCategoria] = useState<Categoria | null>(params.categoria ?? null);
  const [limite, setLimite] = useState(PAGINA);

  // abre direto um gasto compartilhado (?e=2026-123)
  useEffect(() => { if (params.gasto) pilha.abrir({ tipo: 'gasto', id: params.gasto }); }, [params.gasto, pilha.abrir]);
  useEffect(() => { if (params.q !== undefined) setQ(params.q); }, [params.q]);
  useEffect(() => { setCategoria(params.categoria ?? null); setFiltros(new Set(params.filtro ? [params.filtro] : [])); }, [params.categoria, params.filtro]);
  useEffect(() => setLimite(PAGINA), [q, filtros, categoria]);

  // enquanto o extrato completo não chega, mostra os 40 gastos mais recentes que vêm junto com a página
  const parcial = !useCompleto();
  const ref = ds.resumo.atualizadoEm;
  const aprox = ds.qualidade.datas === 'aproximadas';
  const lista = useMemo(() => {
    if (parcial) return ds.gastos;
    let l = ds.gastos;
    if (categoria) l = l.filter((g) => g.categoria === categoria);
    if (filtros.has('sem-licitacao')) l = l.filter((g) => g.semLicitacao);
    if (filtros.has('acima-50mil')) l = l.filter((g) => g.reservado > 50000);
    if (filtros.has('7-dias') && !aprox) { const desde = somaDias(ds.resumo.ultimoGasto, -6); l = l.filter((g) => g.data >= desde); }
    l = filtrarPorTexto(l, qAdiado);
    // sem datas exatas, "mais recentes" = maiores números de empenho (a numeração segue a ordem de emissão)
    if (filtros.has('7-dias') && aprox) l = [...l].sort((a, b) => b.numero - a.numero).slice(0, 100);
    return l;
  }, [parcial, ds.gastos, categoria, filtros, qAdiado, ref, aprox, ds.resumo.ultimoGasto]);

  const total = parcial ? ds.resumo.total : lista.reduce((s, g) => s + g.reservado, 0);
  const qtd = parcial ? ds.resumo.qtd : lista.length;
  const contagem = useMemo(() => {
    const c = new Map<Categoria, number>();
    for (const g of ds.gastos) c.set(g.categoria, (c.get(g.categoria) ?? 0) + 1);
    return c;
  }, [ds.gastos]);

  const grupos = useMemo(() => {
    const out: { dia: string; itens: Gasto[] }[] = [];
    for (const g of lista.slice(0, limite)) {
      const chave = aprox ? g.data.slice(0, 7) : g.data;
      const ult = out[out.length - 1];
      if (ult?.dia === chave) ult.itens.push(g);
      else out.push({ dia: chave, itens: [g] });
    }
    return out;
  }, [lista, limite, aprox]);
  const rotulo = (dia: string) => (aprox ? `${mesAno(`${dia}-01`).replace(/^./, (c) => c.toUpperCase())}, aproximado` : rotuloDia(dia, ref));

  const alternar = (f: Filtro) => setFiltros((s) => {
    const n = new Set(s);
    if (n.has(f)) n.delete(f); else n.add(f);
    return n;
  });
  const limpar = () => { setQ(''); setFiltros(new Set()); setCategoria(null); };
  const algumFiltro = q || filtros.size || categoria;

  return (
    <div className="pt-4">
      <div className="px-4">
        <label className="relative block">
          <span className="sr-only">Buscar gastos</span>
          <Search size={20} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-suave" aria-hidden />
          <input
            type="search"
            inputMode="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            disabled={parcial}
            enterKeyHint="search"
            autoComplete="off"
            placeholder={parcial ? 'Carregando todos os gastos…' : 'Buscar gasto ou empresa'}
            className="h-12 w-full rounded-2xl border border-linha bg-white pl-11 pr-11 text-[16px] placeholder:text-slate-400 focus:border-marca focus:outline-none focus:ring-2 focus:ring-marca/20"
          />
          {q && (
            <button type="button" onClick={() => setQ('')} aria-label="Limpar busca" className="absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-suave active:bg-slate-100">
              <X size={18} aria-hidden />
            </button>
          )}
        </label>
        {!q && (
          <div className="sem-barra -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 text-[13.5px] text-suave">
            <span className="shrink-0 py-1">Experimente:</span>
            {SUGESTOES.map((s) => (
              <button key={s} type="button" onClick={() => setQ(s)} className="shrink-0 rounded-full py-1 font-semibold text-marca underline decoration-marca/30 underline-offset-4">{s}</button>
            ))}
          </div>
        )}
      </div>

      <div className="sem-barra mt-3 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Filtros rápidos">
        {FILTROS.map((f) => <Chip key={f.id} ativo={filtros.has(f.id)} onClick={() => alternar(f.id)}>{aprox && f.aprox ? f.aprox : f.nome}</Chip>)}
      </div>
      <div className="sem-barra mt-2 flex gap-2 overflow-x-auto px-4 pb-1" role="group" aria-label="Categorias">
        {(Object.keys(CATEGORIAS) as Categoria[]).filter((c) => parcial || contagem.get(c)).map((c) => (
          <Chip key={c} ativo={categoria === c} onClick={() => setCategoria(categoria === c ? null : c)} contador={parcial ? undefined : contagem.get(c)}>
            {CATEGORIAS[c].curto}
          </Chip>
        ))}
      </div>

      <div className="mt-4 flex items-baseline justify-between gap-3 px-5" aria-live="polite">
        <p className="text-[14px] text-suave">
          <span className="num font-bold text-tinta">{int(qtd)}</span> {qtd === 1 ? 'gasto' : 'gastos'} somando{' '}
          <span className="num font-bold text-tinta">{porExtenso(total)}</span>
        </p>
        {algumFiltro ? <button type="button" onClick={limpar} className="shrink-0 text-[14px] font-semibold text-marca">Limpar</button> : null}
      </div>

      <div className="mt-2 space-y-4 px-4">
        {grupos.length === 0 && (
          <Cartao>
            <Vazio
              titulo="Nenhum gasto com esses filtros"
              texto="Tente outra palavra, como o nome da empresa ou do produto, ou tire um dos filtros."
              acao={<button type="button" onClick={limpar} className="h-11 rounded-xl bg-marca px-5 text-[15px] font-bold text-white">Limpar filtros</button>}
            />
          </Cartao>
        )}
        {grupos.map((gr) => (
          <section key={gr.dia} aria-label={rotulo(gr.dia)}>
            <h3 className="mb-1.5 flex items-baseline justify-between px-1 text-[13.5px] font-semibold text-suave">
              <span>{rotulo(gr.dia)}</span>
              {!parcial && <span className="num">{brl(gr.itens.reduce((s, g) => s + g.reservado, 0))}</span>}
            </h3>
            <Cartao as="div">
              <ul className="divide-y divide-linha">
                {gr.itens.map((g) => <LinhaGasto key={g.id} g={g} aoAbrir={(x) => pilha.abrir({ tipo: 'gasto', id: x.id })} />)}
              </ul>
            </Cartao>
          </section>
        ))}
        {parcial && <p className="py-3 text-center text-[14px] text-suave" aria-busy="true">Carregando os outros gastos…</p>}
        {!parcial && lista.length > limite && (
          <button type="button" onClick={() => setLimite((l) => l + PAGINA)} className="h-12 w-full rounded-2xl border border-linha bg-white text-[15px] font-bold text-marca active:bg-slate-50">
            Mostrar mais {Math.min(PAGINA, lista.length - limite)} de {int(lista.length - limite)}
          </button>
        )}
      </div>

      <Detalhes p={pilha} />
    </div>
  );
}
