'use client';
// Carrega os dados em etapas, para a primeira tela aparecer rápido mesmo em 3G/4G fraco:
// 1. resumo.json (pequeno, já pedido pelo HTML com <link rel="preload">) → a tela Resumo aparece;
// 2. extrato.json (todos os gastos e empresas) → só quando alguma tela pede (useExtrato);
// 3. compras.json e pessoal.json só quando a pessoa abre um gasto com itens ou a aba Salários.
// Os arquivos são estáticos: o navegador guarda em cache e a troca de aba é instantânea.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Dataset } from '@/lib/types';
import { descompactar, type GastosCompactos } from '@/lib/compacto';

const promessas = new Map<string, Promise<unknown>>();
function baixar<T>(url: string): Promise<T> {
  if (!promessas.has(url)) {
    const p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Não foi possível carregar os dados (${r.status}).`);
      return r.json();
    });
    p.catch(() => promessas.delete(url));
    promessas.set(url, p);
  }
  return promessas.get(url) as Promise<T>;
}

const QUALIDADE_PADRAO: Dataset['qualidade'] = { datas: 'exatas', erroMedianoDias: 0, pagamentos: true, secretarias: true, modalidades: 'completas', fontes: [] };

// cada aba é uma página: o extrato já montado fica guardado e a troca de aba não refaz o trabalho
const montados = new WeakMap<object, Dataset>();
let extratoPronto: Dataset | null = null;
function montar(bruto: Dataset & { gastosC?: GastosCompactos }, base: string): Dataset {
  const pronto = montados.get(bruto);
  if (pronto) return pronto;
  const { gastosC, ...ds } = bruto;
  const m = { ...ds, gastos: gastosC ? descompactar(gastosC) : ds.gastos, qualidade: ds.qualidade ?? QUALIDADE_PADRAO, base };
  montados.set(bruto, m);
  return m;
}

/** Arquivos extras que a página já traz embutidos (ex.: a folha, na aba Salários). */
export type Arquivos = { pessoal?: unknown; compras?: unknown };
const Ctx = createContext<{ ds: Dataset; completo: boolean; pedirExtrato: () => void; arquivos?: Arquivos } | null>(null);

export const useDados = () => {
  const d = useContext(Ctx);
  if (!d) throw new Error('DadosProvider ausente');
  return d.ds;
};

/** true quando o extrato completo já carregou (antes disso só há o resumo). */
export const useCompleto = () => useContext(Ctx)?.completo ?? false;

/** Pede o extrato completo: já (telas que dependem dele) ou quando o celular estiver ocioso. */
export function useExtrato(quando: 'ja' | 'ocioso' | 'nunca' = 'ja') {
  const c = useContext(Ctx);
  const pedir = c?.pedirExtrato;
  useEffect(() => {
    if (!pedir || quando === 'nunca') return;
    if (quando === 'ja') { pedir(); return; }
    const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) {
      const id = w.requestIdleCallback(pedir, { timeout: 2500 });
      return () => w.cancelIdleCallback?.(id);
    }
    const t = setTimeout(pedir, 1500);
    return () => clearTimeout(t);
  }, [pedir, quando]);
  return c?.completo ?? false;
}

/** Arquivo extra (compras.json, pessoal.json), baixado na primeira vez que alguma tela pede. */
/** Arquivo opcional do período (compras.json, pessoal.json). `pronto`: já chegou, mesmo que vazio (null = não publicado). */
export function useArquivo<T>(nome: 'compras' | 'pessoal'): { dados: T | null; erro: boolean; pronto: boolean } {
  const c = useContext(Ctx);
  const base = c?.ds.base ?? '';
  const embutido = (c?.arquivos?.[nome] ?? null) as T | null;
  const [estado, setEstado] = useState<{ dados: T | null; erro: boolean; pronto: boolean }>({ dados: embutido, erro: false, pronto: !!embutido });
  useEffect(() => {
    if (embutido) return;
    let vivo = true;
    baixar<T>(`${base}${nome}.json`).then((d) => vivo && setEstado({ dados: d, erro: false, pronto: true })).catch(() => vivo && setEstado({ dados: null, erro: true, pronto: true }));
    return () => { vivo = false; };
  }, [base, nome, embutido]);
  return estado;
}

export function DadosProvider({ base, inicial, arquivos, children }: { base: string; inicial?: Dataset; arquivos?: Arquivos; children: ReactNode }) {
  // com "inicial" (resumo embutido no HTML na compilação) a primeira tela já vem desenhada
  const [estado, setEstado] = useState<{ ds: Dataset; completo: boolean } | null>(() =>
    extratoPronto?.base === base ? { ds: extratoPronto, completo: true } : inicial ? { ds: montar(inicial, base), completo: false } : null);
  const [querExtrato, setQuerExtrato] = useState(false);
  const pedirExtrato = useCallback(() => setQuerExtrato(true), []);
  const [erro, setErro] = useState<string | null>(null);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    if (inicial) return;
    let vivo = true;
    baixar<Dataset>(`${base}resumo.json`)
      .then((r) => { if (vivo) setEstado((e) => (e?.completo ? e : { ds: montar(r, base), completo: false })); })
      .catch(() => { if (vivo) setQuerExtrato(true); /* sem resumo, vai direto ao extrato */ });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base]);
  useEffect(() => {
    if (!querExtrato || estado?.completo) return;
    let vivo = true;
    baixar<Dataset & { gastosC?: GastosCompactos }>(`${base}extrato.json`)
      .then((x) => { extratoPronto = montar(x, base); if (vivo) setEstado({ ds: extratoPronto, completo: true }); })
      .catch((e) => { if (vivo) setErro(e.message); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, querExtrato, tentativa]);
  const valor = useMemo(() => (estado ? { ...estado, pedirExtrato, arquivos } : null), [estado, pedirExtrato, arquivos]);

  if (erro && !estado?.completo) {
    return (
      <div className="mx-auto max-w-[520px] px-6 py-20 text-center">
        <p className="text-[18px] font-bold">Os dados não carregaram</p>
        <p className="mt-2 text-[15px] text-suave">{erro} Confira sua conexão e tente de novo.</p>
        <button type="button" onClick={() => { setErro(null); setTentativa((t) => t + 1); }} className="mt-5 h-11 rounded-xl bg-marca px-5 text-[15px] font-bold text-white">
          Tentar de novo
        </button>
      </div>
    );
  }
  if (!valor) return <Esqueleto />;
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>;
}

export function Esqueleto({ dentro = false }: { dentro?: boolean }) {
  return (
    <div className={dentro ? 'animate-pulse px-4 pt-5' : 'mx-auto max-w-[520px] animate-pulse px-4 pt-6'} aria-busy="true" aria-label="Carregando os gastos">
      <div className="h-9 w-2/3 rounded-xl bg-slate-200" />
      <div className="mt-6 h-40 rounded-[24px] bg-slate-200" />
      <div className="mt-4 h-28 rounded-2xl bg-slate-200" />
      <div className="mt-4 h-40 rounded-2xl bg-slate-200" />
    </div>
  );
}
